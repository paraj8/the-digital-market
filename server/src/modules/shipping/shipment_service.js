const crypto = require("crypto");
const mongoose = require("mongoose");
const Order = require("../orders/order_model");
const InventoryReservation = require("../inventory/inventory_reservation_model");
const ShippingQuote = require("./shipping_quote_model");
const Shipment = require("./shipment_model");
const Warehouse = require("../warehouses/warehouse_model");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const { getShippingConfig } = require("./shipping_config");
const { normalizeAddressPinCode } = require("./serviceability_evidence");
const { selectCourier } = require("./courier_selection_service");
const { ShippingError } = require("./shipping_errors");
const {
  toShippingPaise,
  fromShippingPaise,
} = require("./shipping_amounts");
const { assertProviderContract } = require("./shipping_provider_contract");
const { createDelhiveryAdapter } = require("./providers/delhivery/delhivery_adapter");
const {
  EXCEPTION_STATES,
  hasBeenHandedOver,
  summarizeShipmentProgress,
} = require("./shipment_progress");
const { createTrackingEventService } = require("./tracking_event_service");
const {
  makeProviderShipmentReference,
  warehouseMatchesSnapshot,
  prepareShipmentPayload,
} = require("./shipment_payload");
const { resolveOrderItemReference } = require("./shipment_item_reference");
const {
  groupPickupReadiness,
  isValidAwb,
  validateDelhiveryLabelDocument,
} = require("./providers/delhivery/delhivery_operations_preparation");

const ID_FIELDS = [
  "fullName",
  "phone",
  "addressLine1",
  "addressLine2",
  "landmark",
  "city",
  "state",
  "country",
  "postalCode",
  "addressType",
];
const createShipmentError = (
  message,
  statusCode = 409,
  code = "SHIPMENT_INVALID",
  diagnosticValues = null
) => {
  const error = new ShippingError(message, statusCode, code);
  if (diagnosticValues) {
    error.diagnosticValues = diagnosticValues;
  }
  return error;
};

const idString = (value) => {
  const reference = value?._id ?? value;
  return reference == null ? null : String(reference);
};

const sameReference = (left, right) =>
  idString(left?._id ?? left) === idString(right?._id ?? right);

const hasUnresolvedBooking = (shipments) =>
  (shipments || []).some((shipment) =>
    ["booking_unknown", "cancellation_unknown"].includes(
      shipment.bookingState
    )
  );

const assertDispatchWarehouseReady = (warehouse, snapshot) => {
  if (!warehouse) {
    throw createShipmentError(
      "The allocated dispatch warehouse no longer exists.",
      409,
      "SHIPMENT_WAREHOUSE_MISSING"
    );
  }
  normalizeAddressPinCode(warehouse);
  normalizeAddressPinCode(snapshot);
  if (!warehouseMatchesSnapshot(warehouse, snapshot)) {
    throw createShipmentError(
      "The active dispatch warehouse no longer matches the saved allocation.",
      409,
      "SHIPMENT_WAREHOUSE_SNAPSHOT_MISMATCH"
    );
  }
  if (warehouse.delhiveryPickupLocationReviewRequiredAt) {
    throw createShipmentError(
      "The Delhivery pickup-location mapping requires administrator review and verification.",
      409,
      "SHIPMENT_PICKUP_LOCATION_REVIEW_REQUIRED"
    );
  }
  if (
    typeof warehouse.delhiveryPickupLocationName !== "string" ||
    !warehouse.delhiveryPickupLocationName.trim() ||
    !warehouse.delhiveryPickupLocationVerifiedAt ||
    !warehouse.delhiveryPickupLocationVerifiedBy
  ) {
    throw createShipmentError(
      "An explicitly verified Delhivery pickup location is required.",
      409,
      "SHIPMENT_PICKUP_LOCATION_UNVERIFIED"
    );
  }
};

const hasValidAddressPin = (address) => {
  try {
    normalizeAddressPinCode(address);
    return true;
  } catch (error) {
    if (error?.code === "SHIPPING_PIN_INVALID") return false;
    throw error;
  }
};

const findStartedAttempt = (shipment, operation) =>
  [...shipment.attempts]
    .reverse()
    .find(
      (attempt) =>
        attempt.operation === operation && attempt.status === "started"
    );

const queryWithSession = (query, session) =>
  session && typeof query.session === "function"
    ? query.session(session)
    : query;

const createDefaultRepository = ({
  orderModel = Order,
  quoteModel = ShippingQuote,
  reservationModel = InventoryReservation,
  shipmentModel = Shipment,
  warehouseModel = Warehouse,
} = {}) => ({
  async getOrder(orderId, session) {
    return queryWithSession(orderModel.findById(orderId), session);
  },
  async getQuote(quoteId, session) {
    return queryWithSession(quoteModel.findById(quoteId), session);
  },
  async getReservation(orderId, session) {
    return queryWithSession(
      reservationModel.findOne({ order: orderId }),
      session
    );
  },
  async listShipments(orderId, session) {
    return queryWithSession(
      shipmentModel.find({ order: orderId }).sort({ createdAt: 1 }),
      session
    );
  },
  async findShipmentByKey(orderId, shipmentKey, session) {
    return queryWithSession(
      shipmentModel.findOne({ order: orderId, shipmentKey }),
      session
    );
  },
  async getShipment(shipmentId, session) {
    return queryWithSession(shipmentModel.findById(shipmentId), session);
  },
  async getWarehouse(warehouseId, session) {
    return queryWithSession(warehouseModel.findById(warehouseId), session);
  },
  async saveWarehouse(warehouse, session) {
    await warehouse.save({ session });
    return warehouse;
  },
  async createShipment(document, session) {
    const [shipment] = await shipmentModel.create([document], { session });
    return shipment;
  },
  async saveShipment(shipment, session) {
    await shipment.save({ session });
    return shipment;
  },
  async saveOrder(order, session) {
    await order.save({ session });
    return order;
  },
});

const comparableDestination = (destination) =>
  Object.fromEntries(
    ID_FIELDS.map((field) => [field, String(destination?.[field] ?? "")])
  );

const comparableWarehouse = (
  warehouse,
  warehouseId = warehouse?.warehouseId
) => ({
  warehouseId: idString(warehouseId),
  warehouseName: String(warehouse?.warehouseName ?? ""),
  warehouseCode: String(warehouse?.warehouseCode ?? ""),
  city: String(warehouse?.city ?? ""),
  state: String(warehouse?.state ?? ""),
  postalCode: String(warehouse?.postalCode ?? ""),
  country: String(warehouse?.country ?? ""),
});

const allocationKey = ({
  orderItemIndex,
  productId,
  product,
  variantId,
  warehouseId,
  warehouse,
}) =>
  [
    orderItemIndex,
    idString(productId ?? product),
    idString(variantId),
    idString(warehouseId ?? warehouse),
  ].join(":");

const aggregateAllocations = (allocations, getKey) => {
  const totals = new Map();
  for (const [index, allocation] of (allocations || []).entries()) {
    const key = getKey(allocation);
    const quantity = Number(allocation.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw createShipmentError(
        "Saved warehouse allocation details are invalid.",
        409,
        "SHIPMENT_ALLOCATION_INVALID",
        {
          expected: "positive whole-number quantity",
          actual: `allocation ${index}: ${String(allocation.quantity ?? "missing")}`,
        }
      );
    }
    totals.set(key, (totals.get(key) || 0) + quantity);
  }
  return totals;
};

const getAllocationMismatchFields = (expected, actual) => {
  const normalize = (allocations) => {
    const totals = new Map();
    for (const allocation of allocations || []) {
      const key = allocationKey({
        orderItemIndex: allocation.orderItemIndex,
        productId: allocation.productId ?? allocation.product,
        variantId: allocation.variantId,
        warehouseId:
          allocation.warehouseId ??
          allocation.warehouse?.warehouseId ??
          allocation.warehouse,
      });
      totals.set(key, (totals.get(key) || 0) + Number(allocation.quantity || 0));
    }
    return totals;
  };
  const expectedTotals = normalize(expected);
  const actualTotals = normalize(actual);
  if (
    expectedTotals.size === actualTotals.size &&
    [...expectedTotals].every(
      ([key, quantity]) => actualTotals.has(key)
    ) &&
    [...expectedTotals].some(
      ([key, quantity]) => actualTotals.get(key) !== quantity
    )
  ) {
    return ["quantity"];
  }
  if (
    expectedTotals.size !== actualTotals.size ||
    [...expectedTotals].some(
      ([key, quantity]) => actualTotals.get(key) !== quantity
    )
  ) {
    return ["allocation identity", "allocation quantity"];
  }
  return [];
};

const getReservationReadinessDiagnostics = (order, reservation) => {
  const diagnostics = [];
  const add = (code, message, expected, actual) => {
    diagnostics.push({ code, message, expected, actual });
  };
  if (!reservation) {
    add(
      "RESERVATION_NOT_FOUND",
      "No inventory reservation was found for this order.",
      "one matching reservation",
      "missing"
    );
    return diagnostics;
  }
  if (order.reservationRequired !== true) {
    add(
      "RESERVATION_NOT_REQUIRED",
      "The saved order does not record a required inventory reservation.",
      true,
      order.reservationRequired ?? null
    );
  }
  if (order.inventoryStatus !== "deducted") {
    add(
      "INVENTORY_SNAPSHOT_MISMATCH",
      "The order inventory status does not show a completed deduction.",
      "deducted",
      order.inventoryStatus ?? null
    );
  }
  if (!order.inventoryReservation) {
    add(
      "RESERVATION_REFERENCE_MISSING",
      "The order does not reference its inventory reservation.",
      "reservation ID",
      "missing"
    );
  } else if (idString(order.inventoryReservation) !== idString(reservation._id)) {
    add(
      "RESERVATION_REFERENCE_MISMATCH",
      "The order reservation reference does not match the saved reservation.",
      "matching reservation ID",
      "different reservation ID"
    );
  }
  if (idString(reservation.order) !== idString(order._id)) {
    add(
      "RESERVATION_ORDER_MISMATCH",
      "The saved reservation belongs to a different order.",
      "matching order ID",
      "different order ID"
    );
  }
  if (reservation.status !== "consumed") {
    add(
      "RESERVATION_NOT_CONSUMED",
      "The saved inventory reservation has not been consumed.",
      "consumed",
      reservation.status ?? null
    );
  }
  if (!reservation.consumedAt) {
    add(
      "RESERVATION_CONSUMPTION_TIMESTAMP_MISSING",
      "The consumed reservation has no recorded consumption time.",
      "consumed timestamp",
      "missing"
    );
  }
  return diagnostics;
};

const getSnapshotReadinessDiagnostic = (error) => {
  const diagnosticByErrorCode = {
    SHIPMENT_QUOTE_INVALID: [
      "QUOTE_SNAPSHOT_MISMATCH",
      "The saved quote is not bound to this order.",
    ],
    SHIPMENT_DESTINATION_MISMATCH: [
      "DESTINATION_SNAPSHOT_MISMATCH",
      "The saved order destination does not match the shipping quote.",
    ],
    SHIPMENT_ALLOCATION_MISMATCH: [
      "WAREHOUSE_ALLOCATION_MISMATCH",
      "Consumed reservation allocations do not match quoted allocations.",
    ],
    SHIPMENT_WAREHOUSE_SNAPSHOT_MISMATCH: [
      "WAREHOUSE_SNAPSHOT_MISMATCH",
      "The saved reservation warehouse snapshot does not match the quote.",
    ],
    SHIPMENT_PACKAGE_ALLOCATION_MISMATCH: [
      "PACKAGE_CONTENTS_MISMATCH",
      "Saved package contents do not match allocated order quantities.",
    ],
    SHIPMENT_PACKAGE_MEASUREMENTS_INVALID: [
      "PACKAGE_MEASUREMENTS_INVALID",
      "Saved package weights or dimensions are invalid.",
    ],
    SHIPMENT_ALLOCATION_INVALID: [
      "ALLOCATION_INVALID",
      "A saved allocation has an invalid quantity.",
    ],
    SHIPMENT_QUOTE_ASSUMPTIONS_CHANGED: [
      "QUOTE_SNAPSHOT_MISMATCH",
      "The saved shipment snapshot does not match the shipping quote.",
    ],
  };
  const [code, message] = diagnosticByErrorCode[error?.code] || [
    "ORDER_SNAPSHOT_MISMATCH",
    "Saved order, reservation, quote, or package snapshots do not reconcile.",
  ];
  return { code, message, ...(error?.diagnosticValues || {}) };
};

