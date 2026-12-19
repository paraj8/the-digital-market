const { createShippingService } = require("./shipping_service");
const { isShippingCheckoutEnabled } = require("./shipping_config");
const { ShippingError } = require("./shipping_errors");
const { createDelhiveryAdapter } = require("./providers/delhivery/delhivery_adapter");
const { createTrackingEventService } = require("./tracking_event_service");
const crypto = require("crypto");
const {
  createTrackingWebhookService,
} = require("./tracking_webhook_service");

const shippingService = createShippingService();
const trackingWebhookService = createTrackingWebhookService({
  providers: [createDelhiveryAdapter()],
  trackingEventProcessor: createTrackingEventService(),
});

const handleError = (res, error) => {
  const known = error instanceof ShippingError;
  const transactionUnavailable =
    error?.code === "TRANSACTIONS_UNAVAILABLE";
  const statusCode = known
    ? error.statusCode
    : transactionUnavailable
      ? 503
      : 500;
  const response = {
    success: false,
    code: known || transactionUnavailable
      ? error.code
      : "SHIPPING_INTERNAL_ERROR",
    message: known
      ? error.message
      : transactionUnavailable
        ? error.message
        : "The shipping request could not be completed.",
  };
  if (known && error.details) {
    response.details = error.details;
  }
  return res.status(statusCode).json(response);
};

const getCheckoutStatus = (_req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: { enabled: isShippingCheckoutEnabled() },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const checkServiceability = async (req, res) => {
  const correlationId =
    typeof req.headers["x-correlation-id"] === "string"
      ? req.headers["x-correlation-id"].slice(0, 128)
      : crypto.randomUUID();
  res.setHeader("x-correlation-id", correlationId);
  let data;
  try {
    data = await shippingService.checkServiceability(
      req.user._id,
      req.validatedBody
    );
    console.info("[shipping-serviceability]", {
      correlationId,
      mode: req.validatedBody.mode,
      addressId: req.validatedBody.addressId,
      shippingRequired: data.shippingRequired,
      serviceable: data.serviceable,
      evidenceCreated: Boolean(data.serviceabilityEvidenceId),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.warn("[shipping-serviceability]", {
      correlationId,
      mode: req.validatedBody?.mode,
      addressId: req.validatedBody?.addressId,
      code: error?.code || "SHIPPING_INTERNAL_ERROR",
      httpStatus:
        error?.statusCode ||
        (error?.code === "TRANSACTIONS_UNAVAILABLE" ? 503 : 500),
    });
    return handleError(res, error);
  }
};

const checkPinCodeServiceability = async (req, res) => {
  const correlationId =
    typeof req.headers["x-correlation-id"] === "string"
      ? req.headers["x-correlation-id"].slice(0, 128)
      : crypto.randomUUID();
  res.setHeader("x-correlation-id", correlationId);
  try {
    const data = await shippingService.checkPinCodeServiceability(
      req.validatedBody.pinCode
    );
    console.info("[shipping-pin-serviceability]", {
      correlationId,
      provider: data.providerId,
      serviceable: data.serviceable,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.warn("[shipping-pin-serviceability]", {
      correlationId,
      code: error?.code || "SHIPPING_INTERNAL_ERROR",
      httpStatus: error?.statusCode || 500,
    });
    return handleError(res, error);
  }
};

const checkPinCodeTransitEstimate = async (req, res) => {
  const correlationId =
    typeof req.headers["x-correlation-id"] === "string"
      ? req.headers["x-correlation-id"].slice(0, 128)
      : crypto.randomUUID();
  res.setHeader("x-correlation-id", correlationId);
  try {
    const data = await shippingService.checkPinCodeTransitEstimate(
      req.validatedBody.pinCode,
      req.validatedBody.selection,
      req.user?.id
    );
    console.info("[shipping-pin-transit-estimate]", {
      correlationId,
      provider: data.providerId,
      status: data.status,
      estimateCount: data.estimates.length,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.warn("[shipping-pin-transit-estimate]", {
      correlationId,
      code: error?.code || "SHIPPING_INTERNAL_ERROR",
      httpStatus: error?.statusCode || 500,
    });
    return handleError(res, error);
  }
};

const createQuote = async (req, res) => {
  try {
    const data = await shippingService.createQuote(
      req.user._id,
      req.validatedBody
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, error);
  }
};

const receiveTrackingWebhook = async (req, res) => {
  try {
    const acknowledgement = await trackingWebhookService.receive({
      providerId: req.params.providerId,
      headers: req.headers,
      rawBody: req.rawBody,
    });
    const response = res.status(acknowledgement.statusCode);
    if (acknowledgement.contentType) {
      response.type(acknowledgement.contentType);
    }
    return typeof acknowledgement.body === "string"
      ? response.send(acknowledgement.body)
      : response.json(acknowledgement.body);
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  getCheckoutStatus,
  checkServiceability,
  checkPinCodeServiceability,
  checkPinCodeTransitEstimate,
  createQuote,
  receiveTrackingWebhook,
  handleError,
};
