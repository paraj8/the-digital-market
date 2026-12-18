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
    })
    .sort((left, right) =>
      `${left.productId}:${left.variantId || ""}:${left.quantity}`.localeCompare(
        `${right.productId}:${right.variantId || ""}:${right.quantity}`
      )
    );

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
    checkoutData = {}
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
    if (!shippingCheckoutEnabled && shippingQuoteId) {
      throw createCheckoutError(
        "Shipping checkout is not enabled.",
        503,
        "SHIPPING_CHECKOUT_DISABLED"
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
        }).populate("product");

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
    if (hasChargeablePhysicalCheckout(checkoutItems)) {
      throw createCheckoutError(
        "A verified account-specific shipping rate is not configured. Chargeable shipping checkout is unavailable.",
        503,
        "SHIPPING_CUSTOMER_RATE_NOT_CONFIGURED"
      );
    }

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

    /*
    ====================================
    SHIPPING
    ====================================
    */

    /*
    Courier cost is absorbed by the business;
    customer shipping remains zero.
    */

    const shippingCharge = 0;

    /*
    ====================================
    TOTAL
    ====================================
    */

    const {
      tax,
      totalAmount,
    } =
      calculateOrderTotal({
        subtotal,
        discount: discount + cappedAdditionalDiscount,
        shippingCharge,
      });

    const hasPhysicalItems = isPhysicalCheckout(checkoutItems);
    const shippingMethod =
      hasPhysicalItems
        ? "free"
        : "none";

    /*
    ====================================
    CREATE PENDING ORDER
    ====================================
    */

    return runMongoTransaction(async (session) => {
      const quoteValidation = shippingCheckoutEnabled
        ? await shippingService.validateQuoteForOrder(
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
      const serviceabilityValidation = hasPhysicalItems
        ? await shippingService.validateServiceabilityEvidenceForOrder(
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
            shippingMethod,
            customerShippingCharge: 0,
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
        await shippingService.bindQuoteToOrder({
          userId,
          quoteId: quoteValidation.quote._id,
          orderId: order._id,
          inputFingerprint: quoteValidation.inputFingerprint,
          session,
        });
      }
      if (serviceabilityValidation) {
        const boundEvidence =
          await shippingService.bindServiceabilityEvidenceToOrder({
            userId,
            evidenceId: serviceabilityValidation.evidence._id,
            orderId: order._id,
            inputFingerprint:
              serviceabilityValidation.inputFingerprint,
            session,
          });
        order.shippingServiceabilityEvidence =
          shippingService.buildOrderServiceabilityEvidence({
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
};