const getShipmentReadinessPreview = async (
  orderId,
  repository,
  providerCapabilities = {},
  provider = null,
  configLoader = getShippingConfig
) => {
  if (!mongoose.Types.ObjectId.isValid(String(orderId))) {
    throw createShipmentError(
      "Order ID is invalid.",
      400,
      "SHIPMENT_ORDER_ID_INVALID"
    );
  }
  const order = await repository.getOrder(orderId);
  if (!order) {
    throw createShipmentError("Order was not found.", 404, "ORDER_NOT_FOUND");
  }
  const [quote, reservation, shipments] = await Promise.all([
    order.shippingQuote ? repository.getQuote(order.shippingQuote) : null,
    repository.getReservation(orderId),
    repository.listShipments(orderId),
  ]);

  const paymentReady = Boolean(
    order.paymentStatus === "paid" &&
      order.paymentMethod === "Razorpay" &&
      order.paymentProvider === "Razorpay" &&
      order.paymentCaptureStatus === "captured" &&
      order.paymentCapturedAt &&
      order.razorpayPaymentId
  );
  const orderLifecycleReady = ["confirmed", "processing"].includes(
    order.orderStatus
  );
  const inventoryReady = Boolean(
    order.reservationRequired === true &&
      order.inventoryStatus === "deducted" &&
      order.inventoryReservation &&
      idString(order.inventoryReservation) === idString(reservation?._id) &&
      idString(reservation?.order) === idString(order._id) &&
      reservation?.status === "consumed" &&
      reservation?.consumedAt
  );
  const diagnostics = getReservationReadinessDiagnostics(order, reservation);
  const unresolvedBooking = hasUnresolvedBooking(shipments);
  if (unresolvedBooking) {
    diagnostics.push({
      code: "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED",
      message:
        "An earlier shipment booking outcome is unresolved; reconcile it before creating another shipment.",
    });
  }
  const destination = quote?.destination;
  const addressReady = Boolean(
    destination &&
      [
        destination.fullName,
        destination.addressLine1,
        destination.city,
        destination.state,
        destination.country,
      ].every(
        (value) => typeof value === "string" && value.trim().length > 0
      ) &&
      typeof destination.phone === "string" &&
      /^\+?[0-9().\s-]{7,24}$/.test(destination.phone) &&
      hasValidAddressPin(destination)
  );

  let groups = [];
  let snapshotReady = Boolean(quote);
  if (quote?.packagePlan?.packages?.length) {
    try {
      groups = groupQuotePackages(quote);
      for (const group of groups) {
        assertShipmentMatchesQuote(
          {
            quote: quote._id,
            warehouse: {
              warehouseId: group.warehouseId,
              ...group.warehouse,
            },
            destination: quote.destination,
            packages: group.packages,
          },
          quote
        );
      }
    } catch (error) {
      snapshotReady = false;
      groups = [];
      diagnostics.push(getSnapshotReadinessDiagnostic(error));
    }
  } else {
    snapshotReady = false;
    diagnostics.push({
      code: "PACKAGE_PLAN_MISSING",
      message: "A saved shipping quote with at least one package is required.",
    });
  }
  if (paymentReady && inventoryReady && orderLifecycleReady) {
    try {
      assertShipmentEligibility({ order, quote, reservation });
    } catch (error) {
      snapshotReady = false;
      diagnostics.push(getSnapshotReadinessDiagnostic(error));
    }
  }

  let rateEstimateDivisor = null;
  let rateEstimateConfigurationError = null;
  if (
    groups.length > 0 &&
    typeof provider?.validateRateEstimateInput === "function"
  ) {
    try {
      rateEstimateDivisor =
        configLoader().volumetricDivisorCm3PerKg;
    } catch (error) {
      rateEstimateConfigurationError = error;
      diagnostics.push({
        code: error?.code || "SHIPPING_CONFIGURATION_INVALID",
        message:
          error?.message ||
          "The rate-estimation configuration is invalid.",
      });
    }
  }

  const preparedGroups = await Promise.all(
    groups.map(async (group) => {
      const warehouse = repository.getWarehouse
        ? await repository.getWarehouse(group.warehouseId)
        : null;
      const shipmentKey = makeShipmentKey(order._id, quote._id, group);
      const shipmentReference = makeProviderShipmentReference(
        "delhivery",
        shipmentKey
      );
      const prepared = prepareShipmentPayload({
        providerId: "delhivery",
        shipmentReference,
        order,
        destination,
        group,
        warehouse,
        reservation,
      });
      const providerInputAvailable = Boolean(
        prepared.addressReady &&
          prepared.packageMeasurementsReady &&
          warehouseMatchesSnapshot(warehouse, group.warehouse) &&
          typeof warehouse?.delhiveryPickupLocationName === "string" &&
          warehouse.delhiveryPickupLocationName.trim()
      );
      if (
        providerInputAvailable &&
        typeof provider?.validateShipmentInput === "function"
      ) {
        try {
          provider.validateShipmentInput(
            providerRequest(
              group,
              destination,
              shipmentKey,
              provider.id,
              { order, dispatchWarehouse: warehouse }
            )
          );
        } catch (error) {
          diagnostics.push({
            code: error?.code || "DELHIVERY_SHIPMENT_INPUT_INVALID",
            message:
              error?.message ||
              "The saved shipment payload does not satisfy Delhivery validation.",
          });
          prepared.blockers.push(
            error?.message ||
              "The saved shipment payload does not satisfy Delhivery validation."
          );
          prepared.payloadReady = false;
          prepared.payload = null;
        }
      }
      let rateEstimateReady = true;
      if (typeof provider?.validateRateEstimateInput === "function") {
        rateEstimateReady = false;
        if (rateEstimateConfigurationError) {
          prepared.blockers.push(
            rateEstimateConfigurationError.message ||
              "Rate-estimation configuration is invalid."
          );
        } else if (providerInputAvailable) {
          try {
            for (const packageItem of group.packages) {
              provider.validateRateEstimateInput(
                providerRequest(
                  { ...group, packages: [packageItem] },
                  destination,
                  "",
                  provider.id,
                  {
                    order,
                    dispatchWarehouse: warehouse,
                    volumetricDivisorCm3PerKg: rateEstimateDivisor,
                  }
                )
              );
            }
            rateEstimateReady = true;
          } catch (error) {
            diagnostics.push({
              code: error?.code || "DELHIVERY_RATE_INPUT_INVALID",
              message:
                error?.message ||
                "The rate-estimation input does not satisfy provider validation.",
            });
            prepared.blockers.push(
              error?.message ||
                "The rate-estimation input does not satisfy provider validation."
            );
          }
        }
        if (!rateEstimateReady) {
          prepared.payloadReady = false;
          prepared.payload = null;
        }
      }
      if (!paymentReady) {
        prepared.blockers = [
          "Captured prepaid payment readiness is not satisfied.",
          ...prepared.blockers.filter(
            (blocker) =>
              blocker !==
              "Captured prepaid payment readiness is not satisfied."
          ),
        ];
        prepared.payloadReady = false;
        prepared.payload = null;
      }
      if (!inventoryReady || !snapshotReady || !orderLifecycleReady) {
        prepared.payloadReady = false;
        prepared.payload = null;
        if (!inventoryReady) {
          prepared.inventoryReady = false;
          prepared.blockers.push(
            "A matching consumed inventory reservation is required."
          );
        }
        if (!snapshotReady) {
          prepared.blockers.push(
            "Saved order, allocation, reservation, and package snapshots could not be reconciled."
          );
        }
        if (!orderLifecycleReady) {
          prepared.blockers.push(
            "Order lifecycle is not ready for shipment preparation."
          );
        }
      }
      return {
        shipmentReference,
        warehouse: {
          warehouseId: group.warehouseId,
          name: group.warehouse?.warehouseName || "",
          code: group.warehouse?.warehouseCode || "",
          status: prepared.warehouseReady ? "ready" : "blocked",
          pickupLocationStatus: prepared.pickupLocationStatus,
          pickupLocationName:
            typeof warehouse?.delhiveryPickupLocationName === "string"
              ? warehouse.delhiveryPickupLocationName
              : null,
        },
        packageCount: group.packages.length,
        packages: group.packages.map((packageItem) => {
          const packageContents =
            Array.isArray(packageItem.contents) &&
            packageItem.contents.length > 0
              ? packageItem.contents
              : [
                  {
                    orderItemIndex: packageItem.orderItemIndex,
                    productId: packageItem.productId,
                    variantId: packageItem.variantId,
                    quantity: packageItem.quantity,
                    sku: "",
                  },
                ];
          return {
            packageNumber: packageItem.packageNumber,
            quantity: packageItem.quantity,
            actualWeightKg: packageItem.actualWeightKg,
            volumetricWeightKg: packageItem.volumetricWeightKg,
            chargeableWeightKg: packageItem.chargeableWeightKg,
            lengthCm: packageItem.lengthCm,
            widthCm: packageItem.widthCm,
            heightCm: packageItem.heightCm,
            contents: packageContents.map((content) => {
              const item = resolveOrderItemReference(order, content)?.item;
              return {
                title:
                  typeof item?.title === "string" ? item.title : "",
                sku:
                  typeof content.sku === "string" && content.sku
                    ? content.sku
                    : typeof item?.sku === "string"
                      ? item.sku
                      : "",
                quantity: content.quantity,
              };
            }),
          };
        }),
        classification:
          group.packages.length > 1
            ? "potential_multi_piece"
            : "single_piece",
        paymentReady,
        inventoryReady: prepared.inventoryReady,
        addressReady: prepared.addressReady,
        packageMeasurementsReady: prepared.packageMeasurementsReady,
        rateEstimateReady,
        payloadReady: prepared.payloadReady,
        blockers: [...new Set(prepared.blockers)],
      };
    })
  );

  const pickupWarehouseIds = [
    ...new Set(
      shipments
        .filter((shipment) => shipment.providerId === "delhivery")
        .map((shipment) => idString(shipment.warehouse?.warehouseId))
        .filter(Boolean)
    ),
  ];
  const pickupWarehouses = await Promise.all(
    pickupWarehouseIds.map((warehouseId) =>
      repository.getWarehouse ? repository.getWarehouse(warehouseId) : null
    )
  );
  const pickupGroups = groupPickupReadiness(
    shipments.map((shipment) => ({
      ...shipment.toObject?.(),
      ...shipment,
      orderStatus: order.orderStatus,
    })),
    pickupWarehouses.filter(Boolean)
  );

  const packageCount =
    quote?.packagePlan?.packages?.length || 0;
  const warehouseReady =
    preparedGroups.length > 0 &&
    preparedGroups.every((group) => group.warehouse.status === "ready");
  const packageMeasurementsReady =
    preparedGroups.length > 0 &&
    preparedGroups.every((group) => group.packageMeasurementsReady);
  const rateEstimateReady =
    preparedGroups.length > 0 &&
    preparedGroups.every((group) => group.rateEstimateReady);
  const blockers = [];
  if (!paymentReady) {
    blockers.push("Captured prepaid payment readiness is not satisfied.");
  }
  if (!inventoryReady || !snapshotReady) {
    blockers.push(
      "A matching consumed inventory reservation and reconciled order snapshots are required."
    );
  }
  if (!addressReady) {
    blockers.push(
      "Consignee name, phone, complete address, and six-digit destination PIN are required."
    );
  }
  if (!warehouseReady) {
    blockers.push(
      "An active dispatch warehouse with a verified Delhivery pickup location is required."
    );
  }
  if (!packageMeasurementsReady) {
    blockers.push(
      "Verified package contents, gross weights, and external dimensions are required."
    );
  }
  if (!rateEstimateReady) {
  blockers.push(
    "Rate-estimation inputs do not satisfy deterministic provider validation."
  );
  }
  if (
    preparedGroups.length === 0 ||
    preparedGroups.some((group) => !group.payloadReady)
  ) {
    blockers.push(
      "The shipment payload does not satisfy deterministic provider validation."
    );
  }
  if (!orderLifecycleReady) {
    blockers.push("Order lifecycle is not ready for shipment preparation.");
  }
  if (!preparedGroups.length) {
    blockers.push("A valid saved package plan is required.");
  }
  const bookingBlockers = [];
  if (unresolvedBooking) {
    bookingBlockers.push(
      "An earlier shipment booking outcome must be reconciled before creating another shipment."
    );
  }
  if (providerCapabilities.serviceability !== true) {
    bookingBlockers.push("Delhivery PIN serviceability is unavailable.");
  }
  if (providerCapabilities.rateEstimation !== true) {
    bookingBlockers.push("Delhivery live shipping rates are unavailable.");
  }
  if (providerCapabilities.shipmentCreation !== true) {
    bookingBlockers.push("Shipment creation is not implemented or enabled.");
  }
  if (providerCapabilities.shipmentReconciliation !== true) {
    bookingBlockers.push(
      "Booking reconciliation is required before shipment retries."
    );
  }
  if (blockers.length > 0) {
    bookingBlockers.push(...blockers);
  }
  return {
    orderId: String(order._id),
    paymentReady,
    inventoryReady,
    snapshotsReady: snapshotReady,
    diagnostics,
    addressReady,
    warehouseReady,
    packageMeasurementsReady,
    rateEstimateReady,
    payloadReady: blockers.length === 0,
    blockers,
    shipmentReference:
      preparedGroups.length === 1
        ? preparedGroups[0].shipmentReference
        : null,
    packageCount,
    shipmentCount: preparedGroups.length,
    quotedCourierCost: quote?.quotedCourierCost
      ? {
          amount: Number.isFinite(quote.quotedCourierCost.amount)
            ? quote.quotedCourierCost.amount
            : null,
          currency:
            typeof quote.quotedCourierCost.currency === "string"
              ? quote.quotedCourierCost.currency
              : null,
        }
      : null,
    classification:
      preparedGroups.some(
        (group) => group.classification === "potential_multi_piece"
      )
        ? "potential_multi_piece"
        : preparedGroups.length > 1
          ? "multiple_single_piece_shipments"
          : packageCount === 1
            ? "single_piece"
            : "unknown",
    groups: preparedGroups,
    pickupGroups,
    existingShipmentCount: shipments.length,
    bookingEnabled: bookingBlockers.length === 0,
    bookingBlockers: [...new Set(bookingBlockers)],
  };
};

