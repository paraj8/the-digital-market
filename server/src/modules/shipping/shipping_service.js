const crypto = require("crypto");
const mongoose = require("mongoose");
const Address = require("../address/address_model");
const Cart = require("../carts/cart_model");
const Inventory = require("../inventory/inventory_model");
const Product = require("../products/products_model");
const Warehouse = require("../warehouses/warehouse_model");
const ShippingQuote = require("./shipping_quote_model");
const ShippingPackagingProfile = require("./shipping_packaging_profile_model");
const {
  isPackagingProfileVerified,
  buildPackagingProfileFingerprint,
} = require("./shipping_packaging_profile_verification");
const ShippingServiceabilityEvidence = require(
  "./serviceability_evidence_model"
);
const {
  getShippingConfig,
  getServiceabilityEvidenceTtlMinutes,
  getDelhiveryRuntimeConfig,
  isShippingCheckoutEnabled,
} = require("./shipping_config");
const { ShippingError } = require("./shipping_errors");
const {
  toShippingPaise,
  fromShippingPaise,
} = require("./shipping_amounts");
const {
  normalizeIndianPinCode,
  normalizeAddressPinCode,
  fingerprintAddress,
  fingerprintOrderItems,
  isPhysicalOrder,
} = require("./serviceability_evidence");
const {
  resolveVariantShippingMeasurements,
} = require("./package_planner");
const { buildConsolidatedPackagePlan } = require("./consolidation_planner");
const {
  resolveEffectivePackagingConfiguration,
} = require("./effective_packaging_configuration");
const {
  getEffectivePackingPolicy,
  buildPackingPolicyFingerprint,
  isPackingPolicyVerified,
} = require("./shipping_packing_policy");
const {
  buildWarehouseAllocationPreview,
} = require("./warehouse_allocation_preview");
const { selectCourier } = require("./courier_selection_service");
const {
  assertProviderContract,
} = require("./shipping_provider_contract");
const {
  createDelhiveryAdapter,
} = require("./providers/delhivery/delhivery_adapter");

const isObjectId = (value) =>
  (typeof value === "string" && /^[a-f\d]{24}$/i.test(value)) ||
  value instanceof mongoose.Types.ObjectId;

const SHIPPING_PRICING_POLICY_VERSION = 2;
const SHIPPING_PRICING_POLICIES = Object.freeze({
  free: "configured_free",
  passThrough: "courier_estimate_pass_through",
  none: "not_required",
});

const resolveShippingQuotePricing = (
  quote,
  packagePlan = quote?.packagePlan
) => {
  const packages = packagePlan?.packages;
  if (!quote || !Array.isArray(packages)) {
    throw new ShippingError(
      "The shipping quote pricing snapshot is invalid.",
      409,
      "SHIPPING_QUOTE_INVALID"
    );
  }

  const hasChargeablePackage = packages.some(
    (packageItem) => packageItem.shippingChargeType === "charge"
  );
  const legacyFreeQuote =
    !quote.pricingPolicy && quote.customerShippingCharge === 0;
  const shippingMethod =
    quote.shippingMethod ||
    (packages.length === 0 ? "none" : "free");
  const policy =
    quote.pricingPolicy?.policy ||
    (legacyFreeQuote
      ? shippingMethod === "none"
        ? SHIPPING_PRICING_POLICIES.none
        : SHIPPING_PRICING_POLICIES.free
      : null);
  const customerShippingChargePaise = toShippingPaise(
    quote.customerShippingCharge,
    {
      code: "SHIPPING_QUOTE_INVALID",
      statusCode: 409,
      message: "The shipping quote customer charge is invalid.",
    }
  );
  const courierEstimate = quote.quotedCourierCost || {};
  const estimatedCourierCostPaise =
    courierEstimate.amount == null
      ? null
      : toShippingPaise(courierEstimate.amount, {
          code: "SHIPPING_QUOTE_INVALID",
          statusCode: 409,
          message: "The shipping quote courier estimate is invalid.",
        });
  const currency =
    typeof courierEstimate.currency === "string"
      ? courierEstimate.currency.trim().toUpperCase()
      : null;
  const pricingVersion = quote.pricingPolicy?.version || 1;

  if (
    (estimatedCourierCostPaise === null && currency !== null) ||
    (estimatedCourierCostPaise !== null &&
      !/^[A-Z]{3}$/.test(currency || ""))
  ) {
    throw new ShippingError(
      "The shipping quote courier estimate currency is invalid.",
      409,
      "SHIPPING_QUOTE_INVALID"
    );
  }

  if (
    !["none", "free", "charge"].includes(shippingMethod) ||
    ![
      SHIPPING_PRICING_POLICIES.free,
      SHIPPING_PRICING_POLICIES.passThrough,
      SHIPPING_PRICING_POLICIES.none,
    ].includes(policy)
  ) {
    throw new ShippingError(
      "The shipping quote pricing policy is invalid.",
      409,
      "SHIPPING_QUOTE_INVALID"
    );
  }

  if (shippingMethod === "charge") {
    const policySnapshot = quote.pricingPolicy;
    const packageRateEstimates = quote.packageRateEstimates || [];
    const legacySinglePackagePricing =
      pricingVersion === 1 &&
      packages.length === 1 &&
      packageRateEstimates.length === 0 &&
      customerShippingChargePaise === estimatedCourierCostPaise;
    let packageRatePricing = false;
    if (pricingVersion === SHIPPING_PRICING_POLICY_VERSION) {
      const packageByNumber = new Map(
        packages.map((packageItem) => [
          Number(packageItem.packageNumber),
          packageItem,
        ])
      );
      const seenPackageNumbers = new Set();
      let totalEstimatedPaise = 0;
      let totalCustomerChargePaise = 0;
      packageRatePricing =
        packageRateEstimates.length === packages.length &&
        packageRateEstimates.every((estimate) => {
          const packageItem = packageByNumber.get(
            Number(estimate.packageNumber)
          );
          const estimatePaise = Number(estimate.estimatedCostPaise);
          const customerPaise = Number(
            estimate.customerShippingChargePaise
          );
          const valid =
            packageItem &&
            !seenPackageNumbers.has(Number(estimate.packageNumber)) &&
            String(estimate.warehouseId) ===
              String(packageItem.warehouseId) &&
            estimate.shippingChargeType ===
              packageItem.shippingChargeType &&
            estimate.providerId === quote.selection?.providerId &&
            estimate.currency === "INR" &&
            Number.isSafeInteger(estimatePaise) &&
            estimatePaise >= 0 &&
            Number.isSafeInteger(customerPaise) &&
            customerPaise ===
              (packageItem.shippingChargeType === "charge"
                ? estimatePaise
                : 0);
          if (!valid) return false;
          seenPackageNumbers.add(Number(estimate.packageNumber));
          totalEstimatedPaise += estimatePaise;
          totalCustomerChargePaise += customerPaise;
          return Number.isSafeInteger(totalEstimatedPaise) &&
            Number.isSafeInteger(totalCustomerChargePaise);
        }) &&
        seenPackageNumbers.size === packages.length &&
        totalEstimatedPaise === estimatedCourierCostPaise &&
        totalCustomerChargePaise === customerShippingChargePaise;
    }
    if (
      !hasChargeablePackage ||
      policy !== SHIPPING_PRICING_POLICIES.passThrough ||
      estimatedCourierCostPaise === null ||
      currency !== "INR" ||
      (!legacySinglePackagePricing && !packageRatePricing) ||
      ![1, SHIPPING_PRICING_POLICY_VERSION].includes(pricingVersion) ||
      policySnapshot?.markupPaise !== 0 ||
      policySnapshot?.carrierTaxTreatment !== "unknown"
    ) {
      throw new ShippingError(
        "The shipping quote does not match the approved pass-through pricing policy.",
        409,
        "SHIPPING_QUOTE_INVALID"
      );
    }
  } else {
    const expectedPolicy =
      shippingMethod === "none"
        ? SHIPPING_PRICING_POLICIES.none
        : SHIPPING_PRICING_POLICIES.free;
    const legacyFreeChargeablePackage =
      legacyFreeQuote && hasChargeablePackage;
    if (
      customerShippingChargePaise !== 0 ||
      hasChargeablePackage ||
      policy !== expectedPolicy ||
      legacyFreeChargeablePackage ||
      (!legacyFreeQuote &&
        (![1, SHIPPING_PRICING_POLICY_VERSION].includes(pricingVersion) ||
          quote.pricingPolicy?.markupPaise !== 0 ||
          quote.pricingPolicy?.carrierTaxTreatment !== "unknown")) ||
      (policy !== SHIPPING_PRICING_POLICIES.free &&
        policy !== SHIPPING_PRICING_POLICIES.none)
    ) {
      throw new ShippingError(
        "The shipping quote does not preserve the configured free-shipping rule.",
        409,
        "SHIPPING_QUOTE_INVALID"
      );
    }
  }

  return {
    shippingMethod,
    customerShippingCharge: fromShippingPaise(
      customerShippingChargePaise
    ),
    quotedCourierCost: {
      amount:
        estimatedCourierCostPaise === null
          ? null
          : fromShippingPaise(estimatedCourierCostPaise),
      currency,
    },
    providerId: quote.selection?.providerId || null,
    inputFingerprint: quote.inputFingerprint || null,
    packagePlanFingerprint: packagePlan.fingerprint || null,
    pricingPolicy: {
      policy,
      version:
        quote.pricingPolicy?.version ||
        SHIPPING_PRICING_POLICY_VERSION,
      markupPaise: quote.pricingPolicy?.markupPaise ?? 0,
      carrierTaxTreatment:
        quote.pricingPolicy?.carrierTaxTreatment || "unknown",
    },
  };
};

