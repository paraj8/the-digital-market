const { ShippingError } = require("./shipping_errors");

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

module.exports = {
  validateShippingRequest,
  shippingValidationMiddleware,
};
