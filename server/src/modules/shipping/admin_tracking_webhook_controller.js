const {
  createTrackingEventService,
} = require("./tracking_event_service");
const {
  createTrackingWebhookService,
} = require("./tracking_webhook_service");
const { createDelhiveryAdapter } = require("./providers/delhivery/delhivery_adapter");
const { ShippingError } = require("./shipping_errors");

const service = createTrackingWebhookService({
  providers: [createDelhiveryAdapter()],
  trackingEventProcessor: createTrackingEventService(),
});

const serializeDelivery = (delivery) => ({
  _id: String(delivery._id),
  providerId: delivery.providerId,
  trackingIdentifier: delivery.providerTrackingIdentifier,
  providerDeliveryId: delivery.providerDeliveryId || null,
  eventCount: delivery.events?.length || 0,
  receivedAt: delivery.receivedAt,
  verifiedAt: delivery.verifiedAt,
  processingStatus: delivery.processingStatus,
  processingAttempts: delivery.processingAttempts,
  manualRetryCount: delivery.manualRetryCount,
  duplicateCount: delivery.duplicateCount,
  conflictingDuplicateCount: delivery.conflictingDuplicateCount,
  failedEventCount: delivery.failedEventCount,
  processedAt: delivery.processedAt || null,
  failureCode: delivery.failureCode || null,
  safeFailureMessage: delivery.safeFailureMessage || null,
  lastManualRetryBy: delivery.lastManualRetryBy
    ? String(delivery.lastManualRetryBy)
    : null,
  lastManualRetryAt: delivery.lastManualRetryAt || null,
});

const handleError = (res, error) =>
  res.status(error instanceof ShippingError ? error.statusCode : 500).json({
    success: false,
    code:
      error instanceof ShippingError
        ? error.code
        : "TRACKING_WEBHOOK_ADMIN_FAILED",
    message:
      error instanceof ShippingError
        ? error.message
        : "Tracking webhook operation failed.",
  });

const listDeliveries = async (req, res) => {
  try {
    const deliveries = await service.listDeliveries({
      status: req.query.status || "failed",
      limit: req.query.limit,
    });
    return res.status(200).json({
      success: true,
      data: deliveries.map(serializeDelivery),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

const retryDelivery = async (req, res) => {
  try {
    const delivery = await service.retryFailedDelivery(
      req.params.deliveryId,
      req.user._id
    );
    return res.status(202).json({
      success: true,
      data: serializeDelivery(delivery),
    });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = { listDeliveries, retryDelivery };