const assertShipmentEligibility = ({ order, quote, reservation }) => {
  if (!order || order.paymentStatus !== "paid") {
    throw createShipmentError(
      "Only paid orders can be shipped.",
      409,
      "SHIPMENT_PAYMENT_REQUIRED"
    );
  }
  if (
    order.paymentMethod !== "Razorpay" ||
    order.paymentProvider !== "Razorpay" ||
    order.paymentCaptureStatus !== "captured" ||
    !order.paymentCapturedAt ||
    !order.razorpayPaymentId
  ) {
    throw createShipmentError(
      "A captured Razorpay payment is required before shipment booking.",
      409,
      "SHIPMENT_PAYMENT_NOT_CAPTURED"
    );
  }
  if (order.orderStatus === "cancelled") {
    throw createShipmentError(
      "Cancelled orders cannot be shipped.",
      409,
      "SHIPMENT_ORDER_CANCELLED"
    );
  }
  if (
    !["confirmed", "processing", "shipped", "delivered"].includes(
      order.orderStatus
    ) ||
    [
      "expired",
      "reconciliation_required",
      "reserved",
      "not_started",
    ].includes(order.fulfilmentStatus)
  ) {
    throw createShipmentError(
      "The order is not in a fulfilment-ready state.",
      409,
      "SHIPMENT_ORDER_NOT_READY"
    );
  }
  if (
    order.reservationRequired !== true ||
    order.inventoryStatus !== "deducted" ||
    !order.inventoryReservation ||
    !reservation ||
    !sameReference(reservation.order, order._id) ||
    !sameReference(reservation._id, order.inventoryReservation) ||
    reservation.status !== "consumed" ||
    !reservation.consumedAt
  ) {
    throw createShipmentError(
      "A successfully consumed inventory reservation is required before shipment booking.",
      409,
      "SHIPMENT_RESERVATION_NOT_CONSUMED"
    );
  }
  if (
    !quote ||
    !sameReference(order.shippingQuote, quote._id) ||
    quote.status !== "used" ||
    !sameReference(quote.boundOrder, order._id)
  ) {
    throw createShipmentError(
      "A quote bound to this order is required before shipment booking.",
      409,
      "SHIPMENT_QUOTE_INVALID"
    );
  }
  if (
    !order.shippingDestination ||
    JSON.stringify(comparableDestination(order.shippingDestination)) !==
      JSON.stringify(comparableDestination(quote.destination))
  ) {
    throw createShipmentError(
      "The saved order destination does not match the shipping quote.",
      409,
      "SHIPMENT_DESTINATION_MISMATCH"
    );
  }

  const quotedAllocations = (quote.allocations || []).map((allocation) => {
    const itemReference = resolveOrderItemReference(order, allocation);
    const snapshot = allocation.toObject?.() || allocation;
    return {
      ...snapshot,
      orderItemIndex:
        itemReference?.orderItemIndex ?? allocation.orderItemIndex,
      warehouseId: allocation.warehouse?.warehouseId,
      resolvedItem: itemReference?.item ?? null,
    };
  });
  const reservationAllocations = reservation.allocations.map((allocation) => {
    const itemReference = resolveOrderItemReference(order, allocation);
    const snapshot = allocation.toObject?.() || allocation;
    return {
      ...snapshot,
      orderItemIndex:
        itemReference?.orderItemIndex ?? allocation.orderItemIndex,
      resolvedItem: itemReference?.item ?? null,
    };
  });
  const quoteTotals = aggregateAllocations(quotedAllocations, allocationKey);
  const reservationTotals = aggregateAllocations(
    reservationAllocations,
    allocationKey
  );
  const unresolvedItemReference =
    quotedAllocations.some((allocation) => !allocation.resolvedItem) ||
    reservationAllocations.some((allocation) => !allocation.resolvedItem);
  if (
    unresolvedItemReference ||
    quoteTotals.size === 0 ||
    quoteTotals.size !== reservationTotals.size ||
    [...quoteTotals].some(
      ([key, quantity]) => reservationTotals.get(key) !== quantity
    )
  ) {
    const mismatchFields =
      unresolvedItemReference
        ? ["order item identity"]
        : getAllocationMismatchFields(
            quotedAllocations,
            reservationAllocations
          );
    if (mismatchFields.length === 0) {
      mismatchFields.push("allocation identity");
    }
    throw createShipmentError(
      "The consumed reservation does not match the quoted warehouse allocations.",
      409,
      "SHIPMENT_ALLOCATION_MISMATCH",
      {
        expected: `${quoteTotals.size} allocation group(s), ${
          [...quoteTotals.values()].reduce((sum, quantity) => sum + quantity, 0)
        } unit(s)`,
        actual: `${reservationTotals.size} allocation group(s), ${
          [...reservationTotals.values()].reduce(
            (sum, quantity) => sum + quantity,
            0
          )
        } unit(s)`,
        mismatchFields,
      }
    );
  }
  const reservationByKey = new Map(
    reservationAllocations.map((allocation) => [
      allocationKey(allocation),
      allocation,
    ])
  );
  for (const allocation of quotedAllocations) {
    const item = allocation.resolvedItem;
    const key = allocationKey({
      orderItemIndex: allocation.orderItemIndex,
      productId: allocation.productId,
      variantId: allocation.variantId,
      warehouseId: allocation.warehouse?.warehouseId,
    });
    const reserved = reservationByKey.get(key);
    const quoteWarehouse = comparableWarehouse(allocation.warehouse);
    const reservedWarehouse = comparableWarehouse(
      reserved?.warehouseSnapshot,
      reserved?.warehouse
    );
    const mismatchFields = [];
    if (Number(allocation.warehouse?.quantity) !== allocation.quantity) {
      mismatchFields.push("quoted warehouse quantity");
    }
    if (!item) {
      mismatchFields.push("order item");
    } else {
      if (item.inventoryMode !== "warehouse") {
        mismatchFields.push("order inventory mode");
      }
      if (idString(item.product) !== idString(allocation.productId)) {
        mismatchFields.push("product reference");
      }
      if (idString(item.variantId) !== idString(allocation.variantId)) {
        mismatchFields.push("variant reference");
      }
    }
    if (!reserved) {
      mismatchFields.push("reservation allocation");
    } else if (
      JSON.stringify(quoteWarehouse) !== JSON.stringify(reservedWarehouse)
    ) {
      mismatchFields.push("warehouse snapshot");
    }
    if (mismatchFields.length > 0) {
      throw createShipmentError(
        "The reservation warehouse snapshot does not match the saved quote.",
        409,
        "SHIPMENT_WAREHOUSE_SNAPSHOT_MISMATCH",
        {
          expected: "all order, reservation, and quote references match",
          actual: `mismatch: ${mismatchFields.join(", ")}`,
        }
      );
    }
  }

  const packages = quote.packagePlan?.packages || [];
  const packageAllocations = packages.flatMap((packageItem) => {
    const contents = Array.isArray(packageItem.contents)
      ? packageItem.contents
      : [];
    if (
      contents.length > 0 &&
      contents.reduce((total, content) => total + Number(content.quantity), 0) !==
        Number(packageItem.quantity)
    ) {
      throw createShipmentError(
        "A package content quantity does not match its saved package total.",
        409,
        "SHIPMENT_PACKAGE_ALLOCATION_MISMATCH"
      );
    }
    return (contents.length > 0 ? contents : [packageItem]).map(
      (content) => {
        const itemReference = resolveOrderItemReference(order, content);
        if (!itemReference) {
          throw createShipmentError(
            "The saved package does not match an order item.",
            409,
            "SHIPMENT_PACKAGE_ALLOCATION_MISMATCH",
            {
              expected: "one matching order item",
              actual: "package product or variant identity is missing or ambiguous",
            }
          );
        }
        return {
          orderItemIndex: itemReference.orderItemIndex,
          productId: content.productId,
          variantId: content.variantId,
          warehouseId: packageItem.warehouseId,
          quantity: content.quantity,
        };
      }
    );
  });
  const packageTotals = aggregateAllocations(
    packageAllocations,
    allocationKey
  );
  if (
    [...packageTotals].some(
      ([key, quantity]) =>
        !quoteTotals.has(key) || quantity > quoteTotals.get(key)
    )
  ) {
    throw createShipmentError(
      "The saved package plan does not match the warehouse allocation.",
      409,
      "SHIPMENT_PACKAGE_ALLOCATION_MISMATCH",
      {
        expected: "package quantities do not exceed quoted allocations",
        actual: "one or more package allocation quantities exceed their quote",
      }
    );
  }
  for (const [index, item] of (order.items || []).entries()) {
    const allocatedQuantity = [...quoteTotals.entries()]
      .filter(([key]) => Number(key.split(":")[0]) === index)
      .reduce((sum, [, quantity]) => sum + quantity, 0);
    const packagedQuantity = [...packageTotals.entries()]
      .filter(([key]) => Number(key.split(":")[0]) === index)
      .reduce((sum, [, quantity]) => sum + quantity, 0);
    const expectedPackageQuantity =
      item.shippingRequired === false ? 0 : item.quantity;
    if (
      (item.inventoryMode === "warehouse" &&
        allocatedQuantity !== item.quantity) ||
      packagedQuantity !== expectedPackageQuantity
    ) {
      throw createShipmentError(
        "The saved warehouse allocations and package plan do not match the order items.",
        409,
        "SHIPMENT_PACKAGE_ALLOCATION_MISMATCH",
        {
          expected: `order item ${index} allocation=${
            item.inventoryMode === "warehouse" ? item.quantity : 0
          }, package=${expectedPackageQuantity}`,
          actual: `order item ${index} allocation=${allocatedQuantity}, package=${packagedQuantity}`,
        }
      );
    }
  }
  for (const packageItem of packages) {
    const invalidMeasurements = [
      ["actualWeightKg", packageItem.actualWeightKg],
      ["volumetricWeightKg", packageItem.volumetricWeightKg],
      ["chargeableWeightKg", packageItem.chargeableWeightKg],
      ["lengthCm", packageItem.lengthCm],
      ["widthCm", packageItem.widthCm],
      ["heightCm", packageItem.heightCm],
      ["volumeCm3", packageItem.volumeCm3],
    ].filter(([, value]) => !Number.isFinite(value) || value <= 0);
    if (invalidMeasurements.length > 0) {
      throw createShipmentError(
        "A package has invalid weight or dimensions.",
        409,
        "SHIPMENT_PACKAGE_MEASUREMENTS_INVALID",
        {
          expected: "all package weights and dimensions are positive numbers",
          actual: `invalid fields: ${invalidMeasurements
            .map(([field]) => field)
            .join(", ")}`,
        }
      );
    }
  }
};

const groupQuotePackages = (quote) => {
  const groups = [];
  for (const packageItem of quote.packagePlan.packages) {
    const warehouseId = idString(packageItem.warehouseId);
    const allocation = (quote.allocations || []).find(
      (candidate) =>
        idString(candidate.warehouse?.warehouseId) === warehouseId
    );
    if (!allocation?.warehouse) {
      throw createShipmentError(
        "A package is missing its warehouse snapshot.",
        409,
        "SHIPMENT_WAREHOUSE_SNAPSHOT_MISSING"
      );
    }
    groups.push({
      warehouseId,
      warehouse:
        allocation.warehouse.toObject?.() || allocation.warehouse,
      packages: [packageItem],
    });
  }
  return groups;
};

const makeShipmentKey = (orderId, quoteId, group) =>
  crypto
    .createHash("sha256")
    .update(
      [
        String(orderId),
        String(quoteId),
        group.warehouseId,
        ...group.packages
          .map(
            (packageItem) =>
              `${packageItem.packageNumber}:${packageItem.orderItemIndex}`
          )
          .sort(),
      ].join("|")
    )
    .digest("hex");

const packageSignature = (packageItem) => ({
  packageNumber: packageItem.packageNumber,
  orderItemIndex: packageItem.orderItemIndex,
  productId: idString(packageItem.productId),
  variantId: idString(packageItem.variantId),
  warehouseId: idString(packageItem.warehouseId),
  quantity: packageItem.quantity,
  actualWeightKg: packageItem.actualWeightKg,
  volumetricWeightKg: packageItem.volumetricWeightKg,
  chargeableWeightKg: packageItem.chargeableWeightKg,
  lengthCm: packageItem.lengthCm,
  widthCm: packageItem.widthCm,
  heightCm: packageItem.heightCm,
  volumeCm3: packageItem.volumeCm3,
  contents: (packageItem.contents || [])
    .map((content) => ({
      orderItemIndex: content.orderItemIndex,
      productId: idString(content.productId),
      variantId: idString(content.variantId),
      sku: String(content.sku || ""),
      quantity: content.quantity,
      unitWeightKg: content.unitWeightKg,
      unitLengthCm: content.unitLengthCm,
      unitWidthCm: content.unitWidthCm,
      unitHeightCm: content.unitHeightCm,
    }))
    .sort(
      (left, right) =>
        left.orderItemIndex - right.orderItemIndex ||
        left.productId.localeCompare(right.productId) ||
        String(left.variantId || "").localeCompare(
          String(right.variantId || "")
        )
    ),
  packagingProfileSnapshot: packageItem.packagingProfileSnapshot
    ? {
        profileId: idString(packageItem.packagingProfileSnapshot.profileId),
        code: packageItem.packagingProfileSnapshot.code,
        name: packageItem.packagingProfileSnapshot.name,
        type: packageItem.packagingProfileSnapshot.type,
        revision: packageItem.packagingProfileSnapshot.revision,
        internalDimensionsCm:
          packageItem.packagingProfileSnapshot.internalDimensionsCm,
        externalDimensionsCm:
          packageItem.packagingProfileSnapshot.externalDimensionsCm,
        emptyPackagingWeightKg:
          packageItem.packagingProfileSnapshot.emptyPackagingWeightKg,
        maxPayloadWeightKg:
          packageItem.packagingProfileSnapshot.maxPayloadWeightKg,
      }
    : null,
});

const assertShipmentMatchesQuote = (shipment, quote) => {
  const warehouseId = idString(shipment.warehouse?.warehouseId);
  const quoteAllocation = (quote.allocations || []).find(
    (allocation) =>
      idString(allocation.warehouse?.warehouseId) === warehouseId
  );
  const shipmentPackageNumbers = new Set(
    (shipment.packages || []).map((packageItem) =>
      Number(packageItem.packageNumber)
    )
  );
  const quotePackages = (quote.packagePlan?.packages || [])
    .filter(
      (packageItem) =>
        idString(packageItem.warehouseId) === warehouseId &&
        shipmentPackageNumbers.has(Number(packageItem.packageNumber))
    )
    .map(packageSignature)
    .sort((left, right) => left.packageNumber - right.packageNumber);
  const savedPackages = (shipment.packages || [])
    .map(packageSignature)
    .sort((left, right) => left.packageNumber - right.packageNumber);
  const mismatchFields = [];
  if (!sameReference(shipment.quote, quote._id)) {
    mismatchFields.push("quote reference");
  }
  if (JSON.stringify(quotePackages) !== JSON.stringify(savedPackages)) {
    mismatchFields.push("package snapshot");
  }
  if (!quoteAllocation) {
    mismatchFields.push("warehouse allocation");
  } else if (
    JSON.stringify(comparableWarehouse(shipment.warehouse)) !==
    JSON.stringify(comparableWarehouse(quoteAllocation.warehouse))
  ) {
    mismatchFields.push("warehouse snapshot");
  }
  if (
    JSON.stringify(comparableDestination(shipment.destination)) !==
    JSON.stringify(comparableDestination(quote.destination))
  ) {
    mismatchFields.push("destination snapshot");
  }
  if (mismatchFields.length > 0) {
    throw createShipmentError(
      "The shipment snapshot no longer matches the saved quote.",
      409,
      "SHIPMENT_QUOTE_ASSUMPTIONS_CHANGED",
      {
        expected: "quote, package, warehouse, and destination snapshots match",
        actual: `mismatch: ${mismatchFields.join(", ")}`,
      }
    );
  }
};

