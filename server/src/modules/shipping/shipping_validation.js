const { ShippingError } = require("./shipping_errors");
const { normalizeIndianPinCode } = require("./serviceability_evidence");

const isObjectId = (value) =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

const validateShippingRequest = (body) => {
  const allowedFields = [
    "addressId",
    "mode",
    "productId",
    "variantId",
    "quantity",
  ];
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ShippingError(
      "A JSON request body is required.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  if (Object.keys(body).some((field) => !allowedFields.includes(field))) {
    throw new ShippingError(
      "Request contains unsupported shipping fields.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  if (
    !isObjectId(body.addressId) ||
    !["cart", "buyNow"].includes(body.mode)
  ) {
    throw new ShippingError(
      "A valid delivery address and checkout mode are required.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }

  if (body.mode === "cart") {
    if (
      body.productId !== undefined ||
      body.variantId !== undefined ||
      body.quantity !== undefined
    ) {
      throw new ShippingError(
        "Buy-now fields are not supported for cart shipping requests.",
        400,
        "SHIPPING_REQUEST_INVALID"
      );
    }
    return { addressId: body.addressId, mode: body.mode };
  }

  if (
    !isObjectId(body.productId) ||
    (body.variantId !== undefined && !isObjectId(body.variantId)) ||
    !Number.isInteger(body.quantity) ||
    body.quantity < 1 ||
    body.quantity > 1_000_000
  ) {
    throw new ShippingError(
      "Buy-now shipping details are invalid.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  return {
    addressId: body.addressId,
    mode: body.mode,
    productId: body.productId,
    variantId: body.variantId || null,
    quantity: body.quantity,
  };
};

const validatePinCodeServiceabilityRequest = (body) => {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => field !== "pinCode")
  ) {
    throw new ShippingError(
      "A delivery PIN code is required.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  return { pinCode: normalizeIndianPinCode(body.pinCode) };
};

const validatePinCodeTransitEstimateRequest = (body, mode) => {
  const allowedFields =
    mode === "product"
      ? ["pinCode", "productId", "variantId", "quantity"]
      : ["pinCode"];
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => !allowedFields.includes(field))
  ) {
    throw new ShippingError(
      "Transit-estimate request is invalid.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  const pinCode = normalizeIndianPinCode(body.pinCode);
  if (mode === "cart") {
    return { pinCode, selection: { mode: "cart" } };
  }
  if (
    !isObjectId(body.productId) ||
    (body.variantId !== undefined &&
      body.variantId !== null &&
      !isObjectId(body.variantId)) ||
    !Number.isInteger(body.quantity) ||
    body.quantity < 1 ||
    body.quantity > 1_000_000
  ) {
    throw new ShippingError(
      "Product transit-estimate details are invalid.",
      400,
      "SHIPPING_REQUEST_INVALID"
    );
  }
  return {
    pinCode,
    selection: {
      mode: "product",
      productId: body.productId,
      variantId: body.variantId || null,
      quantity: body.quantity,
    },
  };
};

const shippingValidationMiddleware = (req, res, next) => {
  try {
    req.validatedBody = validateShippingRequest(req.body);
    return next();
  } catch (error) {
    const known = error instanceof ShippingError;
    return res.status(known ? error.statusCode : 400).json({
      success: false,
      code: known ? error.code : "SHIPPING_REQUEST_INVALID",
      message: known ? error.message : "Shipping request is invalid.",
    });
  }
};

const pinCodeServiceabilityValidationMiddleware = (req, res, next) => {
  try {
    req.validatedBody = validatePinCodeServiceabilityRequest(req.body);
    return next();
  } catch (error) {
    const known = error instanceof ShippingError;
    return res.status(known ? error.statusCode : 400).json({
      success: false,
      code: known ? error.code : "SHIPPING_REQUEST_INVALID",
      message: known ? error.message : "Shipping request is invalid.",
    });
  }
};

const createPinCodeTransitEstimateValidationMiddleware = (mode) =>
  (req, res, next) => {
    try {
      req.validatedBody = validatePinCodeTransitEstimateRequest(
        req.body,
        mode
      );
      return next();
    } catch (error) {
      const known = error instanceof ShippingError;
      return res.status(known ? error.statusCode : 400).json({
        success: false,
        code: known ? error.code : "SHIPPING_REQUEST_INVALID",
        message: known ? error.message : "Transit-estimate request is invalid.",
      });
    }
  };

module.exports = {
  validateShippingRequest,
  validatePinCodeServiceabilityRequest,
  validatePinCodeTransitEstimateRequest,
  shippingValidationMiddleware,
  pinCodeServiceabilityValidationMiddleware,
  productTransitEstimateValidationMiddleware:
    createPinCodeTransitEstimateValidationMiddleware("product"),
  cartTransitEstimateValidationMiddleware:
    createPinCodeTransitEstimateValidationMiddleware("cart"),
};