const getAddressSnapshot = (address) => ({
  fullName: address.fullName,
  phone: address.phone,
  addressLine1: address.addressLine1,
  addressLine2: address.addressLine2 || "",
  landmark: address.landmark || "",
  city: address.city,
  state: address.state,
  country: address.country,
  postalCode: normalizeAddressPinCode(address),
  addressType: address.addressType || "home",
});

const DIGITAL_ONLY_PACKAGE_PLAN = {
  packingMethod: "one_ready_to_ship_unit_per_package",
  packingNote: "No courier package is required for digital-only items.",
  packages: [],
};

const normalizeRequest = (request) => {
  if (
    !request ||
    !isObjectId(request.addressId) ||
    !["cart", "buyNow"].includes(request.mode)
  ) {
    throw new ShippingError(
      "A valid delivery address and checkout mode are required.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  if (
    request.mode === "buyNow" &&
    (!isObjectId(request.productId) ||
      (request.variantId && !isObjectId(request.variantId)) ||
      !Number.isInteger(request.quantity) ||
      request.quantity < 1 ||
      request.quantity > 1_000_000)
  ) {
    throw new ShippingError(
      "Buy-now shipping details are invalid.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  return {
    addressId: String(request.addressId),
    mode: request.mode,
    ...(request.mode === "buyNow"
      ? {
          productId: String(request.productId),
          variantId: request.variantId ? String(request.variantId) : null,
          quantity: request.quantity,
        }
      : {}),
  };
};

const getCheckoutItems = async (userId, request, session = null) => {
  let items;
  if (request.mode === "cart") {
    let cartQuery = Cart.find({ user: userId })
      .sort({ _id: 1 })
      .populate("product")
      .lean();
    if (session) {
      cartQuery = cartQuery.session(session);
    }
    const cartItems = await cartQuery;
    if (cartItems.length === 0) {
      throw new ShippingError(
        "There are no items in the cart to quote.",
        422,
        "SHIPPING_CART_EMPTY"
      );
    }
    items = cartItems.map((cartItem) => ({
      product: cartItem.product,
      variantId: cartItem.variantId,
      quantity: cartItem.quantity,
    }));
  } else {
    let productQuery = Product.findById(request.productId).lean();
    if (session) {
      productQuery = productQuery.session(session);
    }
    const product = await productQuery;
    if (!product) {
      throw new ShippingError(
        "The selected product is no longer available.",
        404,
        "SHIPPING_PRODUCT_NOT_FOUND"
      );
    }
    items = [
      {
        product,
        variantId: request.variantId,
        quantity: request.quantity,
      },
    ];
  }

  return items.map((item, orderItemIndex) => {
    const product = item.product;
    if (!product || product.isActive === false) {
      throw new ShippingError(
        "A selected product is no longer available.",
        409,
        "SHIPPING_PRODUCT_UNAVAILABLE"
      );
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new ShippingError(
        "Item quantity must be a positive whole number.",
        400,
        "SHIPPING_REQUEST_INVALID"
      );
    }
    const variantId = item.variantId ? String(item.variantId) : null;
    const variant = variantId
      ? product.variants?.find(
          (candidate) =>
            String(candidate._id) === variantId &&
            candidate.isActive !== false
        )
      : null;
    if (
      (product.hasVariants && !variant) ||
      (variantId && !variant)
    ) {
      throw new ShippingError(
        "The selected product variant is no longer available.",
        409,
        "SHIPPING_VARIANT_UNAVAILABLE"
      );
    }
    return {
      orderItemIndex,
      product,
      productId: String(product._id),
      variantId,
      quantity: item.quantity,
    };
  });
};

const loadCheckoutContext = async (
  userId,
  rawRequest,
  { session = null } = {}
) => {
  const request = normalizeRequest(rawRequest);
  if (!mongoose.Types.ObjectId.isValid(String(userId))) {
    throw new ShippingError(
      "Authenticated customer is invalid.",
      401,
      "SHIPPING_CUSTOMER_INVALID"
    );
  }
  let addressQuery = Address.findOne({
    _id: request.addressId,
    user: userId,
  }).lean();
  if (session) {
    addressQuery = addressQuery.session(session);
  }
  // MongoDB sessions cannot execute operations concurrently. Address and cart
  // reads can participate in the active checkout transaction, but they must
  // be awaited sequentially to avoid ConflictingOperationInProgress.
  const address = await addressQuery;
  const items = await getCheckoutItems(userId, request, session);
  if (!address) {
    throw new ShippingError(
      "The selected delivery address was not found.",
      404,
      "SHIPPING_ADDRESS_NOT_FOUND"
    );
  }

  const { inventoryRows, warehouses } = await loadWarehouseInventory(
    items,
    session
  );

  return {
    request,
    destination: getAddressSnapshot(address),
    items,
    inventoryRows,
    warehouses,
  };
};

const loadWarehouseInventory = async (items, session = null) => {
  const warehouseProductIds = items
    .filter((item) => item.product.inventoryMode === "warehouse")
    .map((item) => item.product._id);
  let inventoryQuery = warehouseProductIds.length
    ? Inventory.find({
        product: { $in: warehouseProductIds },
        isActive: true,
      }).lean()
    : null;
  if (inventoryQuery && session) {
    inventoryQuery = inventoryQuery.session(session);
  }
  const inventoryRows = inventoryQuery ? await inventoryQuery : [];
  const warehouseIds = [...new Set(inventoryRows.map((row) => String(row.warehouse)))];
  let warehouseQuery = warehouseIds.length
    ? Warehouse.find({ _id: { $in: warehouseIds } }).lean()
    : null;
  if (warehouseQuery && session) {
    warehouseQuery = warehouseQuery.session(session);
  }
  const warehouses = warehouseQuery ? await warehouseQuery : [];
  return { inventoryRows, warehouses };
};

const loadPinTransitContext = async (userId, selection) => {
  let request;
  if (selection?.mode === "cart") {
    if (!isObjectId(userId)) {
      throw new ShippingError(
        "Authentication is required to estimate transit for a cart.",
        401,
        "SHIPPING_CUSTOMER_INVALID"
      );
    }
    request = { mode: "cart" };
  } else {
    request = {
      mode: "buyNow",
      productId: selection.productId,
      variantId: selection.variantId || null,
      quantity: selection.quantity,
    };
  }
  const items = await getCheckoutItems(userId, request);
  const { inventoryRows, warehouses } = await loadWarehouseInventory(items);
  return { items, inventoryRows, warehouses };
};

const loadActivePackagingProfiles = async (warehouseIds, session = null) => {
  if (warehouseIds.length === 0) return [];
  let query = ShippingPackagingProfile.find({
    warehouseIds: { $in: warehouseIds },
    isActive: true,
  }).lean();
  if (session) query = query.session(session);
  return query;
};

const buildSafePackagePlan = (
  allocations,
  config,
  profiles,
  selectedProfileId = null
) => {
  const consolidated = buildConsolidatedPackagePlan({
    allocations,
    profiles,
    config,
    selectedProfileId,
  });
  if (consolidated.ready) {
      const packages = consolidated.packages.map((packageItem) => {
        const contents = packageItem.contents.map((content) => ({
          ...content,
          productId: String(content.productId),
          variantId: content.variantId
            ? String(content.variantId)
            : null,
        }));
        const firstContent = contents[0];
        if (!firstContent) {
          throw new ShippingError(
            "The verified package planner returned an empty parcel.",
            500,
            "SHIPPING_PACKAGE_PLAN_INVALID"
          );
        }
        return {
          packageNumber: packageItem.packageNumber,
          orderItemIndex: firstContent.orderItemIndex,
          productId: firstContent.productId,
          variantId: firstContent.variantId,
          warehouseId: packageItem.warehouseId,
          warehouseName: packageItem.warehouseName,
          warehouseCode: packageItem.warehouseCode,
          quantity: contents.reduce(
            (total, content) => total + content.quantity,
            0
          ),
          shippingChargeType: packageItem.shippingChargeType,
          actualWeightKg: packageItem.actualWeightKg,
          volumetricWeightKg: packageItem.volumetricWeightKg,
          chargeableWeightKg: packageItem.chargeableWeightKg,
          lengthCm: packageItem.lengthCm,
          widthCm: packageItem.widthCm,
          heightCm: packageItem.heightCm,
          volumeCm3: packageItem.volumeCm3,
          contents,
          packagingProfileSnapshot: packageItem.packagingProfileSnapshot,
          placements: packageItem.placements,
          internalDimensionsCm: packageItem.internalDimensionsCm,
          occupiedProductVolumeCm3: packageItem.occupiedProductVolumeCm3,
          spaceUtilizationPercent: packageItem.spaceUtilizationPercent,
          packingStrategy: packageItem.packingStrategy,
        };

      });
      return {
        packingPlanVersion: 3,
        packingMethod: consolidated.packingMethod,
        packingNote: consolidated.packingNote,
        packages,
      };
  }
  const blocker = consolidated.blockers[0];
  throw new ShippingError(
    blocker?.message ||
      "No physically verified and compatible packaging arrangement is available.",
    422,
    blocker?.code || "NO_COMPATIBLE_PACKAGING_PROFILE"
  );
};

const getPhysicalPlanKey = (plan) =>
  JSON.stringify({
    packingMethod: plan.packingMethod,
    packages: plan.packages.map(
      ({ packagingProfileSnapshot, placements, ...packageItem }) => ({
        ...packageItem,
        packagingProfileSnapshot: undefined,
        placements: undefined,
      })
    ),
  });

const prepareShippingInput = (
  context,
  config,
  { allocations: providedAllocations, profiles: providedProfiles } = {}
) => {
  const allocations =
    providedAllocations ||
    buildWarehouseAllocationPreview({
      items: context.items,
      inventoryRows: context.inventoryRows,
      warehouses: context.warehouses,
    });
  const profiles = Array.isArray(providedProfiles)
  ? providedProfiles
  : Array.isArray(context.packagingProfiles)
    ? context.packagingProfiles
    : [];
  const resolvedAllocations = allocations.map((allocation) => {
    const variant =
      allocation.variant ||
      allocation.product?.variants?.find?.(
        (candidate) =>
          String(candidate._id) === String(allocation.variantId)
      ) ||
      null;
    const effective = resolveEffectivePackagingConfiguration({
      product: allocation.product,
      variant,
      profiles,
    });
    return {
      ...allocation,
      packagingConfigurationResolved: true,
      packagingProfileId: effective.explicitProfileId,
    };
  });
  const chargeTypeByAllocation = new Map(
    resolvedAllocations.map((allocation) => [
      `${allocation.orderItemIndex}:${allocation.productId}:${allocation.variantId || ""}:${allocation.warehouseId}`,
      allocation.product?.shippingChargeType === "charge"
        ? "charge"
        : "free",
    ])
  );
  const reconcileShippingChargeTypes = (plan) => {
    for (const packageItem of plan.packages) {
        if (Array.isArray(packageItem.contents) && packageItem.contents.length) {
          const chargeTypes = new Set(
            packageItem.contents.map((content) =>
              chargeTypeByAllocation.get(
                `${content.orderItemIndex}:${content.productId}:${content.variantId || ""}:${packageItem.warehouseId}`
              )
            )
          );
          if (chargeTypes.size !== 1 || chargeTypes.has(undefined)) {
            throw new ShippingError(
              "Package contents do not reconcile to a single shipping policy.",
              409,
              "SHIPPING_PACKAGE_PLAN_INVALID"
            );
          }
          packageItem.shippingChargeType = [...chargeTypes][0];
          continue;
        }
        const allocationKey = `${packageItem.orderItemIndex}:${packageItem.productId}:${packageItem.variantId || ""}:${packageItem.warehouseId}`;
        const shippingChargeType = chargeTypeByAllocation.get(allocationKey);
        if (!shippingChargeType) {
          throw new ShippingError(
            "The package plan does not match a quoted warehouse allocation.",
            409,
            "SHIPPING_PACKAGE_PLAN_INVALID"
          );
        }
        packageItem.shippingChargeType = shippingChargeType;
    }
    return plan;
  };
  const packagePlan = reconcileShippingChargeTypes(
    buildSafePackagePlan(resolvedAllocations, config, profiles)
  );
  const packagePlanCandidates = [packagePlan];
  const candidateKeys = new Set([getPhysicalPlanKey(packagePlan)]);
  const initialProfileIds = new Set(
    packagePlan.packages
      .map(
        (packageItem) =>
          packageItem.packagingProfileSnapshot?.profileId
      )
      .filter(Boolean)
      .map(String)
  );
  const verifiedProfiles = profiles.filter(
    (profile) =>
        profile?.isActive === true && isPackagingProfileVerified(profile)
  );
  const profileCandidateKeys = new Set();
  for (const profile of verifiedProfiles) {
    const profileId = String(profile._id || profile.id || "");
    if (!profileId) continue;
    if (initialProfileIds.has(profileId)) continue;
    const profileCandidateKey =
      buildPackagingProfileFingerprint(profile);
    if (profileCandidateKeys.has(profileCandidateKey)) continue;
    profileCandidateKeys.add(profileCandidateKey);
    try {
        const candidate = reconcileShippingChargeTypes(
          buildSafePackagePlan(resolvedAllocations, config, profiles, profileId)
        );
        const key = getPhysicalPlanKey(candidate);
        if (!candidateKeys.has(key)) {
          candidateKeys.add(key);
          packagePlanCandidates.push(candidate);
        }
    } catch (error) {
        if (
          error instanceof ShippingError &&
          [
            "NO_COMPATIBLE_PACKAGING_PROFILE",
            "PACKAGING_PROFILE_UNVERIFIED_OR_INCOMPATIBLE",
            "CARRIER_DIMENSION_LIMIT",
            "CARRIER_WEIGHT_LIMIT",
            "PROFILE_PAYLOAD_LIMIT",
            "SINGLE_ITEM_NOT_ALLOWED",
            "NO_GEOMETRIC_FIT",
            "STACKING_RESTRICTION",
            "PACKAGE_LIMIT",
            "MAX_PACKAGES_PER_SHIPMENT",
            "COMPUTATION_LIMIT",
          ].includes(error.code)
        ) {
          continue;
        }
        throw error;
    }
  }
  const fingerprintInput = {
    customerId: String(context.userId || ""),
    request: context.request,
    destination: context.destination,
    items: context.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      inventoryMode: item.product.inventoryMode,
      shippingRequired: item.product.shippingRequired !== false,
      isDigital: item.product.isDigital === true,
      ...(() => {
        const resolved = resolveVariantShippingMeasurements(
          item.product,
          item.variantId
        );
        const policy = getEffectivePackingPolicy(
          item.product,
          resolved.variant
        );
        return {
            packagingType: item.product.packagingType ?? null,
          packingPolicy: policy
            ? {
                fingerprint: isPackingPolicyVerified(policy, {
                  weight: resolved.weight,
                  length: resolved.length,
                  width: resolved.width,
                  height: resolved.height,
                })
                  ? buildPackingPolicyFingerprint({
                      policy,
                      measurements: {
                        weight: resolved.weight,
                        length: resolved.length,
                        width: resolved.width,
                        height: resolved.height,
                      },
                    })
                  : null,
                consolidationMode: policy.consolidationMode,
                compatibilityClass: policy.compatibilityClass,
                rotationPolicy: policy.rotationPolicy,
                stackingAllowed: policy.stackingAllowed,
                maxStackLoadKg: policy.maxStackLoadKg,
              }
            : null,
          packagingProfileId: item.product.packagingProfileId
            ? String(item.product.packagingProfileId)
            : null,
          packagingProfileOverride:
            resolved.variant?.packagingProfileOverride === true,
          variantPackagingProfileId:
            resolved.variant?.packagingProfileId
              ? String(resolved.variant.packagingProfileId)
              : null,
        };
      })(),
      ...(() => {
        const resolved = resolveVariantShippingMeasurements(
          item.product,
          item.variantId
        );
        return {
          weight: resolved.weight,
          length: resolved.length,
          width: resolved.width,
          height: resolved.height,
          usedVariantMeasurements: resolved.usedVariantMeasurements,
        };
      })(),
      shippingChargeType:
        item.product.isDigital === true
          ? "free"
          : item.product.shippingChargeType === "charge"
            ? "charge"
            : "free",
    })),
    allocations: resolvedAllocations.map((allocation) => ({
      orderItemIndex: allocation.orderItemIndex,
      productId: allocation.productId,
      variantId: allocation.variantId,
      warehouseId: allocation.warehouseId,
      quantity: allocation.quantity,
      warehouseCode: allocation.warehouseCode,
      postalCode: allocation.warehouseSnapshot.postalCode,
      city: allocation.warehouseSnapshot.city,
      state: allocation.warehouseSnapshot.state,
      country: allocation.warehouseSnapshot.country,
    })),
    packagingProfiles: profiles.map((profile) => ({
      profileId: String(profile._id || profile.id || ""),
      revision: Number(profile.revision),
      verifiedRevision: Number(profile.verifiedRevision),
      isActive: profile.isActive === true,
      isDefault: profile.isDefault === true,
      verificationFingerprint: profile.verificationFingerprint || null,
      geometry: profile.geometry || "rigid",
      flexibleBagConstraints: profile.flexibleBagConstraints || null,
      internalDimensionsCm: profile.internalDimensionsCm,
      externalDimensionsCm: profile.externalDimensionsCm,
      emptyPackagingWeightKg: profile.emptyPackagingWeightKg,
      maxPayloadWeightKg: profile.maxPayloadWeightKg,
      warehouseIds: (profile.warehouseIds || []).map(String).sort(),
      compatiblePackingClasses: (profile.compatiblePackingClasses || []).map(String).sort(),
      rotationPolicy: profile.rotationPolicy,
      stackingAllowed: profile.stackingAllowed === true,
      allowSingleItemPacking: profile.allowSingleItemPacking !== false,
    })),
    packageConfiguration: {
      maxPackageWeightKg: config.maxPackageWeightKg,
      maxPackageLengthCm: config.maxPackageLengthCm,
      maxPackageWidthCm: config.maxPackageWidthCm,
      maxPackageHeightCm: config.maxPackageHeightCm,
      volumetricDivisorCm3PerKg: config.volumetricDivisorCm3PerKg,
      packagingWeightOverheadKg: config.packagingWeightOverheadKg,
      dimensionOverheadCm: config.dimensionOverheadCm,
      maxPackagesPerShipment: config.maxPackagesPerShipment,
    },
    packagePlan,
  };
  const inputFingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify(fingerprintInput))
    .digest("hex");
  return {
    allocations: resolvedAllocations,
    packagePlan,
    packagePlanCandidates,
    inputFingerprint,
  };
};