const shipmentInputFingerprint = ({ order, quote, reservation }) => {
  const allocations = (reservation.allocations || [])
    .map((allocation) => ({
      key: allocationKey(allocation),
      quantity: allocation.quantity,
      warehouseSnapshot: allocation.warehouseSnapshot,
    }))
    .sort((left, right) => left.key.localeCompare(right.key));
  const packages = (quote.packagePlan?.packages || [])
    .map(packageSignature)
    .sort((left, right) => left.packageNumber - right.packageNumber);
  const items = (order.items || []).map((item) => ({
    product: idString(item.product),
    variantId: idString(item.variantId),
    quantity: item.quantity,
    inventoryMode: item.inventoryMode,
    shippingRequired: item.shippingRequired !== false,
  }));
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        orderId: idString(order._id),
        paymentStatus: order.paymentStatus,
        paymentProvider: order.paymentProvider,
        paymentCaptureStatus: order.paymentCaptureStatus,
        paymentCapturedAt: order.paymentCapturedAt,
        reservationStatus: reservation.status,
        consumedAt: reservation.consumedAt,
        destination: comparableDestination(quote.destination),
        allocations,
        packages,
        items,
      })
    )
    .digest("hex");
};

const providerRequest = (
  group,
  destination,
  idempotencyKey,
  providerId,
  {
    order,
    dispatchWarehouse,
    volumetricDivisorCm3PerKg = null,
  } = {}
) => {
  const warehouseRecord =
    dispatchWarehouse?.toObject?.() || dispatchWarehouse || {};
  const packages = group.packages.map((packageItem) => {
    const packageContents =
      Array.isArray(packageItem.contents) && packageItem.contents.length > 0
        ? packageItem.contents
        : [
            {
              orderItemIndex: packageItem.orderItemIndex,
              productId: packageItem.productId,
              variantId: packageItem.variantId,
              quantity: packageItem.quantity,
              sku: "",
            },
          ];
    const contents = packageContents.map((content) => {
      const itemReference = resolveOrderItemReference(order, content);
      const item = itemReference?.item;
      const itemQuantity = Number(item?.quantity);
      const unitValue =
        Number.isFinite(Number(item?.subtotal)) &&
        Number.isInteger(itemQuantity) &&
        itemQuantity > 0
          ? Number(item.subtotal) / itemQuantity
          : NaN;
      return {
        orderItemIndex:
          itemReference?.orderItemIndex ?? content.orderItemIndex,
        productId: idString(content.productId),
        variantId: idString(content.variantId),
        quantity: content.quantity,
        title: typeof item?.title === "string" ? item.title : "",
        sku:
          typeof content.sku === "string" && content.sku
            ? content.sku
            : typeof item?.sku === "string"
              ? item.sku
              : "",
        unitValue,
        declaredAmount: unitValue * content.quantity,
      };
    });
    return {
      packageNumber: packageItem.packageNumber,
      orderItemIndex:
        resolveOrderItemReference(order, packageItem)?.orderItemIndex ??
        packageItem.orderItemIndex,
      quantity: packageItem.quantity,
      actualWeightKg: packageItem.actualWeightKg,
      volumetricWeightKg: packageItem.volumetricWeightKg,
      chargeableWeightKg: packageItem.chargeableWeightKg,
      lengthCm: packageItem.lengthCm,
      widthCm: packageItem.widthCm,
      heightCm: packageItem.heightCm,
      title: contents
        .map((content) => content.title.trim())
        .filter(Boolean)
        .join(", "),
      sku: contents
        .map((content) => content.sku.trim())
        .filter(Boolean)
        .join(", "),
      unitValue:
        contents.reduce(
          (total, content) => total + content.declaredAmount,
          0
        ) / Number(packageItem.quantity),
      contents,
    };
  });
  const declaredAmount = packages.reduce(
    (total, packageItem) =>
      total + packageItem.unitValue * packageItem.quantity,
    0
  );
  const productsDescription = packages
    .map((packageItem) => packageItem.title.trim())
    .filter(Boolean)
    .join(", ")
    .slice(0, 200);
  const warehouse = {
    ...group.warehouse,
    postalCode: normalizeAddressPinCode(group.warehouse),
    warehouseName:
      group.warehouse?.warehouseName || warehouseRecord.name || "",
    warehouseCode:
      group.warehouse?.warehouseCode || warehouseRecord.code || "",
    addressLine1:
      warehouseRecord.addressLine1 || group.warehouse?.addressLine1 || "",
    phone: warehouseRecord.phone || group.warehouse?.phone || "",
    contactPerson:
      warehouseRecord.contactPerson ||
      group.warehouse?.contactPerson ||
      "",
    pickupLocationName:
      warehouseRecord.delhiveryPickupLocationName ||
      group.warehouse?.pickupLocationName ||
      "",
  };
  const destinationRecord = destination?.toObject?.() || destination;
  return {
    ...(idempotencyKey
      ? {
          clientReference: idempotencyKey,
          idempotencyKey,
          providerOrderReference: makeProviderShipmentReference(
            providerId,
            idempotencyKey
          ),
        }
      : {}),
    origin: {
      postalCode: normalizeAddressPinCode(warehouse),
      city: warehouse.city,
      state: warehouse.state,
      country: warehouse.country,
    },
    warehouse,
    destination: {
      ...destinationRecord,
      postalCode: normalizeAddressPinCode(destinationRecord),
    },
    paymentMode: "prepaid",
    shippingMode: "S",
    shipmentStatus: "Delivered",
    volumetricDivisorCm3PerKg,
    packages,
    declaredAmount,
    productsDescription,
    quantity: packages.reduce(
      (total, packageItem) => total + packageItem.quantity,
      0
    ),
  };
};

