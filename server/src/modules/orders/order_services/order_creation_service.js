const Order = require(
  "../order_model"
);

const Cart = require(
  "../../carts/cart_model"
);

const Address = require(
  "../../address/address_model"
);

const Product = require(
  "../../products/products_model"
);
const inventoryReservationService = require(
  "../../inventory/inventory_reservation_service"
);
const { runMongoTransaction } = require(
  "../../../services/mongo_transaction_service"
);
const {
  isShippingCheckoutEnabled,
} = require("../../shipping/shipping_config");
const {
  createShippingService,
} = require("../../shipping/shipping_service");
const shippingService = createShippingService();
const {
  resolveVariantShippingMeasurements,
} = require("../../shipping/package_planner");

const {
  validateCheckoutInventory,
} = require(
  "./order_inventory_service"
);

const {
  validateCoupon,
} = require(
  "./order_coupon_service"
);

const {
  buildOrderItems,
  calculateOrderTotal,
} = require(
  "./order_calculation_service"
);

const {
  calculateApplicableDiscount,
} = require(
  "../../discounts/discount_service"
);

const createCheckoutError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const isPhysicalCheckout = (checkoutItems) =>
  checkoutItems.some(
    (item) =>
      item.product?.isDigital !== true &&
      item.product?.shippingRequired !== false
  );

const hasChargeablePhysicalCheckout = (checkoutItems) =>
  checkoutItems.some(
    (item) =>
      item.product?.isDigital !== true &&
      item.product?.shippingRequired !== false &&
      item.product?.shippingChargeType === "charge"
  );

const assertServiceabilityEvidenceRequired = (
  checkoutItems,
  evidenceId
) => {
  if (isPhysicalCheckout(checkoutItems) && !evidenceId) {
    throw createCheckoutError(
      "Verified Delhivery serviceability is required before placing a physical-product order.",
      400,
      "SHIPPING_SERVICEABILITY_EVIDENCE_REQUIRED"
    );
  }
};

const assertNoClientTotals = (checkoutData) => {
  const clientCalculatedFields = [
    "subtotal",
    "discount",
    "additionalDiscount",
    "tax",
    "shippingCharge",
    "customerShippingCharge",
    "totalAmount",
  ];
  if (
    checkoutData &&
    clientCalculatedFields.some((field) =>
      Object.prototype.hasOwnProperty.call(checkoutData, field)
    )
  ) {
    throw createCheckoutError(
      "Order totals are calculated by the server and must not be submitted by the client.",
      400,
      "CLIENT_TOTALS_NOT_ALLOWED"
    );
  }
};