const prepareServiceabilityInput = (context) => {
  const allocations = buildWarehouseAllocationPreview({
    items: context.items,
    inventoryRows: context.inventoryRows,
    warehouses: context.warehouses,
  });
  const fingerprintInput = {
    customerId: String(context.userId || ""),
    request: context.request,
    destination: context.destination,
    items: context.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      inventoryMode: item.product.inventoryMode,
      shippingRequired: item.product.shippingRequired !== false,
      isDigital: item.product.isDigital === true,
      ...(() => {
        const resolved = resolveVariantShippingMeasurements(
          item.product,
          item.variantId
        );
        return {
          weight: resolved.weight,
          length: resolved.length,
          width: resolved.width,
          height: resolved.height,
          usedVariantMeasurements: resolved.usedVariantMeasurements,
        };
      })(),
      shippingChargeType:
        item.product.isDigital === true
          ? "free"
          : item.product.shippingChargeType === "charge"
            ? "charge"
            : "free",
    })),
    allocations: allocations.map((allocation) => ({
      orderItemIndex: allocation.orderItemIndex,
      productId: allocation.productId,
      variantId: allocation.variantId,
      warehouseId: allocation.warehouseId,
      quantity: allocation.quantity,
    })),
  };
  const inputFingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify(fingerprintInput))
    .digest("hex");
  return { allocations, inputFingerprint };
};

