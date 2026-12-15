const crypto = require("crypto");
const mongoose = require("mongoose");
const TrackingWebhookDelivery = require("./tracking_webhook_delivery_model");
const {
  normalizeTrackingEvent,
} = require("./tracking_event_service");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const { ShippingError } = require("./shipping_errors");

const DEFAULT_LEASE_MS = 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 5;

const duplicateKey = (error) =>
  error?.code === 11000 || error?.code === "11000";

const safeProviderId = (value) =>
  typeof value === "string" && value.trim() && value.length <= 64
    ? value.trim()
    : null;

const safeText = (value, maxLength) =>
  typeof value === "string" &&
  value.trim() &&
  value.length <= maxLength
    ? value.trim()
    : null;

const makeHash = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");

const normalizeAcknowledgement = (acknowledgement) => {
  if (
    !acknowledgement ||
    !Number.isInteger(acknowledgement.statusCode) ||
    acknowledgement.statusCode < 200 ||
    acknowledgement.statusCode > 299 ||
    (typeof acknowledgement.body !== "string" &&
      (!acknowledgement.body ||
        typeof acknowledgement.body !== "object" ||
        Array.isArray(acknowledgement.body)))
  ) {
    throw new ShippingError(
      "The provider webhook acknowledgement contract is not configured.",
      501,
      "SHIPPING_OPERATION_UNSUPPORTED"
    );
  }
  const contentType =
    acknowledgement.contentType == null
      ? null
      : safeText(acknowledgement.contentType, 100);
  if (
    acknowledgement.contentType != null &&
    (!contentType ||
      !/^[\w.+-]+\/[\w.+-]+(?:;\s*charset=[\w-]+)?$/i.test(contentType))
  ) {
    throw new ShippingError(
      "The provider webhook acknowledgement contract is invalid.",
      500,
      "SHIPPING_PROVIDER_CONTRACT_INVALID"
    );
  }
  if (
    (typeof acknowledgement.body === "string" && !contentType) ||
    (typeof acknowledgement.body !== "string" &&
      contentType &&
      !/^application\/json(?:;\s*charset=[\w-]+)?$/i.test(contentType))
  ) {
    throw new ShippingError(
      "The provider webhook acknowledgement body does not match its content type.",
      500,
      "SHIPPING_PROVIDER_CONTRACT_INVALID"
    );
  }
  return {
    statusCode: acknowledgement.statusCode,
    contentType,
    body: acknowledgement.body,
  };
};