const buildOrderShippingQuoteSnapshot = (quote, pricing) => ({
  quoteId: quote._id,
  inputFingerprint: quote.inputFingerprint,
  packagePlanFingerprint: quote.packagePlan?.fingerprint ?? null,
  providerId: pricing.providerId,
  shippingMethod: pricing.shippingMethod,
  quotedCourierCost: pricing.quotedCourierCost,
  customerShippingCharge: pricing.customerShippingCharge,
  pricingPolicy: pricing.pricingPolicy,
  packages: (quote.packagePlan?.packages ?? []).map((packageItem) => ({
    packageNumber: packageItem.packageNumber,
    orderItemIndex: packageItem.orderItemIndex ?? null,
    productId: packageItem.productId ?? null,
    variantId: packageItem.variantId ?? null,
    warehouseId: packageItem.warehouseId,
    shippingChargeType: packageItem.shippingChargeType || "free",
    quantity: packageItem.quantity ?? 1,
    actualWeightKg: packageItem.actualWeightKg,
    volumetricWeightKg: packageItem.volumetricWeightKg,
    chargeableWeightKg: packageItem.chargeableWeightKg,
    lengthCm: packageItem.lengthCm,
    widthCm: packageItem.widthCm,
    heightCm: packageItem.heightCm,
    volumeCm3: packageItem.volumeCm3,
    ...(Array.isArray(packageItem.contents)
      ? {
          contents: packageItem.contents.map((content) => ({
            orderItemIndex: content.orderItemIndex,
            productId: content.productId,
            variantId: content.variantId ?? null,
            sku: content.sku || "",
            quantity: content.quantity,
            unitWeightKg: content.unitWeightKg,
            unitLengthCm: content.unitLengthCm,
            unitWidthCm: content.unitWidthCm,
            unitHeightCm: content.unitHeightCm,
          })),
        }
      : {}),
    ...(packageItem.packagingProfileSnapshot
      ? {
          packagingProfileSnapshot:
            packageItem.packagingProfileSnapshot,
        }
      : {}),
    ...(Array.isArray(packageItem.placements)
      ? {
          placements: packageItem.placements.map((placement) => ({
            placementId: placement.placementId,
            packageId: placement.packageId,
            orderItemIndex: placement.orderItemIndex,
            productId: placement.productId,
            variantId: placement.variantId ?? null,
            productName: placement.productName || "",
            sku: placement.sku || "",
            originalDimensionsCm: placement.originalDimensionsCm,
            orientedDimensionsCm: placement.orientedDimensionsCm,
            xCm: placement.xCm,
            yCm: placement.yCm,
            zCm: placement.zCm,
            orientation: placement.orientation || placement.rotation || "012",
            weightKg: placement.weightKg,
          })),
        }
      : {}),
    ...(packageItem.internalDimensionsCm
      ? { internalDimensionsCm: packageItem.internalDimensionsCm }
      : {}),
    ...(Number.isFinite(packageItem.occupiedProductVolumeCm3)
      ? { occupiedProductVolumeCm3: packageItem.occupiedProductVolumeCm3 }
      : {}),
    ...(Number.isFinite(packageItem.spaceUtilizationPercent)
      ? { spaceUtilizationPercent: packageItem.spaceUtilizationPercent }
      : {}),
    ...(packageItem.packingStrategy
      ? { packingStrategy: packageItem.packingStrategy }
      : {}),
  })),
  packageRateEstimates: (quote.packageRateEstimates ?? []).map(
    (estimate) => ({
      packageNumber: estimate.packageNumber,
      warehouseId: estimate.warehouseId,
      shippingChargeType: estimate.shippingChargeType,
      providerId: estimate.providerId,
      estimatedCostPaise: estimate.estimatedCostPaise,
      customerShippingChargePaise:
        estimate.customerShippingChargePaise,
      currency: estimate.currency,
      estimatedDeliveryDays: estimate.estimatedDeliveryDays ?? null,
    })
  ),
  allocations: (quote.allocations ?? []).map((allocation) => ({
    orderItemIndex: allocation.orderItemIndex,
    productId: allocation.productId,
    variantId: allocation.variantId ?? null,
    quantity: allocation.quantity,
    shippingChargeType: allocation.shippingChargeType || "free",
    warehouse: {
      warehouseId: allocation.warehouse.warehouseId,
      warehouseName: allocation.warehouse.warehouseName,
      warehouseCode: allocation.warehouse.warehouseCode,
      city: allocation.warehouse.city,
      state: allocation.warehouse.state,
      postalCode: allocation.warehouse.postalCode,
      country: allocation.warehouse.country,
      quantity: allocation.warehouse.quantity,
    },
  })),
});

const getCheckoutItemSignatures = (items) =>
  items
    .map((item) => {
      const product =
        item.product ||
        (item.productId ? { _id: item.productId } : null);
      const variant = item.variant ||
        (item.variantId && product
          ? typeof product?.variants?.id === "function"
            ? product.variants.id(item.variantId)
            : product?.variants?.find(
                (candidate) =>
                  String(candidate._id) === String(item.variantId)
              )
          : null);
      const priceSource = variant || product;
      const resolvedShipping =
        resolveVariantShippingMeasurements(
          product,
          item.variantId || variant?._id || null
        );
      return {
        productId: String(item.productId || product?._id || product),
        variantId: item.variantId
          ? String(item.variantId)
          : item.variant?._id
            ? String(item.variant._id)
            : null,
        quantity: item.quantity,
        price: priceSource?.price,
        salePrice: priceSource?.salePrice ?? 0,
        inventoryMode: product?.inventoryMode ?? "legacy",
        shippingRequired: product?.shippingRequired !== false,
        isDigital: product?.isDigital === true,
        shippingChargeType:
          product?.isDigital === true
            ? "free"
            : product?.shippingChargeType === "charge"
              ? "charge"
              : "free",
        weight: resolvedShipping.weight,
        length: resolvedShipping.length,
        width: resolvedShipping.width,
        height: resolvedShipping.height,
        usedVariantMeasurements: resolvedShipping.usedVariantMeasurements,
      };
    });

const assertCheckoutItemsMatchQuote = (checkoutItems, quotedItems) => {
  const checkoutSignatures =
    getCheckoutItemSignatures(checkoutItems);
  const quotedSignatures =
    getCheckoutItemSignatures(quotedItems);
  if (
    JSON.stringify(checkoutSignatures) !==
    JSON.stringify(quotedSignatures)
  ) {
    throw createCheckoutError(
      "The cart or selected product changed after the shipping quote was created.",
      409,
      "SHIPPING_QUOTE_CHECKOUT_MISMATCH"
    );
  }
};

const assertCheckoutItemsMatchServiceabilityEvidence = (
  checkoutItems,
  verifiedItems
) => {
  if (
    JSON.stringify(getCheckoutItemSignatures(checkoutItems)) !==
    JSON.stringify(getCheckoutItemSignatures(verifiedItems))
  ) {
    throw createCheckoutError(
      "The cart or product shipping details changed after delivery verification. Please verify again.",
      409,
      "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH"
    );
  }
};