const groupAllocationsByWarehouse = (allocations) => {
  const groups = new Map();
  for (const allocation of allocations) {
    if (!groups.has(allocation.warehouseId)) {
      groups.set(allocation.warehouseId, {
        warehouse: allocation.warehouseSnapshot,
        packages: [],
      });
    }
  }
  return [...groups.values()];
};

const groupPackagesByWarehouse = (packages, allocations) => {
  const allocationByWarehouse = new Map(
    allocations.map((allocation) => [
      allocation.warehouseId,
      allocation.warehouseSnapshot,
    ])
  );
  const groups = new Map();
  for (const packageItem of packages) {
    const warehouseId = packageItem.warehouseId;
    if (!groups.has(warehouseId)) {
      groups.set(warehouseId, {
        warehouse: allocationByWarehouse.get(warehouseId),
        packages: [],
      });
    }
    groups.get(warehouseId).packages.push(packageItem);
  }
  return [...groups.values()];
};

const buildAllocationPreview = (allocations) =>
  allocations.map((allocation) => ({
    orderItemIndex: allocation.orderItemIndex,
    productId: allocation.productId,
    variantId: allocation.variantId,
    warehouseId: allocation.warehouseId,
    warehouseName: allocation.warehouseName,
    warehouseCode: allocation.warehouseCode,
    quantity: allocation.quantity,
  }));

const getProviderRequest = (
  group,
  destination,
  volumetricDivisorCm3PerKg = null
) => ({
  origin: {
    postalCode: group.warehouse.postalCode,
    city: group.warehouse.city,
    state: group.warehouse.state,
    country: group.warehouse.country,
  },
  destination: {
    postalCode: destination.postalCode,
    country: destination.country,
  },
  shippingMode: "S",
  shipmentStatus: "Delivered",
  paymentMode: "prepaid",
  volumetricDivisorCm3PerKg,
  packages: group.packages.map((packageItem) => ({
    actualWeightKg: packageItem.actualWeightKg,
    volumetricWeightKg: packageItem.volumetricWeightKg,
    chargeableWeightKg: packageItem.chargeableWeightKg,
    lengthCm: packageItem.lengthCm,
    widthCm: packageItem.widthCm,
    heightCm: packageItem.heightCm,
    quantity: packageItem.quantity,
  })),
});

const checkProviderServiceability = async (
  providers,
  groups,
  destination
) => {
  if (groups.length === 0) {
    return {
      serviceable: true,
      providers: [],
      shippingRequired: false,
    };
  }

  const providerResults = await Promise.all(
    providers.map(async (provider) => {
      assertProviderContract(provider);
      const results = await Promise.all(
        groups.map((group) =>
          provider.serviceability(
            getProviderRequest(group, destination)
          )
        )
      );
      const failed = results.find((result) => !result.serviceable);
      const checks = results.map((result) => ({
        ...result,
        provider: result.provider || provider.id,
      }));
      const providerResult = {
        providerId: provider.id,
        provider: provider.id,
        serviceable: !failed,
        reason: failed?.reason || null,
        checks,
      };
      if (checks.length === 1) {
        Object.assign(providerResult, checks[0]);
        providerResult.providerId = provider.id;
        providerResult.serviceable = !failed;
        providerResult.reason = failed?.reason || null;
        providerResult.checks = checks;
      }
      return providerResult;
    })
  );
  return {
    shippingRequired: true,
    serviceable: providerResults.some((result) => result.serviceable),
    providers: providerResults,
  };
};

const mapWithConcurrency = async (values, concurrency, mapper) => {
  const results = new Array(values.length);
  let nextIndex = 0;
  let firstError = null;
  const workerCount = Math.min(concurrency, values.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (!firstError) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= values.length) return;
        try {
          results[index] = await mapper(values[index], index);
        } catch (error) {
          firstError = error;
        }
      }
    })
  );
  if (firstError) throw firstError;
  return results;
};