const normalizeProviderRateEstimates = (rates) => {
  if (!Array.isArray(rates) || rates.length === 0) {
    throw new ShippingError(
      "The shipping provider returned no package rate estimates.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  const normalizedRates = rates.map((rate) => {
    const currency =
      typeof rate?.currency === "string"
        ? rate.currency.trim().toUpperCase()
        : "";
    const estimatedCostPaise = toShippingPaise(rate?.estimatedCost, {
      code: "SHIPPING_PROVIDER_RESPONSE_INVALID",
      statusCode: 502,
      message: "The shipping provider returned an invalid rate estimate.",
    });
    if (
      !/^[A-Z]{3}$/.test(currency) ||
      (rate?.estimatedDeliveryDays != null &&
        (!Number.isFinite(rate.estimatedDeliveryDays) ||
          rate.estimatedDeliveryDays < 0)) ||
      (rate?.historicalPerformance != null &&
        (!Number.isFinite(rate.historicalPerformance) ||
          rate.historicalPerformance < 0 ||
          rate.historicalPerformance > 1))
    ) {
      throw new ShippingError(
        "The shipping provider returned an invalid normalized rate.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
    return {
      estimatedCostPaise,
      currency,
      estimatedDeliveryDays: rate.estimatedDeliveryDays ?? null,
      historicalPerformance: rate.historicalPerformance ?? null,
    };
  });
  const currencies = new Set(
    normalizedRates.map((rate) => rate.currency)
  );
  const totalPaise = normalizedRates.reduce(
    (total, rate) => total + rate.estimatedCostPaise,
    0
  );
  if (currencies.size !== 1 || !Number.isSafeInteger(totalPaise)) {
    throw new ShippingError(
      "The provider returned inconsistent currencies or an unsupported total rate.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  const deliveryDays = normalizedRates
    .map((rate) => rate.estimatedDeliveryDays)
    .filter(Number.isFinite);
  const performanceRates = normalizedRates
    .map((rate) => rate.historicalPerformance)
    .filter(Number.isFinite);
  return {
    estimatedCost: fromShippingPaise(totalPaise),
    currency: normalizedRates[0].currency,
    estimatedDeliveryDays: deliveryDays.length
      ? Math.max(...deliveryDays)
      : null,
    historicalPerformance: performanceRates.length
      ? performanceRates.reduce((total, value) => total + value, 0) /
        performanceRates.length
      : null,
  };
};

const estimateProviderGroupRate = async ({
  provider,
  group,
  destination,
  volumetricDivisorCm3PerKg,
}) => {
  const serviceability = await provider.serviceability(
    providerRequest(group, destination, "", provider.id, {
      volumetricDivisorCm3PerKg,
    })
  );
  if (!serviceability.serviceable) {
    return {
      serviceable: false,
      reason: serviceability.reason || "Route is not serviceable.",
    };
  }
  if (!Array.isArray(group.packages) || group.packages.length === 0) {
    throw new ShippingError(
      "A shipment group must contain at least one package to estimate rates.",
      409,
      "SHIPMENT_PACKAGES_MISSING"
    );
  }
  const rates = await Promise.all(
    group.packages.map((packageItem) =>
      provider.rateEstimate(
        providerRequest(
          { ...group, packages: [packageItem] },
          destination,
          "",
          provider.id,
          { volumetricDivisorCm3PerKg }
        )
      )
    )
  );
  return {
    serviceable: true,
    ...normalizeProviderRateEstimates(rates),
  };
};

const capabilitiesFor = (provider) => {
  const capabilities = provider.getCapabilities() || {};
  return {
    shipmentCreation: capabilities.shipmentCreation === true,
    shipmentReconciliation:
      capabilities.shipmentReconciliation === true,
    cancellationReconciliation:
      capabilities.cancellationReconciliation === true,
    cancellation: capabilities.cancellation === true,
    labelRetrieval: capabilities.labelRetrieval === true,
    tracking: capabilities.tracking === true,
  };
};

const selectProviderForGroup = async ({
  providers,
  group,
  destination,
  scoringWeights,
  override,
  volumetricDivisorCm3PerKg,
}) => {
  const supported = providers
    .map((provider) => assertProviderContract(provider))
    .filter((provider) => {
      const capabilities = capabilitiesFor(provider);
      return (
        capabilities.shipmentCreation &&
        provider.getCapabilities().serviceability === true &&
        provider.getCapabilities().rateEstimation === true
      );
    });

  if (override) {
    const provider = supported.find((candidate) => candidate.id === override.providerId);
    if (!provider) {
      const candidate = providers.find(
        (item) => item.id === override.providerId
      );
      if (candidate?.id === "delhivery") {
        throw new ShippingError(
          "Delhivery shipment booking is unavailable until its account API contract is verified and configured.",
          503,
          "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
        );
      }
      throw createShipmentError(
        "The requested courier does not support verified shipment booking.",
        422,
        "SHIPMENT_PROVIDER_UNAVAILABLE"
      );
    }
    return selectProvider(
      provider,
      group,
      destination,
      scoringWeights,
      override,
      volumetricDivisorCm3PerKg
    );
  }

  if (supported.length === 0) {
    if (providers.some((provider) => provider.id === "delhivery")) {
      throw new ShippingError(
        "Delhivery shipment booking is unavailable until its account API contract is verified and configured.",
        503,
        "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
      );
    }
    throw createShipmentError(
      "No configured courier supports shipment booking.",
      503,
      "SHIPMENT_PROVIDER_UNAVAILABLE"
    );
  }

  const rates = await Promise.all(
    supported.map(async (provider) => ({
      providerId: provider.id,
      ...(await estimateProviderGroupRate({
        provider,
        group,
        destination,
        volumetricDivisorCm3PerKg,
      })),
    }))
  );
  const selection = selectCourier(rates, scoringWeights);
  const provider = supported.find(
    (candidate) => candidate.id === selection.providerId
  );
  const selectedRate = rates.find(
    (rate) => rate.providerId === selection.providerId
  );
  return {
    provider,
    rate: selectedRate,
    selection: {
      mode: "automatic",
      reason: selection.reason,
      comparisons: selection.comparisons,
      override: null,
    },
  };
};

const selectProvider = async (
  provider,
  group,
  destination,
  _scoringWeights,
  override,
  volumetricDivisorCm3PerKg
) => {
  const rate = await estimateProviderGroupRate({
    provider,
    group,
    destination,
    volumetricDivisorCm3PerKg,
  });
  if (!rate.serviceable) {
    throw createShipmentError(
      "The override courier is not serviceable for this warehouse and destination.",
      409,
      "SHIPMENT_OVERRIDE_NOT_SERVICEABLE"
    );
  }
  return {
    provider,
    rate: {
      providerId: provider.id,
      serviceable: true,
      estimatedCost: rate.estimatedCost,
      currency: rate.currency,
      estimatedDeliveryDays: rate.estimatedDeliveryDays,
      historicalPerformance: rate.historicalPerformance,
      selected: true,
      reason: "Selected by an authorized admin override.",
    },
    selection: {
      mode: "admin_override",
      reason: override.reason,
      comparisons: [
        {
          providerId: provider.id,
          serviceable: true,
          estimatedCost: rate.estimatedCost,
          currency: rate.currency,
          estimatedDeliveryDays: rate.estimatedDeliveryDays,
          historicalPerformance: rate.historicalPerformance,
          selected: true,
          reason: "Selected by an authorized admin override.",
        },
      ],
      override: {
        adminUserId: override.adminUserId,
        reason: override.reason,
        createdAt: override.createdAt,
      },
    },
  };
};

const normalizeOverride = (override, adminUserId, now) => {
  if (override == null) {
    return null;
  }
  const providerId =
    typeof override.providerId === "string" ? override.providerId.trim() : "";
  const reason =
    typeof override.reason === "string" ? override.reason.trim() : "";
  if (
    !mongoose.Types.ObjectId.isValid(String(adminUserId)) ||
    !/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(providerId) ||
    reason.length < 10 ||
    reason.length > 500
  ) {
    throw createShipmentError(
      "Courier override requires a valid provider ID and a reason of 10 to 500 characters.",
      400,
      "SHIPMENT_OVERRIDE_INVALID"
    );
  }
  return {
    providerId,
    reason,
    adminUserId,
    createdAt: now,
  };
};

const ensureProviderResponse = (response) => {
  if (
    !response ||
    typeof response.shipmentReference !== "string" ||
    !response.shipmentReference.trim() ||
    (response.awb != null && typeof response.awb !== "string") ||
    (response.actualCourierCost != null &&
      (!Number.isFinite(response.actualCourierCost.amount) ||
        response.actualCourierCost.amount < 0 ||
        typeof response.actualCourierCost.currency !== "string"))
  ) {
    throw new ShippingError(
      "The courier response could not be confirmed.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
};

const SAFE_PROVIDER_FAILURES = {
  SHIPPING_PROVIDER_TIMEOUT: "Courier request timed out.",
  SHIPPING_PROVIDER_REJECTED: "Courier rejected the shipping request.",
  SHIPPING_PROVIDER_RATE_LIMITED: "Courier rate limit was reached.",
  SHIPPING_PROVIDER_UNAVAILABLE: "Courier is temporarily unavailable.",
  SHIPPING_PROVIDER_RESPONSE_INVALID:
    "Courier response could not be safely confirmed.",
  SHIPPING_PROVIDER_RESPONSE_UNSUPPORTED:
    "Delhivery tracking response mapping is not verified; no tracking events were accepted.",
  SHIPPING_TRACKING_WAYBILL_INVALID:
    "A valid waybill is required to request tracking.",
  DELHIVERY_API_CONTRACT_NOT_CONFIGURED:
    "Delhivery booking is disabled until the account API contract is verified.",
  SHIPPING_OPERATION_UNSUPPORTED:
    "The selected courier does not support this operation.",
};

const safeProviderFailure = (error) => {
  const code =
    error instanceof ShippingError &&
    Object.prototype.hasOwnProperty.call(
      SAFE_PROVIDER_FAILURES,
      error.code
    )
      ? error.code
      : "SHIPPING_PROVIDER_OUTCOME_UNKNOWN";
  return {
    code,
    message:
      SAFE_PROVIDER_FAILURES[code] ||
      "The courier outcome could not be confirmed. Reconcile before retrying.",
    providerDiagnostic: error?.providerDiagnostic || null,
  };
};

const isDuplicateKeyError = (error) =>
  error?.code === 11000 || error?.code === "11000";

const createShipmentService = ({
  providers = [createDelhiveryAdapter()],
  repository = createDefaultRepository(),
  transactionRunner = runMongoTransaction,
  configLoader = getShippingConfig,
  now = () => new Date(),
  trackingEventProcessor = createTrackingEventService(),
} = {}) => {
  const getContext = async (orderId, session, preloadedContext = null) => {
    if (!mongoose.Types.ObjectId.isValid(String(orderId))) {
      throw createShipmentError(
        "Order ID is invalid.",
        400,
        "SHIPMENT_ORDER_ID_INVALID"
      );
    }
    const order = await repository.getOrder(orderId, session);
    if (!order) {
      throw createShipmentError("Order was not found.", 404, "ORDER_NOT_FOUND");
    }
    let quote;
    let reservation;
    let shipments;
    if (session) {
      quote =
        preloadedContext?.quote ??
        (order.shippingQuote
          ? await repository.getQuote(order.shippingQuote, session)
          : null);
      reservation = order.inventoryReservation
        ? await repository.getReservation(order._id, session)
        : null;
      shipments = await repository.listShipments(order._id, session);
    } else {
      [quote, reservation, shipments] = await Promise.all([
        order.shippingQuote
          ? repository.getQuote(order.shippingQuote)
          : null,
        order.inventoryReservation
          ? repository.getReservation(order._id)
          : null,
        repository.listShipments(order._id),
      ]);
    }
    assertShipmentEligibility({ order, quote, reservation });
    return { order, quote, reservation, shipments };
  };

  const getProviderCapabilities = () =>
    providers.map((provider) => {
      const capabilities = provider.getCapabilities() || {};
      return {
        providerId: provider.id,
        configurationStatus: capabilities.configurationStatus || "incomplete",
        manualTestingEnabled: capabilities.manualTestingEnabled === true,
        operationStatuses: capabilities.operationStatuses || {},
        serviceability: capabilities.serviceability === true,
        rateEstimation: capabilities.rateEstimation === true,
        expectedTat: capabilities.expectedTat === true,
        shipmentBooking: capabilities.shipmentCreation === true,
        bookingReconciliation:
          capabilities.shipmentReconciliation === true,
        cancellationReconciliation:
          capabilities.cancellationReconciliation === true,
        labelGeneration: capabilities.labelRetrieval === true,
        shipmentCancellation: capabilities.cancellation === true,
        trackingRefresh: capabilities.tracking === true,
        pickupScheduling: capabilities.pickupScheduling === true,
      };
    });

  const persistShipmentAndOrder = async (
    orderId,
    shipmentId,
    mutateShipment,
    { progress = true, mutateContext = null } = {}
  ) =>
    transactionRunner(async (session) => {
      const context = await getContext(orderId, session);
      const shipment = await repository.getShipment(shipmentId, session);
      if (!shipment || !sameReference(shipment.order, context.order._id)) {
        throw createShipmentError(
          "Shipment was not found for this order.",
          404,
          "SHIPMENT_NOT_FOUND"
        );
      }
      assertShipmentMatchesQuote(shipment, context.quote);
      await mutateShipment(shipment, context, session);
      if (mutateContext) {
        await mutateContext(context, shipment, session);
      }
      await repository.saveShipment(shipment, session);
      if (progress) {
        const allShipments = await repository.listShipments(
          context.order._id,
          session
        );
        const expectedCount = groupQuotePackages(context.quote).length;
        const state = summarizeShipmentProgress(allShipments, expectedCount);
        context.order.orderStatus = state.orderStatus;
        context.order.fulfilmentStatus = state.fulfilmentStatus;
        await repository.saveOrder(context.order, session);
      }
      return shipment;
    });

  const executeBookingAttempt = async ({
    orderId,
    shipmentId,
    provider,
    request,
  }) => {
    try {
      const response = await provider.createShipment(request);
      if (
        ["rejected", "partial", "unknown", "unrecognized"].includes(
          response?.outcome
        )
      ) {
        const rejected = response.outcome === "rejected";
        const partial = response.outcome === "partial";
        return persistShipmentAndOrder(
          orderId,
          shipmentId,
          (shipment) => {
            shipment.bookingState = "booking_unknown";
            if (response.awb) shipment.awb = response.awb;
            const attempt = shipment.attempts.at(-1);
            attempt.status = "unknown";
            attempt.finishedAt = now();
            attempt.result = rejected
              ? "booking_rejected"
              : partial
                ? "booking_partial"
                : "unknown";
            attempt.errorCode = rejected
              ? response.failureCode || "DELHIVERY_SHIPMENT_REJECTED"
              : partial
                ? "SHIPPING_PROVIDER_PARTIAL_SUCCESS"
                : "SHIPPING_PROVIDER_RESPONSE_UNRECOGNIZED";
            attempt.safeMessage = rejected
              ? "Delhivery explicitly rejected the shipment request. Verify the carrier upload report before retrying."
              : partial
                ? "Delhivery returned mixed shipment evidence. Reconcile the outcome before taking another action."
                : "Delhivery responded, but the shipment result could not be safely interpreted. Reconcile before taking another action.";
            attempt.providerDiagnostic =
              response.providerDiagnostic || null;
            attempt.retryable = false;
          },
          {
            mutateContext: async (context, shipment, session) => {
              if (
                response.failureCode === "CLIENT_WAREHOUSE_NOT_FOUND"
              ) {
                const warehouse = await repository.getWarehouse(
                  shipment.warehouse.warehouseId,
                  session
                );
                if (!warehouse || !repository.saveWarehouse) {
                  throw createShipmentError(
                    "The rejected pickup location could not be marked for administrator review.",
                    503,
                    "SHIPMENT_PICKUP_LOCATION_REVIEW_FAILED"
                  );
                }
                warehouse.delhiveryPickupLocationReviewRequiredAt = now();
                warehouse.delhiveryPickupLocationReviewReason =
                  "CLIENT_WAREHOUSE_NOT_FOUND";
                await repository.saveWarehouse(warehouse, session);
              }
            },
          }
        );
      }
      ensureProviderResponse(response);
      return await persistShipmentAndOrder(
        orderId,
        shipmentId,
        (shipment) => {
          shipment.bookingState = "booked";
          shipment.providerShipmentReference =
            response.shipmentReference.trim();
          shipment.awb = response.awb?.trim() || null;
          if (response.actualCourierCost) {
            shipment.actualCourierCost = response.actualCourierCost;
          }
          const attempt = shipment.attempts.at(-1);
          attempt.status = "succeeded";
          attempt.finishedAt = now();
          attempt.providerShipmentReference =
            shipment.providerShipmentReference;
          attempt.awb = shipment.awb;
          attempt.errorCode = null;
          attempt.safeMessage = null;
          attempt.retryable = false;
          attempt.providerDiagnostic =
            response.providerDiagnostic || null;
        }
      );
    } catch (error) {
      const failure = safeProviderFailure(error);
      return persistShipmentAndOrder(
        orderId,
        shipmentId,
        (shipment) => {
          shipment.bookingState = "booking_unknown";
          const attempt = shipment.attempts.at(-1);
          attempt.status = "unknown";
          attempt.finishedAt = now();
          attempt.errorCode = failure.code;
          attempt.safeMessage = failure.message;
          attempt.providerDiagnostic = failure.providerDiagnostic;
          attempt.retryable = false;
        }
      );
    }
  };

  const buildPlans = async (
    context,
    override,
    groups = groupQuotePackages(context.quote)
  ) => {
    if (groups.length === 0) {
      throw createShipmentError(
        "This order has no warehouse shipment groups.",
        409,
        "SHIPMENT_PACKAGES_MISSING"
      );
    }
    const config = configLoader();
    return Promise.all(
      groups.map(async (group) => {
          const dispatchWarehouse = repository.getWarehouse
            ? await repository.getWarehouse(group.warehouseId)
            : null;
          if (!dispatchWarehouse) {
            throw createShipmentError(
              "The allocated dispatch warehouse no longer exists.",
              409,
              "SHIPMENT_WAREHOUSE_MISSING"
            );
          }
          assertDispatchWarehouseReady(
            dispatchWarehouse,
            group.warehouse
          );
        const chosen = await selectProviderForGroup({
          providers,
          group,
          destination: context.quote.destination,
          scoringWeights: config.scoringWeights,
          override,
          volumetricDivisorCm3PerKg:
            config.volumetricDivisorCm3PerKg,
        });
        const shipmentKey = makeShipmentKey(
          context.order._id,
          context.quote._id,
          group
        );
        const request = providerRequest(
          group,
          context.quote.destination,
          shipmentKey,
          chosen.provider.id,
          {
            order: context.order,
            dispatchWarehouse,
            volumetricDivisorCm3PerKg:
              config.volumetricDivisorCm3PerKg,
          }
        );
        chosen.provider.validateShipmentInput?.(request);
        return {
          group,
          dispatchWarehouse,
          provider: chosen.provider,
          rate: chosen.rate,
          selection: chosen.selection,
          volumetricDivisorCm3PerKg:
            config.volumetricDivisorCm3PerKg,
          shipmentKey,
          idempotencyKey: shipmentKey,
          providerOrderReference: makeProviderShipmentReference(
            chosen.provider.id,
            shipmentKey
          ),
        };
      })
    );
  };

  const stageShipmentAttempts = async ({
    orderId,
    plans,
    override,
    inputFingerprint,
    context: preloadedContext,
  }) =>
    transactionRunner(async (session) => {
      const context = await getContext(
        orderId,
        session,
        preloadedContext
      );
      if (
        shipmentInputFingerprint(context) !== inputFingerprint
      ) {
        throw createShipmentError(
          "The order, reservation, or shipping quote changed while shipment booking was prepared.",
          409,
          "SHIPMENT_INPUT_CHANGED"
        );
      }
      const staged = [];
      const createdAt = now();
      for (const plan of plans) {
        const existing = await repository.findShipmentByKey(
          context.order._id,
          plan.shipmentKey,
          session
        );
        if (existing) {
          staged.push({ shipment: existing, shouldBook: false });
          continue;
        }
        if (!["confirmed", "processing"].includes(context.order.orderStatus)) {
          throw createShipmentError(
            "All shipment groups have already progressed beyond booking.",
            409,
            "SHIPMENT_ALREADY_IN_PROGRESS"
          );
        }
        const capabilities = capabilitiesFor(plan.provider);
        const dispatchWarehouse = repository.getWarehouse
          ? await repository.getWarehouse(
              plan.group.warehouseId,
              session
            )
          : plan.dispatchWarehouse ?? null;
        if (!dispatchWarehouse) {
          throw createShipmentError(
            "The allocated dispatch warehouse no longer exists.",
            409,
            "SHIPMENT_WAREHOUSE_MISSING"
          );
        }
        assertDispatchWarehouseReady(
          dispatchWarehouse,
          plan.group.warehouse
        );
        const warehouseRecord =
          dispatchWarehouse.toObject?.() || dispatchWarehouse;
        const shipmentWarehouse = {
          warehouseId: plan.group.warehouseId,
          ...plan.group.warehouse,
          warehouseName:
            plan.group.warehouse.warehouseName || warehouseRecord.name,
          warehouseCode:
            plan.group.warehouse.warehouseCode || warehouseRecord.code,
          contactPerson: warehouseRecord.contactPerson || "",
          phone: warehouseRecord.phone || "",
          email: warehouseRecord.email || "",
          addressLine1: warehouseRecord.addressLine1 || "",
          addressLine2: warehouseRecord.addressLine2 || "",
          pickupLocationName:
            warehouseRecord.delhiveryPickupLocationName || "",
        };
        const request = providerRequest(
          plan.group,
          context.quote.destination,
          plan.idempotencyKey,
          plan.provider.id,
          {
            order: context.order,
            dispatchWarehouse,
            volumetricDivisorCm3PerKg:
              plan.volumetricDivisorCm3PerKg,
          }
        );
        plan.provider.validateShipmentInput?.(request);
        const shipment = await repository.createShipment(
          {
            order: context.order._id,
            quote: context.quote._id,
            customer: context.order.user,
            shipmentKey: plan.shipmentKey,
            providerId: plan.provider.id,
            providerCapabilities: capabilities,
            warehouse: shipmentWarehouse,
            destination: context.quote.destination,
            packages: plan.group.packages,
            paymentMode: "prepaid",
            quotedCourierCost: {
              amount: plan.rate.estimatedCost,
              currency: plan.rate.currency,
            },
            providerShipmentReference: null,
            awb: null,
            idempotencyKey: plan.idempotencyKey,
            providerOrderReference: plan.providerOrderReference,
            bookingState: "booking_unknown",
            attempts: [
              {
                operation: "book",
                status: "started",
                requestedAt: createdAt,
                idempotencyKey: plan.idempotencyKey,
              },
            ],
            selection: {
              ...plan.selection,
              override: override || null,
            },
          },
          session
        );
        staged.push({
          shipment,
          shouldBook: true,
          provider: plan.provider,
          request,
        });
      }
      if (staged.some((entry) => entry.shouldBook)) {
        context.order.orderStatus = "processing";
        context.order.fulfilmentStatus = "booking_unknown";
        await repository.saveOrder(context.order, session);
      }
      return staged;
    });

  const findOrderAndShipment = async (orderId, shipmentId) => {
    if (
      !mongoose.Types.ObjectId.isValid(String(orderId)) ||
      !mongoose.Types.ObjectId.isValid(String(shipmentId))
    ) {
      throw createShipmentError(
        "Shipment or order ID is invalid.",
        400,
        "SHIPMENT_ID_INVALID"
      );
    }
    const order = await repository.getOrder(orderId);
    if (!order) {
      throw createShipmentError("Order was not found.", 404, "ORDER_NOT_FOUND");
    }
    const [quote, reservation] = await Promise.all([
      order.shippingQuote
        ? repository.getQuote(order.shippingQuote)
        : null,
      repository.getReservation(orderId),
    ]);
    const context = { order, quote, reservation, shipments: [] };
    assertShipmentEligibility({ order, quote, reservation });
    const shipment = await repository.getShipment(shipmentId);
    if (!shipment || !sameReference(shipment.order, context.order._id)) {
      throw createShipmentError(
        "Shipment was not found for this order.",
        404,
        "SHIPMENT_NOT_FOUND"
      );
    }
    assertShipmentMatchesQuote(shipment, context.quote);
    const provider = providers.find(
      (candidate) => candidate.id === shipment.providerId
    );
    if (!provider) {
      throw createShipmentError(
        "The shipment courier is no longer configured.",
        503,
        "SHIPMENT_PROVIDER_UNAVAILABLE"
      );
    }
    assertProviderContract(provider);
    return { ...context, shipment, provider };
  };

  const startAttempt = async (
    orderId,
    shipmentId,
    operation,
    {
      nextState,
      retryable = false,
      expectedState = null,
      expectedLastAttemptStatus = null,
      expectedLastAttemptResult = null,
      reconciliationTarget = null,
      rejectDelivered = false,
    } = {}
  ) =>
    transactionRunner(async (session) => {
      const context = await getContext(orderId, session);
      const shipment = await repository.getShipment(shipmentId, session);
      if (!shipment || !sameReference(shipment.order, context.order._id)) {
        throw createShipmentError(
          "Shipment was not found for this order.",
          404,
          "SHIPMENT_NOT_FOUND"
        );
      }
      assertShipmentMatchesQuote(shipment, context.quote);
      if (rejectDelivered && shipment.tracking?.status === "delivered") {
        throw createShipmentError(
          "A delivered shipment cannot be cancelled.",
          409,
          "SHIPMENT_ALREADY_DELIVERED"
        );
      }
      if (
        (expectedState && shipment.bookingState !== expectedState) ||
        (expectedLastAttemptStatus &&
          shipment.attempts.at(-1)?.status !== expectedLastAttemptStatus) ||
        (expectedLastAttemptResult &&
          shipment.attempts.at(-1)?.result !== expectedLastAttemptResult)
      ) {
        throw createShipmentError(
          "The shipment state changed before this operation could start.",
          409,
          "SHIPMENT_STATE_CHANGED"
        );
      }
      const lastAttempt = shipment.attempts.at(-1);
      const activeTrackingAttempt = findStartedAttempt(
        shipment,
        "tracking"
      );
      if (
        operation === "cancel" &&
        activeTrackingAttempt &&
        now().getTime() -
          new Date(activeTrackingAttempt.requestedAt).getTime() <
          2 * 60 * 1000
      ) {
        throw createShipmentError(
          "A tracking refresh is in progress; retry cancellation after it completes.",
          409,
          "SHIPMENT_OPERATION_IN_PROGRESS"
        );
      }
      if (
        ["book", "reconcile"].includes(operation) &&
        ["book", "reconcile", "cancel"].includes(
          lastAttempt?.operation
        ) &&
        lastAttempt.status === "started" &&
        now().getTime() - new Date(lastAttempt.requestedAt).getTime() <
          2 * 60 * 1000
      ) {
        throw createShipmentError(
          "A reconciliation attempt is already in progress.",
          409,
          "SHIPMENT_OPERATION_IN_PROGRESS"
        );
      }
      const requestedAt = now();
      shipment.attempts.push({
        operation,
        reconciliationTarget,
        status: "started",
        requestedAt,
        idempotencyKey: shipment.idempotencyKey,
        retryable,
      });
      if (nextState) {
        shipment.bookingState = nextState;
      }
      await repository.saveShipment(shipment, session);
      if (["book", "reconcile"].includes(operation)) {
        context.order.orderStatus = "processing";
        context.order.fulfilmentStatus = "booking_unknown";
        await repository.saveOrder(context.order, session);
      }
      return shipment;
    });

  const finishAuxiliaryAttempt = async (
    orderId,
    shipmentId,
    operation,
    mutateShipment
  ) =>
    transactionRunner(async (session) => {
      const context = await getContext(orderId, session);
      const shipment = await repository.getShipment(shipmentId, session);
      if (!shipment || !sameReference(shipment.order, context.order._id)) {
        throw createShipmentError(
          "Shipment was not found for this order.",
          404,
          "SHIPMENT_NOT_FOUND"
        );
      }
      assertShipmentMatchesQuote(shipment, context.quote);
      const attempt = findStartedAttempt(shipment, operation);
      if (!attempt) {
        throw createShipmentError(
          "The shipment operation attempt is no longer active.",
          409,
          "SHIPMENT_ATTEMPT_NOT_ACTIVE"
        );
      }
      await mutateShipment(shipment, context, attempt);
      attempt.finishedAt = now();
      await repository.saveShipment(shipment, session);
      return shipment;
    });

  return {
    getProviderCapabilities,
    async listTrackingHistory(orderId, shipmentId) {
      if (
        !mongoose.Types.ObjectId.isValid(String(orderId)) ||
        !mongoose.Types.ObjectId.isValid(String(shipmentId))
      ) {
        throw createShipmentError(
          "Shipment or order ID is invalid.",
          400,
          "SHIPMENT_ID_INVALID"
        );
      }
      const [order, shipment] = await Promise.all([
        repository.getOrder(orderId),
        repository.getShipment(shipmentId),
      ]);
      if (!order || !shipment || !sameReference(shipment.order, order._id)) {
        throw createShipmentError(
          "Shipment was not found for this order.",
          404,
          "SHIPMENT_NOT_FOUND"
        );
      }
      const [events, receipts] = await Promise.all([
        trackingEventProcessor.listEventsForShipment(shipment._id),
        trackingEventProcessor.listReceiptsForShipment(shipment._id),
      ]);
      return {
        events: events.map((event) => ({
          _id: idString(event._id),
          providerId: event.providerId,
          providerEventId: event.providerEventId || null,
          eventCode: event.eventCode,
          status: event.status,
          occurredAt: event.occurredAt || null,
          timestampIssue: event.timestampIssue || null,
          description: event.description,
          location: event.location || null,
          source: event.source,
          receivedAt: event.receivedAt,
          processingStatus: event.processingStatus,
          processingAttempts: event.processingAttempts,
          processedAt: event.processedAt || null,
          failureCode: event.failureCode || null,
          safeFailureMessage: event.safeFailureMessage || null,
          ignoredReason: event.ignoredReason || null,
        })),
        receipts: receipts.map((receipt) => ({
          _id: idString(receipt._id),
          source: receipt.source,
          actor: idString(receipt.actor),
          providerEventId: receipt.providerEventId || null,
          receivedAt: receipt.receivedAt,
          outcome: receipt.outcome,
          failureCode: receipt.failureCode || null,
          safeMessage: receipt.safeMessage || null,
          processedAt: receipt.processedAt || null,
        })),
      };
    },

    async retryTrackingEvent(orderId, shipmentId, eventId, adminUserId) {
      if (
        !mongoose.Types.ObjectId.isValid(String(orderId)) ||
        !mongoose.Types.ObjectId.isValid(String(shipmentId)) ||
        !mongoose.Types.ObjectId.isValid(String(eventId))
      ) {
        throw createShipmentError(
          "Shipment, order, or tracking event ID is invalid.",
          400,
          "SHIPMENT_ID_INVALID"
        );
      }
      const [order, shipment, event] = await Promise.all([
        repository.getOrder(orderId),
        repository.getShipment(shipmentId),
        trackingEventProcessor.getEventById(eventId),
      ]);
      if (
        !order ||
        !shipment ||
        !sameReference(shipment.order, order._id) ||
        !event ||
        !sameReference(event.shipment, shipment._id)
      ) {
        throw createShipmentError(
          "Tracking event was not found for this shipment.",
          404,
          "TRACKING_EVENT_NOT_FOUND"
        );
      }
      return trackingEventProcessor.retryFailedEvent(eventId, adminUserId);
    },

    async generateShipments(orderId, adminUserId, rawOverride = null) {
      const context = await getContext(orderId);
      if (hasUnresolvedBooking(context.shipments)) {
        throw createShipmentError(
          "An earlier shipment booking outcome must be reconciled before creating another shipment.",
          409,
          "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED"
        );
      }
      if ((context.quote.packagePlan?.packages || []).length === 0) {
        return context.shipments;
      }
      const override = normalizeOverride(
        rawOverride,
        adminUserId,
        now()
      );
      const groups = groupQuotePackages(context.quote);
      const existingByGroup = await Promise.all(
        groups.map((group) =>
          repository.findShipmentByKey(
            context.order._id,
            makeShipmentKey(context.order._id, context.quote._id, group)
          )
        )
      );
      const missingGroups = groups.filter(
        (_group, index) => !existingByGroup[index]
      );
      if (missingGroups.length === 0) {
        return context.shipments;
      }
      const inputFingerprint = shipmentInputFingerprint(context);
      const plans = await buildPlans(context, override, missingGroups);
      let staged;
      try {
        staged = await stageShipmentAttempts({
          orderId,
          plans,
          override,
          inputFingerprint,
          context,
        });
      } catch (error) {
        if (!isDuplicateKeyError(error)) {
          throw error;
        }
        const shipments = await repository.listShipments(orderId);
        if (
          plans.some(
            (plan) =>
              !shipments.some(
                (shipment) =>
                  shipment.shipmentKey === plan.shipmentKey
              )
          )
        ) {
          throw error;
        }
        return shipments;
      }

      for (const entry of staged) {
        if (entry.shouldBook) {
          await executeBookingAttempt({
            orderId,
            shipmentId: entry.shipment._id,
            provider: entry.provider,
            request: entry.request,
          });
        }
      }
      return repository.listShipments(orderId);
    },

    async listShipments(orderId) {
      if (!mongoose.Types.ObjectId.isValid(String(orderId))) {
        throw createShipmentError(
          "Order ID is invalid.",
          400,
          "SHIPMENT_ORDER_ID_INVALID"
        );
      }
      const order = await repository.getOrder(orderId);
      if (!order) {
        throw createShipmentError("Order was not found.", 404, "ORDER_NOT_FOUND");
      }
      return repository.listShipments(order._id);
    },

    async getShipmentReadinessPreview(orderId) {
      const provider = providers.find((candidate) => candidate.id === "delhivery");
      return getShipmentReadinessPreview(
        orderId,
        repository,
        provider?.getCapabilities?.() || {},
        provider,
        configLoader
      );
    },

    async confirmProviderRejection(
      orderId,
      shipmentId,
      rawEvidence,
      adminUserId
    ) {
      if (
        !mongoose.Types.ObjectId.isValid(String(orderId)) ||
        !mongoose.Types.ObjectId.isValid(String(shipmentId)) ||
        !mongoose.Types.ObjectId.isValid(String(adminUserId))
      ) {
        throw createShipmentError(
          "Shipment, order, or administrator ID is invalid.",
          400,
          "SHIPMENT_ID_INVALID"
        );
      }
      const evidence = rawEvidence;
      const allowedKeys = new Set([
        "uploadId",
        "providerOrderReference",
        "bookingAttemptRequestedAt",
        "successCount",
        "failedCount",
        "providerFailureCode",
        "failedUploadReportVerified",
        "noShipmentCreatedConfirmed",
      ]);
      if (
        !evidence ||
        typeof evidence !== "object" ||
        Array.isArray(evidence) ||
        Object.keys(evidence).some((key) => !allowedKeys.has(key)) ||
        typeof evidence.uploadId !== "string" ||
        !/^UPL[A-Za-z0-9_-]{6,77}$/i.test(evidence.uploadId) ||
        typeof evidence.providerOrderReference !== "string" ||
        !/^[A-Za-z0-9_-]{1,50}$/.test(
          evidence.providerOrderReference
        ) ||
        typeof evidence.bookingAttemptRequestedAt !== "string" ||
        !Number.isFinite(
          new Date(evidence.bookingAttemptRequestedAt).getTime()
        ) ||
        evidence.successCount !== 0 ||
        !Number.isInteger(evidence.failedCount) ||
        evidence.failedCount < 1 ||
        evidence.providerFailureCode !== "CLIENT_WAREHOUSE_NOT_FOUND" ||
        evidence.failedUploadReportVerified !== true ||
        evidence.noShipmentCreatedConfirmed !== true
      ) {
        throw createShipmentError(
          "Verified failed-upload evidence is incomplete or invalid.",
          400,
          "SHIPMENT_REJECTION_EVIDENCE_INVALID"
        );
      }
      return transactionRunner(async (session) => {
        const context = await getContext(orderId, session);
        const shipment = await repository.getShipment(shipmentId, session);
        if (
          !shipment ||
          !sameReference(shipment.order, context.order._id)
        ) {
          throw createShipmentError(
            "Shipment was not found for this order.",
            404,
            "SHIPMENT_NOT_FOUND"
          );
        }
        assertShipmentMatchesQuote(shipment, context.quote);
        if (
          shipment.providerId !== "delhivery" ||
          shipment.bookingState !== "booking_unknown" ||
          shipment.awb ||
          shipment.providerShipmentReference ||
          shipment.providerOrderReference !==
            evidence.providerOrderReference ||
          shipment.attempts.some(
            (attempt) =>
              attempt.operation === "book" &&
              (attempt.status === "succeeded" ||
                attempt.awb ||
                attempt.providerShipmentReference)
          )
        ) {
          throw createShipmentError(
            "The saved shipment does not match an unresolved Delhivery rejection.",
            409,
            "SHIPMENT_REJECTION_EVIDENCE_MISMATCH"
          );
        }
        const activeAttempt = shipment.attempts.find(
          (attempt) => attempt.status === "started"
        );
        const bookingAttempt = [...shipment.attempts]
          .reverse()
          .find((attempt) => attempt.operation === "book");
        const requestedAt = new Date(
          evidence.bookingAttemptRequestedAt
        );
        if (
          activeAttempt ||
          !bookingAttempt ||
          bookingAttempt.status !== "unknown" ||
          new Date(bookingAttempt.requestedAt).getTime() !==
            requestedAt.getTime()
        ) {
          throw createShipmentError(
            "The evidence does not identify the unresolved booking attempt.",
            409,
            "SHIPMENT_REJECTION_EVIDENCE_MISMATCH"
          );
        }
        const warehouse = await repository.getWarehouse(
          shipment.warehouse.warehouseId,
          session
        );
        if (
          !warehouse ||
          !repository.saveWarehouse ||
          !warehouseMatchesSnapshot(warehouse, shipment.warehouse) ||
          warehouse.delhiveryPickupLocationName !==
            shipment.warehouse.pickupLocationName
        ) {
          throw createShipmentError(
            "The rejected shipment's saved pickup mapping no longer matches the warehouse record.",
            409,
            "SHIPMENT_REJECTION_EVIDENCE_MISMATCH"
          );
        }
        const verifiedAt = now();
        warehouse.delhiveryPickupLocationReviewRequiredAt = verifiedAt;
        warehouse.delhiveryPickupLocationReviewReason =
          "CLIENT_WAREHOUSE_NOT_FOUND";
        shipment.bookingState = "booking_failed";
        shipment.attempts.push({
          operation: "reconcile",
          reconciliationTarget: "booking",
          result: "booking_rejection_confirmed",
          status: "succeeded",
          requestedAt: verifiedAt,
          finishedAt: verifiedAt,
          idempotencyKey: shipment.idempotencyKey,
          providerShipmentReference: null,
          awb: null,
          errorCode: null,
          safeMessage:
            "An administrator verified the failed Delhivery upload report and confirmed no shipment was created.",
          retryable: true,
          rejectionEvidence: {
            type: "delhivery_failed_upload_report",
            uploadId: evidence.uploadId,
            providerOrderReference: evidence.providerOrderReference,
            bookingAttemptRequestedAt: requestedAt,
            successCount: evidence.successCount,
            failedCount: evidence.failedCount,
            providerFailureCode: evidence.providerFailureCode,
            failedUploadReportVerified:
              evidence.failedUploadReportVerified,
            noShipmentCreatedConfirmed:
              evidence.noShipmentCreatedConfirmed,
            verifiedBy: adminUserId,
            verifiedAt,
          },
        });
        await repository.saveWarehouse(warehouse, session);
        await repository.saveShipment(shipment, session);
        const allShipments = await repository.listShipments(
          context.order._id,
          session
        );
        const state = summarizeShipmentProgress(
          allShipments,
          groupQuotePackages(context.quote).length
        );
        context.order.orderStatus = state.orderStatus;
        context.order.fulfilmentStatus = state.fulfilmentStatus;
        await repository.saveOrder(context.order, session);
        return shipment;
      });
    },

    async reconcileShipment(orderId, shipmentId) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      const reconciliationTarget =
        context.shipment.bookingState === "booking_unknown"
          ? "booking"
          : ["cancellation_unknown", "booked"].includes(
              context.shipment.bookingState
            )
            ? "cancellation"
            : null;
      if (!reconciliationTarget) {
        throw createShipmentError(
          "Only an uncertain shipment or booked shipment can be reconciled.",
          409,
          "SHIPMENT_NOT_AMBIGUOUS"
        );
      }
      if (
        reconciliationTarget === "cancellation" &&
        (hasBeenHandedOver(context.shipment) ||
          EXCEPTION_STATES.has(context.shipment.tracking?.status))
      ) {
        throw createShipmentError(
          "Courier handover or a terminal tracking event is recorded. Reconcile the return status manually.",
          409,
          "SHIPMENT_RTO_REQUIRES_REVIEW"
        );
      }
      const reconciliationCapabilities = capabilitiesFor(context.provider);
      if (
        reconciliationTarget === "booking"
          ? !reconciliationCapabilities.shipmentReconciliation
          : !reconciliationCapabilities.cancellationReconciliation
      ) {
        throw new ShippingError(
          `${context.provider.id} does not support verified shipment reconciliation.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      const shipment = await startAttempt(
        orderId,
        shipmentId,
        "reconcile",
        {
          expectedState: context.shipment.bookingState,
          reconciliationTarget,
        }
      );
      try {
        const result = await context.provider.reconcileShipment({
          reconciliationTarget,
          clientReference: shipment.idempotencyKey,
          idempotencyKey: shipment.idempotencyKey,
          providerShipmentReference: shipment.providerShipmentReference,
          providerOrderReference: shipment.providerOrderReference,
          awb: shipment.awb,
        });
        const validStatuses =
          reconciliationTarget === "booking"
            ? ["found", "not_found", "unknown"]
            : ["cancelled", "active", "unknown"];
        if (!result || !validStatuses.includes(result.status)) {
          throw new ShippingError(
            "The courier reconciliation response could not be confirmed.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        return persistShipmentAndOrder(
          orderId,
          shipmentId,
          (current) => {
            const attempt = findStartedAttempt(current, "reconcile");
            if (!attempt) {
              throw createShipmentError(
                "The reconciliation attempt is no longer active.",
                409,
                "SHIPMENT_ATTEMPT_NOT_ACTIVE"
              );
            }
            attempt.finishedAt = now();
            attempt.reconciliationTarget = reconciliationTarget;
            attempt.providerDiagnostic =
              result.providerDiagnostic || null;
            if (reconciliationTarget === "cancellation") {
              if (
                hasBeenHandedOver(current) ||
                EXCEPTION_STATES.has(current.tracking?.status)
              ) {
                current.bookingState = "cancellation_unknown";
                attempt.status = "unknown";
                attempt.result = "cancellation_conflict";
                attempt.errorCode = "SHIPMENT_RTO_REQUIRES_REVIEW";
                attempt.safeMessage =
                  "Tracking progressed while cancellation was uncertain. Verify the carrier return status manually.";
                return;
              }
              if (result.status === "cancelled") {
                current.bookingState = "cancelled";
                attempt.status = "succeeded";
                attempt.result = "cancellation_confirmed";
                attempt.errorCode = null;
                attempt.safeMessage = null;
              } else if (result.status === "active") {
                current.bookingState = "booked";
                attempt.status = "succeeded";
                attempt.result = "shipment_active";
                attempt.errorCode = null;
                attempt.safeMessage =
                  "The courier confirmed the shipment remains active.";
              } else {
                current.bookingState = "cancellation_unknown";
                attempt.status = "unknown";
                attempt.result = "unknown";
                attempt.errorCode = "SHIPMENT_RECONCILIATION_UNKNOWN";
                attempt.safeMessage =
                  "The courier could not confirm cancellation. Do not repeat the cancellation request.";
              }
              return;
            }
            if (result.status === "found") {
              if (
                typeof result.shipmentReference !== "string" ||
                !result.shipmentReference.trim()
              ) {
                attempt.status = "unknown";
                attempt.result = "unknown";
                attempt.errorCode = "SHIPPING_PROVIDER_RESPONSE_INVALID";
                attempt.safeMessage =
                  "The courier found a shipment but returned no usable reference.";
                current.bookingState = "booking_unknown";
                return;
              }
              current.bookingState = "booked";
              current.providerShipmentReference =
                result.shipmentReference.trim();
              current.awb = result.awb?.trim() || null;
              attempt.status = "succeeded";
              attempt.result = "booking_confirmed";
              attempt.providerShipmentReference =
                current.providerShipmentReference;
              attempt.awb = current.awb;
            } else if (result.status === "not_found") {
              current.bookingState = "booking_failed";
              attempt.status = "not_found";
              attempt.result = "booking_not_found";
              attempt.retryable = true;
              attempt.errorCode = "SHIPMENT_BOOKING_NOT_FOUND";
              attempt.safeMessage =
                "The courier confirmed that no shipment was created. A safe retry is available.";
            } else {
              current.bookingState = "booking_unknown";
              attempt.status = "unknown";
              attempt.result = "unknown";
              attempt.errorCode = "SHIPMENT_RECONCILIATION_UNKNOWN";
              attempt.safeMessage =
                "The courier could not confirm the booking. Reconcile again before retrying.";
            }
          }
        );
      } catch (error) {
        const failure = safeProviderFailure(error);
        return persistShipmentAndOrder(
          orderId,
          shipmentId,
          (current) => {
            current.bookingState =
              reconciliationTarget === "cancellation"
                ? "cancellation_unknown"
                : "booking_unknown";
            const attempt = findStartedAttempt(current, "reconcile");
            if (!attempt) {
              throw createShipmentError(
                "The reconciliation attempt is no longer active.",
                409,
                "SHIPMENT_ATTEMPT_NOT_ACTIVE"
              );
            }
            attempt.status = "unknown";
            attempt.result = "unknown";
            attempt.finishedAt = now();
            attempt.reconciliationTarget = reconciliationTarget;
            attempt.errorCode = failure.code;
            attempt.safeMessage = failure.message;
            attempt.providerDiagnostic = failure.providerDiagnostic;
            attempt.retryable = false;
          }
        );
      }
    },

    async retryShipment(orderId, shipmentId) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      const lastAttempt = context.shipment.attempts.at(-1);
      const adminConfirmedRejection =
        lastAttempt?.operation === "reconcile" &&
        lastAttempt.result === "booking_rejection_confirmed" &&
        lastAttempt.status === "succeeded" &&
        lastAttempt.retryable === true &&
        lastAttempt.rejectionEvidence?.noShipmentCreatedConfirmed === true;
      const carrierConfirmedNotFound =
        lastAttempt?.status === "not_found" &&
        lastAttempt.retryable === true;
      if (
        context.shipment.bookingState !== "booking_failed" ||
        (!adminConfirmedRejection && !carrierConfirmedNotFound)
      ) {
        throw createShipmentError(
          "A shipment can only be retried after reconciliation confirms no booking exists.",
          409,
          "SHIPMENT_RETRY_NOT_SAFE"
        );
      }
      if (!capabilitiesFor(context.provider).shipmentCreation) {
        throw new ShippingError(
          `${context.provider.id} does not support verified shipment creation.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      if (
        hasUnresolvedBooking(
          context.shipments.filter(
            (shipment) =>
              !sameReference(shipment._id, context.shipment._id)
          )
        )
      ) {
        throw createShipmentError(
          "Another shipment booking outcome for this order is unresolved.",
          409,
          "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED"
        );
      }
      const group = {
        warehouseId: idString(context.shipment.warehouse.warehouseId),
        warehouse: context.shipment.warehouse,
        packages: context.shipment.packages,
      };
      const dispatchWarehouse = await repository.getWarehouse(
        context.shipment.warehouse.warehouseId
      );
      assertDispatchWarehouseReady(
        dispatchWarehouse,
        context.shipment.warehouse
      );
      const config = configLoader();
      const request = providerRequest(
        group,
        context.shipment.destination,
        context.shipment.idempotencyKey,
        context.provider.id,
        {
          order: context.order,
          dispatchWarehouse,
          volumetricDivisorCm3PerKg:
            config.volumetricDivisorCm3PerKg,
        }
      );
      context.provider.validateShipmentInput?.(request);
      const rate = await estimateProviderGroupRate({
        provider: context.provider,
        group,
        destination: context.shipment.destination,
        volumetricDivisorCm3PerKg:
          config.volumetricDivisorCm3PerKg,
      });
      if (!rate.serviceable) {
        throw createShipmentError(
          "The route is no longer serviceable for this shipment.",
          409,
          "SHIPMENT_ROUTE_NOT_SERVICEABLE"
        );
      }
      const shipment = await startAttempt(
        orderId,
        shipmentId,
        "book",
        {
          nextState: "booking_unknown",
          retryable: false,
          expectedState: "booking_failed",
          expectedLastAttemptStatus: adminConfirmedRejection
            ? "succeeded"
            : "not_found",
          expectedLastAttemptResult: adminConfirmedRejection
            ? "booking_rejection_confirmed"
            : null,
        }
      );
      return executeBookingAttempt({
        orderId,
        shipmentId,
        provider: context.provider,
        request,
      }).then(() => repository.getShipment(shipment._id));
    },

    async refreshTracking(orderId, shipmentId) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      if (context.shipment.bookingState !== "booked") {
        throw createShipmentError(
          "Tracking is available only for a booked shipment.",
          409,
          "SHIPMENT_NOT_BOOKED"
        );
      }
      if (!capabilitiesFor(context.provider).tracking) {
        throw new ShippingError(
          `${context.provider.id} does not support verified tracking.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      await startAttempt(orderId, shipmentId, "tracking", {
        expectedState: "booked",
      });
      try {
        assertShipmentMatchesQuote(
          context.shipment,
          context.quote
        );
        const tracking = await context.provider.trackShipment({
          providerShipmentReference:
            context.shipment.providerShipmentReference,
          awb: context.shipment.awb,
        });
        if (
          tracking?.outcome === "unrecognized"
        ) {
          return finishAuxiliaryAttempt(
            orderId,
            shipmentId,
            "tracking",
            (_current, _context, attempt) => {
              attempt.status = "unknown";
              attempt.errorCode =
                "SHIPPING_PROVIDER_RESPONSE_UNRECOGNIZED";
              attempt.safeMessage =
                "Delhivery responded, but the tracking format was not recognized. No shipment status was changed.";
              attempt.providerDiagnostic =
                tracking.providerDiagnostic || null;
            }
          );
        }
        if (
          !tracking ||
          !Array.isArray(tracking.events)
        ) {
          throw new ShippingError(
            "The courier tracking response could not be normalized.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        await trackingEventProcessor.ingestEvents(
          {
            providerId: context.shipment.providerId,
            providerAccountReference:
              context.shipment.providerAccountReference,
            providerTrackingIdentifier:
              context.shipment.awb ||
              context.shipment.providerShipmentReference,
            shipmentId: context.shipment._id,
            source: "polling",
          },
          tracking.events,
          { processImmediately: true }
        );
        return transactionRunner(async (session) => {
          const current = await repository.getShipment(shipmentId, session);
          if (!current || !sameReference(current.order, orderId)) {
            throw createShipmentError(
              "Shipment was not found for this order.",
              404,
              "SHIPMENT_NOT_FOUND"
            );
          }
          if (
            !["booked", "cancellation_unknown"].includes(
              current.bookingState
            )
          ) {
            throw createShipmentError(
              "Tracking cannot be refreshed after the shipment has been cancelled.",
              409,
              "SHIPMENT_NOT_ACTIVE"
            );
          }
          current.tracking.lastFetchedAt = now();
          const attempt = findStartedAttempt(current, "tracking");
          if (!attempt) {
            throw createShipmentError(
              "The tracking attempt is no longer active.",
              409,
              "SHIPMENT_ATTEMPT_NOT_ACTIVE"
            );
          }
          attempt.status = "succeeded";
          attempt.finishedAt = now();
          attempt.providerDiagnostic =
            tracking.providerDiagnostic || null;
          await repository.saveShipment(current, session);
          return current;
        });
      } catch (error) {
        const failure = safeProviderFailure(error);
        return finishAuxiliaryAttempt(
          orderId,
          shipmentId,
          "tracking",
          (current, _context, attempt) => {
            attempt.status = "failed";
            attempt.errorCode = failure.code;
            attempt.safeMessage = failure.message;
            attempt.providerDiagnostic = failure.providerDiagnostic;
          }
        );
      }
    },

    async retrieveLabel(orderId, shipmentId, { pdfSize = "A4" } = {}) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      if (context.shipment.bookingState !== "booked") {
        throw createShipmentError(
          "A label is available only for a booked shipment.",
          409,
          "SHIPMENT_NOT_BOOKED"
        );
      }
      if (!isValidAwb(context.shipment.awb)) {
        throw createShipmentError(
          "A confirmed shipment AWB is required to retrieve a label.",
          409,
          "SHIPMENT_AWB_MISSING"
        );
      }
      if (
        context.provider.id === "delhivery" &&
        !["A4", "4R"].includes(pdfSize)
      ) {
        throw createShipmentError(
          "Delhivery label size must be A4 or 4R.",
          422,
          "DELHIVERY_LABEL_SIZE_INVALID"
        );
      }
      if (!capabilitiesFor(context.provider).labelRetrieval) {
        throw new ShippingError(
          `${context.provider.id} does not support verified label retrieval.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      await startAttempt(orderId, shipmentId, "label");
      try {
        const label = await context.provider.retrieveLabel({
          providerShipmentReference:
            context.shipment.providerShipmentReference,
          awb: context.shipment.awb,
          ...(context.provider.id === "delhivery" ? { pdfSize } : {}),
        });
        if (label?.outcome === "unrecognized") {
          return finishAuxiliaryAttempt(
            orderId,
            shipmentId,
            "label",
            (_current, _context, attempt) => {
              attempt.status = "unknown";
              attempt.errorCode =
                "SHIPPING_PROVIDER_RESPONSE_UNRECOGNIZED";
              attempt.safeMessage =
                "Delhivery returned a response that was not recognized as a secure PDF link.";
              attempt.providerDiagnostic =
                label.providerDiagnostic || null;
            }
          );
        }
        const validatedLabel =
          context.provider.id === "delhivery"
            ? validateDelhiveryLabelDocument(label)
            : label;
        let parsedUrl;
        try {
          parsedUrl = new URL(validatedLabel.url);
        } catch {
          throw new ShippingError(
            "The courier label response could not be normalized.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
          throw new ShippingError(
            "The courier label response could not be normalized.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        return finishAuxiliaryAttempt(
          orderId,
          shipmentId,
          "label",
          (current, _context, attempt) => {
            current.label = {
              url: parsedUrl.toString(),
              contentType: validatedLabel.contentType || null,
              retrievedAt: now(),
            };
            attempt.status = "succeeded";
            attempt.providerDiagnostic =
              label.providerDiagnostic || null;
          }
        );
      } catch (error) {
        const failure = safeProviderFailure(error);
        return finishAuxiliaryAttempt(
          orderId,
          shipmentId,
          "label",
          (current, _context, attempt) => {
            attempt.status = "failed";
            attempt.errorCode = failure.code;
            attempt.safeMessage = failure.message;
            attempt.providerDiagnostic = failure.providerDiagnostic;
          }
        );
      }
    },

    async downloadLabelDocument(orderId, shipmentId) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      if (context.shipment.bookingState !== "booked") {
        throw createShipmentError(
          "A label is available only for a booked shipment.",
          409,
          "SHIPMENT_NOT_BOOKED"
        );
      }
      if (
        context.provider.id !== "delhivery" ||
        typeof context.provider.downloadLabelDocument !== "function"
      ) {
        throw new ShippingError(
          `${context.provider.id} does not support secure label downloads.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      if (
        !context.shipment.label?.url ||
        context.shipment.label?.contentType !== "application/pdf"
      ) {
        throw createShipmentError(
          "Retrieve a valid PDF label before downloading it.",
          409,
          "SHIPMENT_LABEL_NOT_READY"
        );
      }
      const document = await context.provider.downloadLabelDocument({
        url: context.shipment.label.url,
        awb: context.shipment.awb,
      });
      if (
        !document ||
        !Buffer.isBuffer(document.data) ||
        document.contentType !== "application/pdf"
      ) {
        throw new ShippingError(
          "The courier label could not be validated as a PDF.",
          502,
          "SHIPPING_LABEL_RESPONSE_INVALID"
        );
      }
      const awb = String(context.shipment.awb || "")
        .replace(/[^A-Za-z0-9_-]/g, "")
        .slice(0, 80);
      return {
        data: document.data,
        contentType: "application/pdf",
        fileName: `shipping-label-${awb || "shipment"}.pdf`,
      };
    },

    async cancelShipment(orderId, shipmentId) {
      const context = await findOrderAndShipment(orderId, shipmentId);
      if (context.shipment.tracking?.status === "delivered") {
        throw createShipmentError(
          "A delivered shipment cannot be cancelled.",
          409,
          "SHIPMENT_ALREADY_DELIVERED"
        );
      }
      if (context.shipment.bookingState !== "booked") {
        throw createShipmentError(
          "Only a booked shipment can be cancelled.",
          409,
          "SHIPMENT_NOT_BOOKED"
        );
      }
      if (
        hasBeenHandedOver(context.shipment) ||
        EXCEPTION_STATES.has(context.shipment.tracking?.status)
      ) {
        throw createShipmentError(
          "Courier handover or a terminal tracking event is recorded. Do not treat cancellation as an order cancellation; review the carrier return-to-origin status manually.",
          409,
          "SHIPMENT_RTO_REQUIRES_REVIEW"
        );
      }
      if (!capabilitiesFor(context.provider).cancellation) {
        throw new ShippingError(
          `${context.provider.id} does not support verified cancellation.`,
          501,
          "SHIPPING_OPERATION_UNSUPPORTED"
        );
      }
      const shipment = await startAttempt(
        orderId,
        shipmentId,
        "cancel",
        {
          nextState: "cancellation_unknown",
          expectedState: "booked",
          rejectDelivered: true,
        }
      );
      try {
        const result = await context.provider.cancelShipment({
          providerShipmentReference:
            shipment.providerShipmentReference,
          awb: shipment.awb,
          idempotencyKey: shipment.idempotencyKey,
        });
        if (result?.outcome === "unrecognized") {
          return persistShipmentAndOrder(
            orderId,
            shipmentId,
            (current) => {
              current.bookingState = "cancellation_unknown";
              const attempt = findStartedAttempt(current, "cancel");
              if (!attempt) {
                throw createShipmentError(
                  "The cancellation attempt is no longer active.",
                  409,
                  "SHIPMENT_ATTEMPT_NOT_ACTIVE"
                );
              }
              attempt.status = "unknown";
              attempt.result = "unknown";
              attempt.finishedAt = now();
              attempt.errorCode =
                "SHIPPING_PROVIDER_RESPONSE_UNRECOGNIZED";
              attempt.safeMessage =
                "Delhivery responded, but cancellation was not confirmed. Reconcile before taking another action.";
              attempt.providerDiagnostic =
                result.providerDiagnostic || null;
              attempt.retryable = false;
            }
          );
        }
        if (result?.cancelled === false) {
          await persistShipmentAndOrder(
            orderId,
            shipmentId,
            (current) => {
              const attempt = findStartedAttempt(current, "cancel");
              if (!attempt) {
                throw createShipmentError(
                  "The cancellation attempt is no longer active.",
                  409,
                  "SHIPMENT_ATTEMPT_NOT_ACTIVE"
                );
              }
              attempt.finishedAt = now();
              attempt.status = "failed";
              attempt.result = "cancellation_rejected";
              attempt.errorCode = "SHIPMENT_CANCELLATION_REJECTED";
              attempt.safeMessage =
                "The courier explicitly rejected shipment cancellation.";
              attempt.providerDiagnostic =
                result.providerDiagnostic || null;
              attempt.retryable = false;
              current.bookingState = "booked";
            }
          );
          throw createShipmentError(
            "The courier explicitly rejected shipment cancellation.",
            409,
            "SHIPMENT_CANCELLATION_REJECTED"
          );
        }
        if (!result || result.cancelled !== true) {
          throw new ShippingError(
            "The courier did not confirm shipment cancellation.",
            502,
            "SHIPPING_PROVIDER_OUTCOME_UNKNOWN"
          );
        }
        return persistShipmentAndOrder(
          orderId,
          shipmentId,
          (current) => {
            const attempt = findStartedAttempt(current, "cancel");
            if (!attempt) {
              throw createShipmentError(
                "The cancellation attempt is no longer active.",
                409,
                "SHIPMENT_ATTEMPT_NOT_ACTIVE"
              );
            }
            attempt.finishedAt = now();
            if (current.bookingState !== "cancellation_unknown") {
              throw createShipmentError(
                "The shipment state changed while cancellation was in progress.",
                409,
                "SHIPMENT_STATE_CHANGED"
              );
            }
            if (current.tracking?.status === "delivered") {
              current.bookingState = "cancellation_unknown";
              attempt.status = "unknown";
              attempt.result = "cancellation_conflict";
              attempt.errorCode = "SHIPMENT_CANCELLATION_CONFLICT";
              attempt.safeMessage =
                "The courier confirmed cancellation, but tracking confirms delivery. Shipment state requires manual reconciliation.";
              return;
            }
            if (
              hasBeenHandedOver(current) ||
              EXCEPTION_STATES.has(current.tracking?.status)
            ) {
              current.bookingState = "cancellation_unknown";
              attempt.status = "unknown";
              attempt.result = "cancellation_conflict";
              attempt.errorCode = "SHIPMENT_RTO_REQUIRES_REVIEW";
              attempt.safeMessage =
                "Tracking progressed while cancellation was in flight. Verify the carrier return status manually.";
              return;
            }
            current.bookingState = "cancelled";
            attempt.status = "succeeded";
            attempt.result = "cancellation_confirmed";
            attempt.errorCode = null;
            attempt.safeMessage = null;
            attempt.providerDiagnostic =
              result.providerDiagnostic || null;
            attempt.providerShipmentReference =
              current.providerShipmentReference;
            attempt.awb = current.awb;
          }
        );
      } catch (error) {
        if (error?.code === "SHIPMENT_CANCELLATION_REJECTED") {
          throw error;
        }
        const failure = safeProviderFailure(error);
        return persistShipmentAndOrder(
          orderId,
          shipmentId,
          (current) => {
            current.bookingState = "cancellation_unknown";
            const attempt = findStartedAttempt(current, "cancel");
            if (!attempt) {
              throw createShipmentError(
                "The cancellation attempt is no longer active.",
                409,
                "SHIPMENT_ATTEMPT_NOT_ACTIVE"
              );
            }
            attempt.status = "unknown";
            attempt.result = "unknown";
            attempt.finishedAt = now();
            attempt.errorCode = failure.code;
            attempt.safeMessage = failure.message;
            attempt.providerDiagnostic = failure.providerDiagnostic;
            attempt.retryable = false;
          }
        );
      }
    },
  };
};

module.exports = {
  assertShipmentEligibility,
  groupQuotePackages,
  makeShipmentKey,
  makeProviderShipmentReference,
  normalizeOverride,
  summarizeShipmentProgress,
  createDefaultRepository,
  createShipmentService,
};