/*
====================================
CREATE PENDING ORDER
====================================
*/

const createPendingOrder =
  async (
    userId,
    checkoutData = {},
    { shippingService: checkoutShippingService = shippingService } = {}
  ) => {
    const {
      addressId,
      couponCode,
      paymentMethod,
      mode = "cart",
      productId,
      variantId,
      quantity = 1,
      shippingQuoteId,
      serviceabilityEvidenceId,
    } = checkoutData;
    const shippingCheckoutEnabled =
      isShippingCheckoutEnabled();
    assertNoClientTotals(checkoutData);
    if (shippingCheckoutEnabled && !shippingQuoteId) {
      throw createCheckoutError(
        "A current shipping quote is required to place this order.",
        400,
        "SHIPPING_QUOTE_REQUIRED"
      );
    }
    if (shippingCheckoutEnabled && paymentMethod !== "Razorpay") {
      throw createCheckoutError(
        "Shipping checkout currently supports Razorpay payments only.",
        400,
        "SHIPPING_CHECKOUT_REQUIRES_RAZORPAY"
      );
    }

    /*
    ====================================
    VALIDATE CHECKOUT MODE
    ====================================
    */

    if (
      mode !== "cart" &&
      mode !== "buyNow"
    ) {
      throw new Error(
        "Invalid checkout mode"
      );
    }

    /*
    ====================================
    VALIDATE PAYMENT METHOD
    ====================================
    */

    if (
      paymentMethod !== "CashFree" &&
      paymentMethod !== "Razorpay"
    ) {
      throw new Error(
        "Unsupported payment method"
      );
    }

    /*
    ====================================
    VALIDATE ADDRESS
    ====================================
    */

    const address =
      await Address.findOne({
        _id: addressId,
        user: userId,
      });

    if (!address) {
      throw new Error(
        "Address not found"
      );
    }

    /*
    ====================================
    GET CHECKOUT ITEMS
    ====================================
    */

    let checkoutItems = [];

    /*
    ------------------------------------
    CART CHECKOUT
    ------------------------------------
    */

    if (mode === "cart") {
      checkoutItems =
        await Cart.find({
          user: userId,
        })
          .sort({ _id: 1 })
          .populate("product");

      if (
        !checkoutItems ||
        checkoutItems.length === 0
      ) {
        throw new Error(
          "Cart is empty"
        );
      }
    }

    /*
    ------------------------------------
    BUY NOW CHECKOUT
    ------------------------------------
    */

    if (mode === "buyNow") {
      /*
      Product ID required.
      */

      if (!productId) {
        throw new Error(
          "Product ID is required for Buy Now"
        );
      }

      /*
      Validate quantity.
      */

      if (
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        throw new Error(
          "Invalid product quantity"
        );
      }

      /*
      Get selected product.
      */

      const product =
        await Product.findById(
          productId
        );

      if (!product) {
        throw new Error(
          "Product not found"
        );
      }

      const variant = variantId
        ? product.variants.id(variantId)
        : null;
      if (variantId && !variant) {
        throw new Error("Product variant not found");
      }

      /*
      Convert Buy Now product
      into cart-like structure.
      */

      checkoutItems = [
        {
          product,
          variantId: variant?._id ?? null,
          variant,
          quantity,
        },
      ];
    }

    assertServiceabilityEvidenceRequired(
      checkoutItems,
      serviceabilityEvidenceId
    );
    /*
    ====================================
    VALIDATE INVENTORY
    ====================================
    */

    /*
    ====================================
    BUILD ORDER ITEMS
    ====================================
    */

    const {
      orderItems,
      subtotal,
    } =
      buildOrderItems(
        checkoutItems
      );

    /*
    ====================================
    COUPON
    ====================================
    */

    const {
      coupon,
      discount,
    } =
      await validateCoupon({
        couponCode,
        subtotal,
        items: checkoutItems,
      });

    const {
      amount: additionalDiscount,
    } = await calculateApplicableDiscount(checkoutItems);
    const cappedAdditionalDiscount = Math.min(
      additionalDiscount,
      Math.max(0, subtotal - discount)
    );

    const hasPhysicalItems = isPhysicalCheckout(checkoutItems);

    /*
    ====================================
    CREATE PENDING ORDER
    ====================================
    */

    return runMongoTransaction(async (session) => {
      const quoteValidation = shippingCheckoutEnabled
        ? await checkoutShippingService.validateQuoteForOrder(
            userId,
            shippingQuoteId,
            {
              addressId,
              mode,
              ...(mode === "buyNow"
                ? {
                    productId,
                    variantId: variantId || null,
                    quantity,
                  }
                : {}),
            },
            { session }
          )
        : null;
      if (quoteValidation) {
        assertCheckoutItemsMatchQuote(
          checkoutItems,
          quoteValidation.context.items
        );
      }
      const shippingPricing = quoteValidation
        ? quoteValidation.shippingPricing
        : {
            shippingMethod: hasPhysicalItems
              ? hasChargeablePhysicalCheckout(checkoutItems)
                ? "included"
                : "free"
              : "none",
            customerShippingCharge: 0,
            quotedCourierCost: { amount: null, currency: null },
            providerId: null,
            inputFingerprint: null,
            packagePlanFingerprint: null,
            pricingPolicy: {
              policy: hasPhysicalItems
                ? "configured_free"
                : "not_required",
              version: 1,
              markupPaise: 0,
              carrierTaxTreatment: "unknown",
            },
          };
      if (
        shippingCheckoutEnabled &&
        !quoteValidation
      ) {
        throw createCheckoutError(
          "A current shipping quote is required to calculate this order.",
          409,
          "SHIPPING_QUOTE_REQUIRED"
        );
      }
      const shippingCharge = shippingPricing.customerShippingCharge;
      const shippingMethod = shippingPricing.shippingMethod;
      const { tax, totalAmount } = calculateOrderTotal({
        subtotal,
        discount: discount + cappedAdditionalDiscount,
        shippingCharge,
      });
      const shippingQuoteSnapshot = quoteValidation
        ? buildOrderShippingQuoteSnapshot(
            quoteValidation.quote,
            shippingPricing
          )
        : null;
      const serviceabilityValidation = hasPhysicalItems
        ? await checkoutShippingService.validateServiceabilityEvidenceForOrder(
            userId,
            serviceabilityEvidenceId,
            {
              addressId,
              mode,
              ...(mode === "buyNow"
                ? {
                    productId,
                    variantId: variantId || null,
                    quantity,
                  }
                : {}),
            },
            { session }
          )
        : null;
      if (serviceabilityValidation) {
        assertCheckoutItemsMatchServiceabilityEvidence(
          checkoutItems,
          serviceabilityValidation.context.items
        );
      }
      await validateCheckoutInventory(checkoutItems, session);

      const [order] = await Order.create(
        [
          {
            user: userId,
            items: orderItems,
            shippingAddress:
              serviceabilityValidation?.context.request.addressId ||
              quoteValidation?.context.request.addressId ||
              address._id,
            shippingDestination:
              serviceabilityValidation?.context.destination ||
              quoteValidation?.quote.destination || {
                fullName: address.fullName,
                phone: address.phone,
                addressLine1: address.addressLine1,
                addressLine2: address.addressLine2 ?? "",
                landmark: address.landmark ?? "",
                city: address.city,
                state: address.state,
                country: address.country,
                postalCode: address.postalCode,
                addressType: address.addressType,
              },
            shippingQuote: quoteValidation?.quote._id || null,
            shippingQuoteSnapshot,
            shippingMethod,
            customerShippingCharge: shippingPricing.customerShippingCharge,
            coupon: coupon ? coupon._id : null,
            subtotal,
            discount,
            additionalDiscount: cappedAdditionalDiscount,
            tax,
            shippingCharge,
            totalAmount,
            checkoutMode: mode,
            paymentMethod,
            paymentProvider: paymentMethod,
            paymentStatus: "pending",
            orderStatus: "pending",
          },
        ],
        { session }
      );

      await inventoryReservationService.createOrderReservation({
        order,
        customerId: userId,
        session,
      });
      if (quoteValidation) {
        await checkoutShippingService.bindQuoteToOrder({
          userId,
          quoteId: quoteValidation.quote._id,
          orderId: order._id,
          inputFingerprint: quoteValidation.inputFingerprint,
          session,
        });
      }
      if (serviceabilityValidation) {
        const boundEvidence =
          await checkoutShippingService.bindServiceabilityEvidenceToOrder({
            userId,
            evidenceId: serviceabilityValidation.evidence._id,
            orderId: order._id,
            inputFingerprint:
              serviceabilityValidation.inputFingerprint,
            session,
          });
        order.shippingServiceabilityEvidence =
          checkoutShippingService.buildOrderServiceabilityEvidence({
            evidence: boundEvidence,
            customerId: userId,
            addressId:
              serviceabilityValidation.context.request.addressId,
            orderItems,
            boundAt: boundEvidence.boundAt,
          });
        await order.save({ session });
      }
      return order;
    });
  };

module.exports = {
  createPendingOrder,
  assertNoClientTotals,
  assertCheckoutItemsMatchQuote,
  assertCheckoutItemsMatchServiceabilityEvidence,
  assertServiceabilityEvidenceRequired,
  buildOrderShippingQuoteSnapshot,
};