const getProviderRates = async (
  providers,
  groups,
  destination,
  volumetricDivisorCm3PerKg,
  providerRequestCache = null
) => {
  if (groups.length === 0) {
    return [];
  }
  return Promise.all(
    providers.map(async (provider) => {
      assertProviderContract(provider);
      try {
        const serviceabilityResults = await mapWithConcurrency(
          groups,
          5,
          (group) => {
            const request = getProviderRequest(group, destination);
            const key = `${provider.id}:serviceability:${JSON.stringify(request)}`;
            if (providerRequestCache) {
              let promise = providerRequestCache.get(key);
              if (!promise) {
                promise = provider.serviceability(request);
                providerRequestCache.set(key, promise);
              }
              return promise;
            }
            return provider.serviceability(request);
          }
        );
        const failed = serviceabilityResults.find(
          (result) => !result.serviceable
        );
        if (failed) {
          return {
            providerId: provider.id,
            serviceable: false,
            reason:
              failed.reason ||
              "Not serviceable for every warehouse origin.",
          };
        }

        const packageRequests = groups.flatMap((group) =>
          group.packages.map((packageItem) => ({
            group,
            packageItem,
          }))
        );
        if (packageRequests.length > 100) {
          throw new ShippingError(
            "This cart exceeds the maximum number of independently rated packages. Reduce the quantities and try again.",
            422,
            "SHIPPING_PACKAGE_COUNT_EXCEEDED"
          );
        }
        const rates = await mapWithConcurrency(
          packageRequests,
          5,
          ({ group, packageItem }) => {
            const request = getProviderRequest(
              { ...group, packages: [packageItem] },
              destination,
              volumetricDivisorCm3PerKg
            );
            const key = `${provider.id}:rate:${JSON.stringify(request)}`;
            if (providerRequestCache) {
              let promise = providerRequestCache.get(key);
              if (!promise) {
                promise = provider.rateEstimate(request);
                providerRequestCache.set(key, promise);
              }
              return promise;
            }
            return provider.rateEstimate(request);
          }
        );
        const normalizedRates = rates.map((rate, index) => {
          const { group, packageItem } = packageRequests[index];
          const currency =
            typeof rate?.currency === "string"
              ? rate.currency.trim().toUpperCase()
              : "";
          const estimatedCostPaise = toShippingPaise(
            rate?.estimatedCost,
            {
              code: "SHIPPING_PROVIDER_RESPONSE_INVALID",
              statusCode: 502,
              message:
                "The shipping provider returned an invalid rate estimate.",
            }
          );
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
            packageNumber: packageItem.packageNumber,
            warehouseId: group.warehouse.warehouseId,
            shippingChargeType: packageItem.shippingChargeType,
            estimatedCostPaise,
            currency,
            estimatedDeliveryDays: rate.estimatedDeliveryDays ?? null,
            historicalPerformance:
              rate.historicalPerformance ?? null,
            customerShippingChargePaise:
              packageItem.shippingChargeType === "charge"
                ? estimatedCostPaise
                : 0,
            providerId: provider.id,
          };
        });
        const currencies = new Set(
          normalizedRates.map((rate) => rate.currency)
        );
        if (currencies.size !== 1) {
          throw new ShippingError(
            "A provider returned inconsistent currencies for the package estimates.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        const estimatedTatDays = await Promise.all(
          groups.map(async (group) => {
            if (typeof provider.expectedTat !== "function") return null;
            try {
              const estimate = await provider.expectedTat({
                origin: {
                  postalCode: group.warehouse.postalCode,
                },
                destination: {
                  postalCode: destination.postalCode,
                },
                transportMode: "S",
              });
              return Number.isFinite(estimate?.tatDays) &&
                estimate.tatDays > 0
                ? estimate.tatDays
                : null;
            } catch (error) {
              console.warn("[shipping-rate-tat-estimate]", {
                provider: provider.id,
                code:
                  error?.code || "SHIPPING_PROVIDER_UNAVAILABLE",
              });
              return null;
            }
          })
        );
        const deliveryDays = [
          ...normalizedRates.map((rate) => rate.estimatedDeliveryDays),
          ...estimatedTatDays,
        ]
          .filter(Number.isFinite);
        const performanceRates = normalizedRates.filter((rate) =>
          Number.isFinite(rate.historicalPerformance)
        );
        const historicalPerformance = performanceRates.length
          ? performanceRates.reduce(
              (sum, rate) => sum + rate.historicalPerformance,
              0
            ) / performanceRates.length
          : null;
        const estimatedCostPaise = normalizedRates.reduce(
          (sum, rate) => sum + rate.estimatedCostPaise,
          0
        );
        const customerShippingChargePaise =
          normalizedRates.reduce(
            (sum, rate) =>
              sum + rate.customerShippingChargePaise,
            0
          );
        if (!Number.isSafeInteger(estimatedCostPaise)) {
          throw new ShippingError(
            "The shipping provider returned an unsupported total rate.",
            502,
            "SHIPPING_PROVIDER_RESPONSE_INVALID"
          );
        }
        return {
          providerId: provider.id,
          serviceable: true,
          estimatedCost: fromShippingPaise(estimatedCostPaise),
          currency: normalizedRates[0].currency,
          customerShippingCharge: fromShippingPaise(
            customerShippingChargePaise
          ),
          customerShippingChargePaise,
          packageRateEstimates: normalizedRates,
          estimatedDeliveryDays: deliveryDays.length
            ? Math.max(...deliveryDays)
            : null,
          historicalPerformance,
        };
      } catch (error) {
        if (error instanceof ShippingError) {
          throw error;
        }
        throw new ShippingError(
          "The shipping provider could not return a usable rate.",
          503,
          "SHIPPING_PROVIDER_UNAVAILABLE",
          { providerId: provider.id }
        );
      }
    })
  );
};

const assertShippingQuoteFresh = (quote, expectedFingerprint, now = new Date()) => {
  if (new Date(quote.expiresAt).getTime() <= now.getTime()) {
    throw new ShippingError(
      "The shipping quote has expired.",
      410,
      "SHIPPING_QUOTE_EXPIRED"
    );
  }
  if (quote.inputFingerprint !== expectedFingerprint) {
    throw new ShippingError(
      "The shipping quote inputs have changed and must be quoted again.",
      409,
      "SHIPPING_QUOTE_FINGERPRINT_MISMATCH"
    );
  }
};

const isValidDelhiveryCheck = (check, pinCode) =>
  check?.serviceable === true &&
  String(check.pinCode || "") === pinCode &&
  check.prepaidSupported === true &&
  check.pickupSupported === true &&
  check.outOfDeliveryArea === false;

const isValidDelhiveryResult = (providerResult, pinCode) =>
  providerResult?.providerId === "delhivery" &&
  providerResult.serviceable === true &&
  Array.isArray(providerResult.checks) &&
  providerResult.checks.length > 0 &&
  providerResult.checks.every((check) =>
    isValidDelhiveryCheck(check, pinCode)
  );

const sanitizeDelhiveryResult = (providerResult) => ({
  providerId: "delhivery",
  provider: "delhivery",
  serviceable: true,
  reason: null,
  checks: providerResult.checks.map((check) => ({
    serviceable: true,
    reason: null,
    provider: "delhivery",
    pinCode: String(check.pinCode),
    city: check.city || null,
    district: check.district || null,
    state: check.state || null,
    prepaidSupported: true,
    codSupported: check.codSupported === true,
    pickupSupported: true,
    outOfDeliveryArea: false,
    metadata: {
      ...(Number.isSafeInteger(check.metadata?.deliveryCodeCount)
        ? { deliveryCodeCount: check.metadata.deliveryCodeCount }
        : {}),
      ...(Number.isSafeInteger(check.metadata?.centerCount)
        ? { centerCount: check.metadata.centerCount }
        : {}),
    },
  })),
});

const executeEvidenceQuery = (query, { session = null, lean = false } = {}) => {
  let nextQuery = query;
  if (session && typeof nextQuery?.session === "function") {
    nextQuery = nextQuery.session(session);
  }
  if (lean && typeof nextQuery?.lean === "function") {
    nextQuery = nextQuery.lean();
  }
  return nextQuery;
};