const createTrackingWebhookService = ({
  providers = [],
  deliveryModel = TrackingWebhookDelivery,
  trackingEventProcessor,
  transactionRunner = runMongoTransaction,
  now = () => new Date(),
  leaseMs = DEFAULT_LEASE_MS,
  maxProcessingAttempts = DEFAULT_MAX_ATTEMPTS,
} = {}) => {
  if (!trackingEventProcessor) {
    throw new TypeError("A tracking event processor is required.");
  }

  const receive = async ({ providerId: requestedProviderId, headers, rawBody }) => {
    const providerId = safeProviderId(requestedProviderId);
    if (!providerId || !Buffer.isBuffer(rawBody)) {
      throw new ShippingError(
        "Tracking webhook request is invalid.",
        400,
        "TRACKING_WEBHOOK_INVALID"
      );
    }
    const provider = providers.find((candidate) => candidate.id === providerId);
    if (!provider) {
      throw new ShippingError(
        "Tracking webhook provider is not configured.",
        404,
        "SHIPPING_PROVIDER_NOT_FOUND"
      );
    }
    if (typeof provider.verifyTrackingWebhook !== "function") {
      throw new ShippingError(
        `${providerId} does not support verified tracking webhooks.`,
        501,
        "SHIPPING_OPERATION_UNSUPPORTED"
      );
    }

    let verified;
    try {
      verified = await provider.verifyTrackingWebhook({ headers, rawBody });
    } catch (error) {
      if (error instanceof ShippingError) throw error;
      throw new ShippingError(
        "Tracking webhook verification failed.",
        401,
        "TRACKING_WEBHOOK_UNVERIFIED"
      );
    }
    if (!verified || verified.verified !== true) {
      throw new ShippingError(
        "Tracking webhook could not be verified.",
        401,
        "TRACKING_WEBHOOK_UNVERIFIED"
      );
    }

    const providerAccountReference =
      safeText(verified.providerAccountReference, 120);
    const providerTrackingIdentifier =
      safeText(verified.providerTrackingIdentifier, 160);
    if (
      (verified.providerAccountReference != null &&
        !providerAccountReference) ||
      !providerTrackingIdentifier ||
      !Array.isArray(verified.events)
    ) {
      throw new ShippingError(
        "Verified webhook did not match the normalized tracking contract.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
    if (verified.events.length > 100) {
      throw new ShippingError(
        "Tracking webhook contains too many events.",
        413,
        "TRACKING_WEBHOOK_TOO_LARGE"
      );
    }

    let normalizedEvents;
    try {
      normalizedEvents = verified.events.map((event) =>
        normalizeTrackingEvent({
          providerId,
          providerAccountReference,
          providerTrackingIdentifier,
          source: "webhook",
          event,
        })
      );
    } catch {
      throw new ShippingError(
        "Verified webhook did not match the normalized tracking contract.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
    const providerDeliveryId =
      verified.providerDeliveryId == null
        ? null
        : safeText(verified.providerDeliveryId, 200);
    if (verified.providerDeliveryId != null && !providerDeliveryId) {
      throw new ShippingError(
        "Verified webhook delivery identifier is invalid.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
    const acknowledgement = normalizeAcknowledgement(
      verified.acknowledgement
    );
    const deliveryKey = makeHash(
      JSON.stringify([
        providerId,
        providerAccountReference,
        providerTrackingIdentifier,
        providerDeliveryId || makeHash(rawBody),
      ])
    );
    const payloadFingerprint = makeHash(
      JSON.stringify({
        providerTrackingIdentifier,
        events: normalizedEvents.map(
          ({
            providerEventId,
            eventCode,
            status,
            occurredAt,
            timestampIssue,
            description,
            location,
          }) => ({
            providerEventId,
            eventCode,
            status,
            occurredAt: occurredAt?.toISOString() || null,
            timestampIssue,
            description,
            location,
          })
        ),
      })
    );
    const receivedAt = now();

    try {
      await transactionRunner(async (session) => {
        await deliveryModel.create(
          [
            {
              providerId,
              providerAccountReference,
              providerDeliveryId,
              deliveryKey,
              payloadFingerprint,
              providerTrackingIdentifier,
              events: normalizedEvents.map(
                ({
                  providerEventId,
                  eventCode,
                  status,
                  occurredAt,
                  timestampIssue,
                  description,
                  location,
                }) => ({
                  providerEventId,
                  eventCode,
                  status,
                  occurredAt,
                  timestampIssue,
                  description,
                  location,
                })
              ),
              receivedAt,
              verifiedAt: receivedAt,
              processingStatus: "pending",
              processingAttempts: 0,
              nextAttemptAt: receivedAt,
            },
          ],
          { session }
        );
      });
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      const filter = {
        providerId,
        providerAccountReference,
        deliveryKey,
      };
      const existing = await deliveryModel.findOne(filter);
      if (!existing) throw error;
      if (existing.payloadFingerprint !== payloadFingerprint) {
        await deliveryModel.updateOne(filter, {
          $inc: { conflictingDuplicateCount: 1 },
          $set: { lastDuplicateAt: now() },
        });
        throw new ShippingError(
          "A verified provider delivery identifier was reused with different event data.",
          409,
          "TRACKING_WEBHOOK_ID_COLLISION"
        );
      }
      await deliveryModel.updateOne(filter, {
        $inc: { duplicateCount: 1 },
        $set: { lastDuplicateAt: now() },
      });
    }

    return acknowledgement;
  };

  const claimNextDelivery = () => {
    const currentTime = now();
    const token = crypto.randomBytes(16).toString("hex");
    const filter = {
      processingAttempts: { $lt: maxProcessingAttempts },
      $or: [
        {
          processingStatus: "pending",
          $or: [
            { nextAttemptAt: null },
            { nextAttemptAt: { $lte: currentTime } },
          ],
        },
        {
          processingStatus: "processing",
          leaseExpiresAt: { $lte: currentTime },
        },
      ],
    };
    return deliveryModel
      .findOneAndUpdate(
        filter,
        {
          $set: {
            processingStatus: "processing",
            claimToken: token,
            leaseExpiresAt: new Date(currentTime.getTime() + leaseMs),
          },
          $inc: { processingAttempts: 1 },
        },
        { new: true, sort: { receivedAt: 1, _id: 1 } }
      )
      .then((delivery) => ({ delivery, token }));
  };

  const processNextDelivery = async () => {
    const { delivery, token } = await claimNextDelivery();
    if (!delivery) return null;
    try {
      const results = await trackingEventProcessor.ingestEvents(
        {
          providerId: delivery.providerId,
          providerAccountReference: delivery.providerAccountReference,
          providerTrackingIdentifier:
            delivery.providerTrackingIdentifier,
          source: "webhook",
        },
        delivery.events,
        { processImmediately: true }
      );
      const trackingEventIds = results
        .map((result) => result.event?._id)
        .filter(Boolean);
      const failedEventCount = results.filter(
        (result) => result.receipt?.outcome === "failed"
      ).length;
      const processedAt = now();
      const result = await deliveryModel.updateOne(
        {
          _id: delivery._id,
          processingStatus: "processing",
          claimToken: token,
        },
        {
          $set: {
            processingStatus: "processed",
            trackingEventIds,
            failedEventCount,
            processedAt,
            claimToken: null,
            leaseExpiresAt: null,
            failureCode: null,
            safeFailureMessage:
              failedEventCount > 0
                ? "One or more events could not be matched to a shipment."
                : null,
          },
        }
      );
      return result.matchedCount
        ? deliveryModel.findOne({ _id: delivery._id })
        : null;
    } catch {
      const failureCode = "TRACKING_WEBHOOK_PROCESSING_FAILED";
      const finalFailure =
        delivery.processingAttempts >= maxProcessingAttempts;
      const retryAt = new Date(
        now().getTime() +
          Math.min(60_000, 1_000 * 2 ** (delivery.processingAttempts - 1))
      );
      const result = await deliveryModel.updateOne(
        {
          _id: delivery._id,
          processingStatus: "processing",
          claimToken: token,
        },
        {
          $set: {
            processingStatus: finalFailure ? "failed" : "pending",
            nextAttemptAt: retryAt,
            processedAt: finalFailure ? now() : null,
            claimToken: null,
            leaseExpiresAt: null,
            failureCode,
            safeFailureMessage:
              "Verified webhook processing failed; the receipt is retained for retry.",
          },
        }
      );
      if (!result.matchedCount) return null;
      return deliveryModel.findOne({ _id: delivery._id });
    }
  };

  const retryFailedDelivery = async (deliveryId, actorId = null) => {
    if (!mongoose.Types.ObjectId.isValid(String(deliveryId))) {
      throw new ShippingError(
        "Tracking webhook delivery ID is invalid.",
        400,
        "TRACKING_WEBHOOK_ID_INVALID"
      );
    }
    const delivery = await deliveryModel.findOneAndUpdate(
      { _id: deliveryId, processingStatus: "failed" },
      {
        $set: {
          processingStatus: "pending",
          processingAttempts: 0,
          nextAttemptAt: now(),
          processedAt: null,
          claimToken: null,
          leaseExpiresAt: null,
          failureCode: null,
          safeFailureMessage: null,
          lastManualRetryBy: actorId,
          lastManualRetryAt: now(),
        },
        $inc: { manualRetryCount: 1 },
      },
      { new: true }
    );
    if (!delivery) {
      throw new ShippingError(
        "Only a failed webhook receipt can be retried.",
        409,
        "TRACKING_WEBHOOK_NOT_RETRYABLE"
      );
    }
    return delivery;
  };

  const listDeliveries = async ({ status = "failed", limit = 100 } = {}) => {
    if (
      typeof status !== "string" ||
      !["pending", "processing", "processed", "failed"].includes(status)
    ) {
      throw new ShippingError(
        "Tracking webhook status filter is invalid.",
        400,
        "TRACKING_WEBHOOK_FILTER_INVALID"
      );
    }
    const boundedLimit = Math.min(100, Math.max(1, Number(limit) || 100));
    const deliveries = await deliveryModel
      .find({ processingStatus: status })
      .sort({ receivedAt: -1 })
      .limit(boundedLimit)
      .select(
        "_id providerId providerTrackingIdentifier providerDeliveryId events receivedAt verifiedAt processingStatus processingAttempts manualRetryCount duplicateCount conflictingDuplicateCount failedEventCount processedAt failureCode safeFailureMessage lastManualRetryBy lastManualRetryAt"
      );
    return deliveries;
  };

  return {
    receive,
    processNextDelivery,
    retryFailedDelivery,
    listDeliveries,
  };
};

module.exports = {
  createTrackingWebhookService,
  normalizeAcknowledgement,
};