const createShippingService = ({
  providers = [createDelhiveryAdapter()],
  contextLoader = loadCheckoutContext,
  transitContextLoader = loadPinTransitContext,
  quoteStore = ShippingQuote,
  serviceabilityEvidenceStore = ShippingServiceabilityEvidence,
  configLoader = getShippingConfig,
  evidenceTtlLoader = getServiceabilityEvidenceTtlMinutes,
  checkoutEnabled = isShippingCheckoutEnabled,
  packagingProfileLoader = null,
  now = () => new Date(),
} = {}) => {
  const prepareContext = async (
    userId,
    request,
    { session = null, context: suppliedContext = null } = {}
  ) => {
    const config = configLoader();
    const context =
      suppliedContext ||
      await contextLoader(userId, request, { session });
    context.userId = userId;
    const allocations = buildWarehouseAllocationPreview({
      items: context.items,
      inventoryRows: context.inventoryRows,
      warehouses: context.warehouses,
    });
    const profileWarehouseIds = [
      ...new Set(allocations.map((allocation) => allocation.warehouseId)),
    ];
    let profiles;
    if (Array.isArray(context.packagingProfiles)) {
      profiles = context.packagingProfiles;
    } else if (
      packagingProfileLoader ||
      contextLoader === loadCheckoutContext
    ) {
      profiles = await (
        packagingProfileLoader || loadActivePackagingProfiles
      )(profileWarehouseIds, session);
    } else {
      profiles = [];
    }
    return {
      context,
      config,
      ...prepareShippingInput(context, config, {
        allocations,
        profiles,
      }),
    };
  };

  return {
    async checkPinCodeServiceability(rawPinCode) {
      const pinCode = normalizeIndianPinCode(rawPinCode);
      const provider = providers.find(
        (candidate) => candidate?.id === "delhivery"
      );
      if (
        !provider ||
        typeof provider.getCapabilities !== "function" ||
        provider.getCapabilities().serviceability !== true
      ) {
        throw new ShippingError(
          "Delhivery PIN code serviceability is not configured.",
          503,
          "SHIPPING_SERVICEABILITY_UNAVAILABLE"
        );
      }
      const result = await provider.serviceability({
        destination: { postalCode: pinCode },
      });
      return {
        providerId: provider.id,
        ...result,
      };
    },
    async checkPinCodeTransitEstimate(rawPinCode, selection, userId = null) {
      const pinCode = normalizeIndianPinCode(rawPinCode);
      const provider = providers.find(
        (candidate) => candidate?.id === "delhivery"
      );
      if (
        !provider ||
        typeof provider.getCapabilities !== "function" ||
        typeof provider.serviceability !== "function"
      ) {
        return {
          providerId: "delhivery",
          pinCode,
          status: "unavailable",
          reason: "serviceability_unavailable",
          estimates: [],
        };
      }

      const serviceability = await provider.serviceability({
        destination: { postalCode: pinCode },
      });
      if (
        serviceability?.serviceable !== true ||
        serviceability?.prepaidSupported !== true
      ) {
        return {
          providerId: provider.id,
          pinCode,
          status: "unavailable",
          reason: "serviceability_unavailable",
          estimates: [],
        };
      }

      const capabilities = provider.getCapabilities();
      const transportMode = "S";
      if (
        capabilities?.expectedTat !== true ||
        !Array.isArray(capabilities.expectedTatModes) ||
        !capabilities.expectedTatModes.includes(transportMode) ||
        typeof provider.expectedTat !== "function"
      ) {
        return {
          providerId: provider.id,
          pinCode,
          status: "unavailable",
          reason: "shipping_mode_unavailable",
          estimates: [],
        };
      }

      let context;
      try {
        context = await transitContextLoader(userId, selection);
      } catch (error) {
        if (
          error instanceof ShippingError &&
          [
            "SHIPPING_ORIGIN_UNAVAILABLE",
            "SHIPPING_INVENTORY_UNAVAILABLE",
            "SHIPPING_CART_EMPTY",
          ].includes(error.code)
        ) {
          return {
            providerId: provider.id,
            pinCode,
            status: "unavailable",
            reason: "warehouse_origin_unavailable",
            estimates: [],
          };
        }
        throw error;
      }

      if (
        context.items.every(
          (item) =>
            item.product.isDigital === true ||
            item.product.shippingRequired === false
        )
      ) {
        return {
          providerId: provider.id,
          pinCode,
          status: "unavailable",
          reason: "no_physical_shipment",
          estimates: [],
        };
      }

      let allocations;
      try {
        allocations = buildWarehouseAllocationPreview(context);
      } catch (error) {
        if (
          error instanceof ShippingError &&
          [
            "SHIPPING_ORIGIN_UNAVAILABLE",
            "SHIPPING_INVENTORY_UNAVAILABLE",
          ].includes(error.code)
        ) {
          return {
            providerId: provider.id,
            pinCode,
            status: "unavailable",
            reason: "warehouse_origin_unavailable",
            estimates: [],
          };
        }
        throw error;
      }

      const groups = groupAllocationsByWarehouse(allocations);
      if (groups.length === 0) {
        return {
          providerId: provider.id,
          pinCode,
          status: "unavailable",
          reason: "warehouse_origin_unavailable",
          estimates: [],
        };
      }

      const estimates = await Promise.all(
        groups.map(async ({ warehouse }, index) => {
          const base = {
            warehouseId: `location-${index + 1}`,
            warehouseName: `Fulfilment location ${index + 1}`,
          };
          let originPin;
          try {
            originPin = normalizeAddressPinCode(warehouse);
          } catch (error) {
            if (error?.code !== "SHIPPING_PIN_INVALID") {
              throw error;
            }
            return {
              ...base,
              status: "unavailable",
              reason: "warehouse_origin_unavailable",
            };
          }

          try {
            const result = await provider.expectedTat({
              origin: {
                postalCode: originPin,
                city: warehouse.city,
                state: warehouse.state,
                country: warehouse.country,
              },
              destination: { postalCode: pinCode, country: "India" },
              transportMode,
            });
            if (!Number.isFinite(result?.tatDays) || result.tatDays <= 0) {
              return {
                ...base,
                status: "unavailable",
                reason: "provider_response_invalid",
              };
            }
            return {
              ...base,
              status: "available",
              transportMode,
              shippingMethod: "Surface",
              tatDays: result.tatDays,
            };
          } catch (error) {
            console.warn("[shipping-transit-estimate]", {
              provider: provider.id,
              warehouseId: base.warehouseId,
              code: error?.code || "SHIPPING_PROVIDER_UNAVAILABLE",
            });
            return {
              ...base,
              status: "unavailable",
              reason:
                error?.code === "SHIPPING_PROVIDER_RATE_LIMITED"
                  ? "rate_limited"
                  : error?.code === "SHIPPING_PROVIDER_RESPONSE_INVALID"
                    ? "provider_response_invalid"
                    : "provider_unavailable",
            };
          }
        })
      );
      const available = estimates.some(
        (estimate) => estimate.status === "available"
      );
      const reason = available
        ? null
        : estimates.every(
              (estimate) =>
                estimate.reason === "warehouse_origin_unavailable"
            )
          ? "warehouse_origin_unavailable"
          : estimates.some((estimate) => estimate.reason === "rate_limited")
            ? "rate_limited"
            : estimates.some(
                  (estimate) =>
                    estimate.reason === "provider_response_invalid"
                )
              ? "provider_response_invalid"
              : "provider_unavailable";
      return {
        providerId: provider.id,
        pinCode,
        status: available ? "available" : "unavailable",
        reason,
        estimates,
      };
    },
    async checkServiceability(userId, request) {
      const normalizedRequest = normalizeRequest(request);
      const context = await contextLoader(userId, normalizedRequest);
      context.userId = userId;
      if (
        context.items.every(
          (item) =>
            item.product.isDigital === true ||
            item.product.shippingRequired === false
        )
      ) {
        return {
          serviceable: true,
          providers: [],
          shippingRequired: false,
          allocationPreview: [],
          packagePlan: DIGITAL_ONLY_PACKAGE_PLAN,
          reservationCreated: false,
        };
      }
      const serviceabilityInput = prepareServiceabilityInput(context);
      const groups = groupAllocationsByWarehouse(
        serviceabilityInput.allocations
      );
      if (groups.length === 0) {
        throw new ShippingError(
          "A physical-product checkout has no valid warehouse package allocation.",
          422,
          "SHIPPING_ORIGIN_UNAVAILABLE"
        );
      }

      const pinCode = normalizeAddressPinCode(context.destination);
      let delhiveryEnvironment = null;
      try {
        delhiveryEnvironment =
          getDelhiveryRuntimeConfig().environment;
      } catch {
        delhiveryEnvironment = "not_configured";
      }
      console.info("[shipping-provider]", {
        addressId: context.request.addressId,
        mode: context.request.mode,
        normalizedPinCode: pinCode,
        provider: "delhivery",
        environment: delhiveryEnvironment,
      });
      const addressFingerprint = fingerprintAddress(
        context.destination
      );
      const orderItemsFingerprint = fingerprintOrderItems(
        context.items
      );
      const evidenceQuery = serviceabilityEvidenceStore.findOne({
        user: userId,
        addressId: context.request.addressId,
        pinCode,
        addressFingerprint,
        orderItemsFingerprint,
        inputFingerprint: serviceabilityInput.inputFingerprint,
        status: "verified",
        expiresAt: { $gt: now() },
      });
      const cachedEvidence = await executeEvidenceQuery(
        evidenceQuery,
        { lean: true }
      );
      let result = cachedEvidence?.serviceabilityResult;
      let evidence = cachedEvidence || null;

      if (!result) {
        result = await checkProviderServiceability(
          providers,
          groups,
          {
            ...context.destination,
            postalCode: pinCode,
          }
        );
        const delhiveryResult = result.providers.find(
          (provider) => provider.providerId === "delhivery"
        );
        result.serviceable = isValidDelhiveryResult(
          delhiveryResult,
          pinCode
        );
        if (!delhiveryResult) {
          result.reason =
            "Delhivery serviceability could not be verified.";
        }

        if (result.serviceable) {
          const verifiedAt = now();
          const evidenceTtlMinutes = evidenceTtlLoader();
          const expiresAt = new Date(
            verifiedAt.getTime() + evidenceTtlMinutes * 60 * 1000
          );
          evidence = await serviceabilityEvidenceStore.create({
            user: userId,
            addressId: context.request.addressId,
            pinCode,
            addressFingerprint,
            orderItemsFingerprint,
            inputFingerprint: serviceabilityInput.inputFingerprint,
            serviceabilityResult: {
              serviceable: true,
              shippingRequired: true,
              providers: [sanitizeDelhiveryResult(delhiveryResult)],
            },
            status: "verified",
            verifiedAt,
            expiresAt,
          });
        }
      }

      return {
        ...result,
        ...(evidence
          ? {
              serviceabilityEvidenceId: String(evidence._id),
              serviceabilityEvidenceExpiresAt: evidence.expiresAt,
            }
          : {}),
        allocationPreview: buildAllocationPreview(
          serviceabilityInput.allocations
        ),
        packagePlan: {
          packingMethod: "unplanned_pin_serviceability",
          packingNote: "Package plan is loaded only for quote and shipment operations.",
          packages: [],
        },
        reservationCreated: false,
      };
    },

    async validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session } = {}
    ) {
      if (!session) {
        throw new Error(
          "A MongoDB session is required to validate serviceability evidence."
        );
      }
      if (!isObjectId(String(evidenceId))) {
        throw new ShippingError(
          "A current delivery verification is required.",
          400,
          "SHIPPING_SERVICEABILITY_EVIDENCE_REQUIRED"
        );
      }

      const normalizedRequest = normalizeRequest(request);
      const context = await contextLoader(userId, normalizedRequest, { session });
      context.userId = userId;
      if (
        context.items.every(
          (item) =>
            item.product.isDigital === true ||
            item.product.shippingRequired === false
        )
      ) {
        throw new ShippingError(
          "Delivery verification is not required for digital-only orders.",
          409,
          "SHIPPING_SERVICEABILITY_EVIDENCE_NOT_REQUIRED"
        );
      }
      const pinCode = normalizeAddressPinCode(context.destination);
      let evidenceQuery = serviceabilityEvidenceStore.findOne({
        _id: evidenceId,
        user: userId,
      });
      evidenceQuery = executeEvidenceQuery(evidenceQuery, {
        session,
        lean: true,
      });
      const evidence = await evidenceQuery;
      if (!evidence || evidence.status !== "verified") {
        throw new ShippingError(
          "Delivery verification is missing or has already been used. Please verify the address again.",
          409,
          "SHIPPING_SERVICEABILITY_EVIDENCE_INVALID"
        );
      }
      if (new Date(evidence.expiresAt).getTime() <= now().getTime()) {
        throw new ShippingError(
          "Delivery verification has expired. Please verify the address again.",
          410,
          "SHIPPING_SERVICEABILITY_EVIDENCE_EXPIRED"
        );
      }
      const addressFingerprint = fingerprintAddress(
        context.destination
      );
      const orderItemsFingerprint = fingerprintOrderItems(
        context.items
      );
      const serviceabilityInput =
        prepareServiceabilityInput(context);
      if (
        String(evidence.addressId) !==
          String(context.request.addressId) ||
        evidence.pinCode !== pinCode ||
        evidence.addressFingerprint !== addressFingerprint ||
        evidence.orderItemsFingerprint !== orderItemsFingerprint ||
        evidence.inputFingerprint !== serviceabilityInput.inputFingerprint ||
        !isValidDelhiveryResult(
          evidence.serviceabilityResult?.providers?.find(
            (provider) => provider.providerId === "delhivery"
          ),
          pinCode
        )
      ) {
        throw new ShippingError(
          "The address or checkout items changed after delivery verification. Please verify again.",
          409,
          "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH"
        );
      }
      return {
        evidence,
        context,
        allocations: serviceabilityInput.allocations,
        inputFingerprint: serviceabilityInput.inputFingerprint,
      };
    },

    async bindServiceabilityEvidenceToOrder({
      userId,
      evidenceId,
      orderId,
      inputFingerprint,
      session,
    }) {
      if (!session) {
        throw new Error(
          "A MongoDB session is required to bind serviceability evidence."
        );
      }
      const boundAt = now();
      const boundEvidence = await serviceabilityEvidenceStore.findOneAndUpdate(
        {
          _id: evidenceId,
          user: userId,
          status: "verified",
          inputFingerprint,
          expiresAt: { $gt: boundAt },
        },
        {
          $set: {
            status: "bound",
            boundOrder: orderId,
            boundAt,
          },
        },
        { new: true, session }
      );
      if (!boundEvidence) {
        throw new ShippingError(
          "Delivery verification expired or was already used. Please verify the address again.",
          409,
          "SHIPPING_SERVICEABILITY_EVIDENCE_CLAIM_FAILED"
        );
      }
      return boundEvidence;
    },

    buildOrderServiceabilityEvidence({
      evidence,
      customerId,
      addressId,
      orderItems,
      boundAt = now(),
    }) {
      return {
        evidenceId: evidence._id || null,
        providerId: "delhivery",
        customerId,
        addressId,
        pinCode: evidence.pinCode,
        serviceable: true,
        prepaidSupported: true,
        pickupSupported: true,
        outOfDeliveryArea: false,
        addressFingerprint: evidence.addressFingerprint,
        orderItemsFingerprint: fingerprintOrderItems(orderItems),
        inputFingerprint: evidence.inputFingerprint || null,
        verifiedAt: evidence.verifiedAt,
        expiresAt: evidence.expiresAt,
        boundAt,
      };
    },

    async verifyExistingOrderServiceability(order) {
      if (!isPhysicalOrder(order)) {
        return null;
      }
      const provider = providers.find(
        (candidate) => candidate.id === "delhivery"
      );
      if (!provider) {
        throw new ShippingError(
          "Delhivery serviceability could not be verified.",
          503,
          "SHIPPING_SERVICEABILITY_UNAVAILABLE"
        );
      }
      const pinCode = normalizeAddressPinCode(order.shippingDestination);
      const evidenceTtlMinutes = evidenceTtlLoader();
      const result = await provider.serviceability({
        destination: {
          postalCode: pinCode,
          country: order.shippingDestination?.country,
        },
        paymentMode: "prepaid",
      });
      if (!isValidDelhiveryCheck(result, pinCode)) {
        throw new ShippingError(
          "Delivery is not available for this order address.",
          409,
          "SHIPPING_DESTINATION_UNSERVICEABLE"
        );
      }
      const verifiedAt = now();
      return {
        evidenceId: null,
        providerId: "delhivery",
        customerId: order.user,
        addressId: order.shippingAddress,
        pinCode,
        serviceable: true,
        prepaidSupported: true,
        pickupSupported: true,
        outOfDeliveryArea: false,
        addressFingerprint: fingerprintAddress(
          order.shippingDestination
        ),
        orderItemsFingerprint: fingerprintOrderItems(order.items),
        inputFingerprint: null,
        verifiedAt,
        expiresAt: new Date(
          verifiedAt.getTime() + evidenceTtlMinutes * 60 * 1000
        ),
        boundAt: null,
      };
    },

    async createQuote(userId, request) {
      const prepared = await prepareContext(userId, request);
      const providerRequestCache = new Map();
      const candidates =
        prepared.packagePlanCandidates?.length
          ? prepared.packagePlanCandidates
          : [prepared.packagePlan];
      const hasChargeableCandidate = candidates.some((candidate) =>
        candidate.packages.some(
          (packageItem) => packageItem.shippingChargeType === "charge"
        )
      );
      if (hasChargeableCandidate && !checkoutEnabled()) {
        throw new ShippingError(
          "Shipping checkout is disabled.",
          503,
          "SHIPPING_CHECKOUT_DISABLED"
        );
      }
      const ratedPlans = [];
      for (const candidate of candidates) {
        const chargeablePackages = candidate.packages.filter(
          (packageItem) => packageItem.shippingChargeType === "charge"
        );
        const groups = chargeablePackages.length > 0
          ? groupPackagesByWarehouse(
              candidate.packages,
              prepared.allocations
            )
          : [];
        const rates = groups.length
          ? await getProviderRates(
              providers,
              groups,
              prepared.context.destination,
              prepared.config.volumetricDivisorCm3PerKg,
              providerRequestCache
            )
          : [];
        const selection = groups.length
          ? selectCourier(rates, prepared.config.scoringWeights)
          : {
              providerId: null,
              reason:
                candidate.packages.length === 0
                  ? "No courier is required for this order."
                  : "No rate is required for products with configured free shipping.",
              comparisons: [],
            };
        const selectedRate = rates.find(
          (rate) => rate.providerId === selection.providerId
        );
        if (
          chargeablePackages.length > 0 &&
          (!selectedRate || selectedRate.currency !== "INR")
        ) {
          continue;
        }
        ratedPlans.push({
          packagePlan: candidate,
          chargeablePackages,
          groups,
          rates,
          selection,
          selectedRate,
          estimatedCostPaise:
            selectedRate?.customerShippingChargePaise ?? 0,
          totalChargeableWeightKg: candidate.packages.reduce(
            (total, packageItem) =>
              total + Number(packageItem.chargeableWeightKg || 0),
            0
          ),
        });
      }
      if (ratedPlans.length === 0) {
        throw new ShippingError(
          "A valid INR courier estimate is required for every evaluated packaging arrangement.",
          503,
          "SHIPPING_RATE_UNAVAILABLE"
        );
      }
      ratedPlans.sort(
        (left, right) =>
          left.estimatedCostPaise - right.estimatedCostPaise ||
          left.packagePlan.packages.length - right.packagePlan.packages.length ||
          left.totalChargeableWeightKg - right.totalChargeableWeightKg ||
          JSON.stringify(left.packagePlan).localeCompare(
            JSON.stringify(right.packagePlan)
          )
      );
      const chosenPlan = ratedPlans[0];
      prepared.packagePlan = chosenPlan.packagePlan;
      const { chargeablePackages, groups, rates, selection, selectedRate } =
        chosenPlan;
      const shippingMethod =
        prepared.packagePlan.packages.length === 0
          ? "none"
          : chargeablePackages.length > 0
            ? "charge"
            : "free";
      const customerShippingChargePaise =
        selectedRate?.customerShippingChargePaise ?? 0;
      const customerShippingCharge = fromShippingPaise(
        customerShippingChargePaise
      );
      const pricingPolicy = {
        policy:
          shippingMethod === "charge"
            ? SHIPPING_PRICING_POLICIES.passThrough
            : shippingMethod === "free"
              ? SHIPPING_PRICING_POLICIES.free
              : SHIPPING_PRICING_POLICIES.none,
        version: SHIPPING_PRICING_POLICY_VERSION,
        markupPaise: 0,
        carrierTaxTreatment: "unknown",
      };
      const currentInputs = await prepareContext(userId, request);
      if (currentInputs.inputFingerprint !== prepared.inputFingerprint) {
        throw new ShippingError(
          "Inventory or shipping inputs changed while the quote was being prepared. Request a new quote.",
          409,
          "SHIPPING_QUOTE_INPUT_CHANGED"
        );
      }
      const createdAt = now();
      const expiresAt = new Date(
        createdAt.getTime() +
          prepared.config.quoteTtlMinutes * 60 * 1000
      );
      const providerOptions = selection.comparisons;
      const quote = await quoteStore.create({
        user: userId,
        request: normalizeRequest(request),
        destination: prepared.context.destination,
        allocations: prepared.allocations.map((allocation) => ({
          orderItemIndex: allocation.orderItemIndex,
          productId: allocation.productId,
          variantId: allocation.variantId,
          quantity: allocation.quantity,
          shippingChargeType:
            allocation.product?.shippingChargeType === "charge"
              ? "charge"
              : "free",
          warehouse: allocation.warehouseSnapshot,
        })),
        packagePlan: prepared.packagePlan,
        providerOptions,
        selection: {
          mode: "automatic",
          providerId: selection.providerId,
          reason: selection.reason,
          comparisons: providerOptions,
          override: null,
        },
        shippingMethod,
        customerShippingCharge,
        pricingPolicy,
        quotedCourierCost: {
          amount: selectedRate?.estimatedCost ?? null,
          currency: selectedRate?.currency || null,
        },
        packageRateEstimates:
          selectedRate?.packageRateEstimates || [],
        inputFingerprint: prepared.inputFingerprint,
        expiresAt,
        status: "quoted",
      });

      return {
        _id: String(quote._id),
        destination: prepared.context.destination,
        allocationPreview: prepared.allocations.map((allocation) => ({
          orderItemIndex: allocation.orderItemIndex,
          productId: allocation.productId,
          variantId: allocation.variantId,
          warehouseId: allocation.warehouseId,
          warehouseName: allocation.warehouseName,
          warehouseCode: allocation.warehouseCode,
          quantity: allocation.quantity,
        })),
        packagePlan: prepared.packagePlan,
        providerOptions,
        selectedCourier: selection.providerId,
        selectionReason: selection.reason,
        shippingMethod,
        customerShippingCharge,
        pricingPolicy,
        quotedCourierCost: {
          amount: selectedRate?.estimatedCost ?? null,
          currency: selectedRate?.currency || null,
        },
        packageCount: prepared.packagePlan.packages.length,
        expiresAt,
        inputFingerprint: prepared.inputFingerprint,
        quoteOnly: true,
        reservationCreated: false,
      };
    },

    async revalidateQuote(userId, quoteId) {
      if (!isObjectId(String(quoteId))) {
        throw new ShippingError(
          "Shipping quote ID is invalid.",
          400,
          "SHIPPING_QUOTE_ID_INVALID"
        );
      }
      const quote = await quoteStore.findOne({
        _id: quoteId,
        user: userId,
      });
      if (!quote) {
        throw new ShippingError(
          "Shipping quote was not found.",
          404,
          "SHIPPING_QUOTE_NOT_FOUND"
        );
      }
      const prepared = await prepareContext(userId, quote.request);
      assertShippingQuoteFresh(
        quote,
        prepared.inputFingerprint,
        now()
      );
      const validatedPricing = resolveShippingQuotePricing(
        quote,
        quote.packagePlan
      );
      const groups =
        validatedPricing.shippingMethod === "charge"
          ? groupPackagesByWarehouse(
              quote.packagePlan.packages,
              prepared.allocations
            )
          : [];
      const serviceability = await checkProviderServiceability(
        providers,
        groups,
        prepared.context.destination
      );
      const selectedProviderServiceable =
        !quote.selection?.providerId ||
        serviceability.providers.some(
          (provider) =>
            provider.providerId === quote.selection.providerId &&
            provider.serviceable
        );
      if (!serviceability.serviceable || !selectedProviderServiceable) {
        throw new ShippingError(
          "The route is no longer serviceable; create a new shipping quote.",
          409,
          "SHIPPING_QUOTE_NO_LONGER_SERVICEABLE"
        );
      }
      return { quote, serviceability };
    },

    async validateQuoteForOrder(
      userId,
      quoteId,
      request,
      { session } = {}
    ) {
      if (!session) {
        throw new Error(
          "A MongoDB session is required to validate a checkout shipping quote."
        );
      }
      if (!isObjectId(String(quoteId))) {
        throw new ShippingError(
          "Shipping quote ID is invalid.",
          400,
          "SHIPPING_QUOTE_ID_INVALID"
        );
      }
      let quoteQuery = quoteStore.findOne({
        _id: quoteId,
        user: userId,
      });
      if (typeof quoteQuery.session === "function") {
        quoteQuery = quoteQuery.session(session);
      }
      const quote = await quoteQuery;
      if (!quote) {
        throw new ShippingError(
          "Shipping quote was not found.",
          404,
          "SHIPPING_QUOTE_NOT_FOUND"
        );
      }
      if (quote.status !== "quoted" || quote.boundOrder) {
        throw new ShippingError(
          "This shipping quote has already been used.",
          409,
          "SHIPPING_QUOTE_ALREADY_USED"
        );
      }
      if (new Date(quote.expiresAt).getTime() <= now().getTime()) {
        throw new ShippingError(
          "The shipping quote has expired.",
          410,
          "SHIPPING_QUOTE_EXPIRED"
        );
      }
      const normalizedRequest = normalizeRequest(request);
      const quoteRequest = normalizeRequest(quote.request);
      if (
        JSON.stringify(quoteRequest) !==
        JSON.stringify(normalizedRequest)
      ) {
        throw new ShippingError(
          "The shipping quote does not match this checkout.",
          409,
          "SHIPPING_QUOTE_CHECKOUT_MISMATCH"
        );
      }
      const prepared = await prepareContext(userId, normalizedRequest, {
        session,
      });
      assertShippingQuoteFresh(
        quote,
        prepared.inputFingerprint,
        now()
      );
      const shippingPricing = resolveShippingQuotePricing(
        quote,
        quote.packagePlan
      );
      return {
        quote,
        shippingPricing,
        ...prepared,
        packagePlan: quote.packagePlan,
      };
    },

    async bindQuoteToOrder({
      userId,
      quoteId,
      orderId,
      inputFingerprint,
      session,
    }) {
      if (!session) {
        throw new Error(
          "A MongoDB session is required to bind a checkout shipping quote."
        );
      }
      const boundAt = now();
      const boundQuote = await quoteStore.findOneAndUpdate(
        {
          _id: quoteId,
          user: userId,
          status: "quoted",
          boundOrder: null,
          inputFingerprint,
          expiresAt: { $gt: boundAt },
        },
        {
          $set: {
            status: "used",
            boundOrder: orderId,
            boundAt,
          },
        },
        { new: true, session }
      );
      if (boundQuote) {
        return boundQuote;
      }

      let currentQuoteQuery = quoteStore.findOne({
        _id: quoteId,
        user: userId,
      });
      if (typeof currentQuoteQuery.session === "function") {
        currentQuoteQuery = currentQuoteQuery.session(session);
      }
      const currentQuote = await currentQuoteQuery;
      if (
        currentQuote &&
        new Date(currentQuote.expiresAt).getTime() <= boundAt.getTime()
      ) {
        throw new ShippingError(
          "The shipping quote has expired.",
          410,
          "SHIPPING_QUOTE_EXPIRED"
        );
      }
      if (
        currentQuote &&
        (currentQuote.status !== "quoted" || currentQuote.boundOrder)
      ) {
        throw new ShippingError(
          "This shipping quote has already been used.",
          409,
          "SHIPPING_QUOTE_ALREADY_USED"
        );
      }
      throw new ShippingError(
        "The shipping quote changed before it could be attached to the order.",
        409,
        "SHIPPING_QUOTE_CLAIM_FAILED"
      );
    },
  };
};

module.exports = {
  isObjectId,
  normalizeRequest,
  loadCheckoutContext,
  loadPinTransitContext,
  prepareShippingInput,
  buildSafePackagePlan,
  groupPackagesByWarehouse,
  checkProviderServiceability,
  getProviderRates,
  toShippingPaise,
  fromShippingPaise,
  resolveShippingQuotePricing,
  assertShippingQuoteFresh,
  createShippingService,
};
