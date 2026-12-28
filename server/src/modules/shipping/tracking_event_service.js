const crypto = require("crypto");
const mongoose = require("mongoose");
const Order = require("../orders/order_model");
const Shipment = require("./shipment_model");
const TrackingEvent = require("./tracking_event_model");
const TrackingEventReceipt = require("./tracking_event_receipt_model");
const ShippingQuote = require("./shipping_quote_model");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const { TRACKING_STATUSES } = require("./tracking_event_model");
const {
  HANDED_OVER_STATES,
  summarizeShipmentProgress,
} = require("./shipment_progress");

const EVENT_TRANSITIONS = Object.freeze({
  unknown: new Set([
    "shipment_created",
    "pickup_scheduled",
    "picked_up",
    "pre_transit",
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  shipment_created: new Set([
    "pickup_scheduled",
    "picked_up",
    "pre_transit",
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  pickup_scheduled: new Set([
    "pre_transit",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  pre_transit: new Set([
    "pickup_scheduled",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  picked_up: new Set([
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  in_transit: new Set([
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  out_for_delivery: new Set([
    "in_transit",
    "delivery_attempted",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  delivery_attempted: new Set([
    "in_transit",
    "out_for_delivery",
    "delivered",
    "exception",
    "lost",
    "return_to_origin",
  ]),
  exception: new Set([
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "delivered",
    "lost",
    "return_to_origin",
  ]),
  delivered: new Set(),
  lost: new Set(),
  return_to_origin: new Set(),
});

const MAX_PROCESSING_ATTEMPTS = 5;
const DEFAULT_LEASE_MS = 60 * 1000;

class TrackingEventError extends Error {
  constructor(message, statusCode = 400, code = "TRACKING_EVENT_INVALID") {
    super(message);
    this.name = "TrackingEventError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const idString = (value) => (value == null ? null : String(value?._id ?? value));

const queryWithSession = (query, session) =>
  session && typeof query.session === "function"
    ? query.session(session)
    : query;

const stringField = (value, { required = false, maxLength = 500 } = {}) => {
  if (value == null && !required) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
};

const redactSensitiveText = (value) =>
  value
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[redacted]"
    )
    .replace(
      /(^|\D)\+?(?:\d[\s().-]*){8,15}(?=\D|$)/g,
      "$1[redacted]"
    );

const normalizeTimestamp = (value, providedIssue) => {
  if (providedIssue === "missing" || providedIssue === "invalid") {
    return { occurredAt: null, timestampIssue: providedIssue };
  }
  if (value == null) {
    return { occurredAt: null, timestampIssue: "missing" };
  }
  if (
    typeof value === "string" &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(
      value
    )
  ) {
    return { occurredAt: null, timestampIssue: "invalid" };
  }
  if (!(value instanceof Date) && typeof value !== "string") {
    return { occurredAt: null, timestampIssue: "invalid" };
  }
  const occurredAt = value instanceof Date ? new Date(value) : new Date(value);
  if (!Number.isFinite(occurredAt.getTime())) {
    return { occurredAt: null, timestampIssue: "invalid" };
  }
  return { occurredAt, timestampIssue: null };
};

const normalizeLocation = (location) => {
  if (!location || typeof location !== "object" || Array.isArray(location)) {
    return null;
  }
  const values = ["city", "state", "country", "postalCode"].reduce(
    (result, key) => {
      const value = stringField(location[key], { maxLength: 120 });
      if (value) result[key] = value.slice(0, key === "postalCode" ? 24 : 120);
      return result;
    },
    {}
  );
  return Object.keys(values).length ? values : null;
};

const digest = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

const normalizeTrackingEvent = ({
  providerId,
  providerAccountReference = null,
  providerTrackingIdentifier,
  source,
  event,
}) => {
  const normalizedProviderId = stringField(providerId, {
    required: true,
    maxLength: 64,
  });
  const trackingIdentifier = stringField(providerTrackingIdentifier, {
    required: true,
    maxLength: 160,
  });
  if (!normalizedProviderId || !trackingIdentifier) {
    throw new TrackingEventError(
      "Provider and tracking identifiers are required."
    );
  }
  if (!["webhook", "polling", "manual"].includes(source)) {
    throw new TrackingEventError("Tracking event source is invalid.");
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new TrackingEventError("Tracking event is malformed.");
  }

  const status = stringField(event.status, {
    required: true,
    maxLength: 40,
  });
  const eventCode = status;
  if (
    !status ||
    !TRACKING_STATUSES.includes(status)
  ) {
    throw new TrackingEventError(
      "Tracking event status or event code is invalid."
    );
  }
  const providerEventId =
    event.providerEventId == null
      ? null
      : stringField(event.providerEventId, { maxLength: 200 });
  if (event.providerEventId != null && !providerEventId) {
    throw new TrackingEventError("Provider event identifier is invalid.");
  }
  const { occurredAt, timestampIssue } = normalizeTimestamp(
    event.occurredAt,
    event.timestampIssue
  );
  const description =
    redactSensitiveText(
      stringField(event.description, { maxLength: 500 }) || ""
    );
  const location = normalizeLocation(event.location);
  const accountReference = stringField(providerAccountReference, {
    maxLength: 120,
  });
  const identity = providerEventId
    ? [
        normalizedProviderId,
        accountReference,
        trackingIdentifier,
        "provider-event",
        providerEventId,
      ]
    : [
        normalizedProviderId,
        accountReference,
        "event-fingerprint",
        trackingIdentifier,
        eventCode,
        status,
        occurredAt?.toISOString() || timestampIssue,
        description,
        location,
      ];

  return {
    providerId: normalizedProviderId,
    providerAccountReference: accountReference,
    providerTrackingIdentifier: trackingIdentifier,
    providerEventId,
    eventCode,
    status,
    description,
    occurredAt,
    timestampIssue,
    location,
    source,
    deduplicationKey: digest(identity),
  };
};

const sameEventPayload = (left, right) =>
  left.providerId === right.providerId &&
  idString(left.providerAccountReference) ===
    idString(right.providerAccountReference) &&
  left.providerTrackingIdentifier === right.providerTrackingIdentifier &&
  left.eventCode === right.eventCode &&
  left.status === right.status &&
  idString(left.occurredAt) === idString(right.occurredAt) &&
  left.timestampIssue === right.timestampIssue &&
  left.description === right.description &&
  JSON.stringify(left.location || null) ===
    JSON.stringify(right.location || null);

const createDefaultRepository = ({
  eventModel = TrackingEvent,
  receiptModel = TrackingEventReceipt,
  shipmentModel = Shipment,
  orderModel = Order,
  quoteModel = ShippingQuote,
} = {}) => ({
  findEventByIdentity(event, session) {
    const identity = [{ deduplicationKey: event.deduplicationKey }];
    if (event.providerEventId) {
      identity.push({
        providerId: event.providerId,
        providerAccountReference: event.providerAccountReference,
        providerTrackingIdentifier: event.providerTrackingIdentifier,
        providerEventId: event.providerEventId,
      });
    }
    return queryWithSession(
      eventModel.findOne({ $or: identity }),
      session
    );
  },
  getEvent(eventId, session) {
    return queryWithSession(eventModel.findById(eventId), session);
  },
  getShipment(shipmentId, session) {
    return queryWithSession(shipmentModel.findById(shipmentId), session);
  },
  findShipmentByTrackingIdentifier(
    { providerId, providerAccountReference, providerTrackingIdentifier },
    session
  ) {
    const query = shipmentModel.findOne({
      providerId,
      ...(providerAccountReference
        ? { providerAccountReference }
        : { providerAccountReference: null }),
      $or: [
        { awb: providerTrackingIdentifier },
        { providerShipmentReference: providerTrackingIdentifier },
      ],
    });
    return queryWithSession(query, session);
  },
  getOrder(orderId, session) {
    return queryWithSession(orderModel.findById(orderId), session);
  },
  getQuote(quoteId, session) {
    return queryWithSession(quoteModel.findById(quoteId), session);
  },
  listShipments(orderId, session) {
    return queryWithSession(
      shipmentModel.find({ order: orderId }).sort({ createdAt: 1 }),
      session
    );
  },
  getReceipt(receiptId, session) {
    return queryWithSession(receiptModel.findById(receiptId), session);
  },
  listEventsForShipment(shipmentId) {
    return eventModel
      .find({ shipment: shipmentId })
      .sort({ occurredAt: 1, receivedAt: 1, _id: 1 });
  },
  listReceiptsForShipment(shipmentId) {
    return receiptModel
      .find({ shipment: shipmentId })
      .sort({ receivedAt: -1, _id: -1 });
  },
  async createEvent(document, session) {
    const [event] = await eventModel.create([document], { session });
    return event;
  },
  async createReceipt(document, session) {
    const [receipt] = await receiptModel.create([document], { session });
    return receipt;
  },
  async saveEvent(event, session) {
    await event.save({ session });
    return event;
  },
  async saveShipment(shipment, session) {
    await shipment.save({ session });
    return shipment;
  },
  async saveOrder(order, session) {
    await order.save({ session });
    return order;
  },
  async updateReceivedReceipts(eventId, outcome, details, session) {
    const update = receiptModel.updateMany(
      { trackingEvent: eventId, outcome: "received" },
      { $set: { outcome, processedAt: details.processedAt, ...details } }
    );
    if (session) update.session(session);
    await update;
  },
  claimEvent({ eventId, token, now, leaseMs, maxAttempts }) {
    const filter = {
      processingAttempts: { $lt: maxAttempts },
      $or: [
        {
          processingStatus: "pending",
          $or: [
            { nextAttemptAt: null },
            { nextAttemptAt: { $lte: now } },
          ],
        },
        {
          processingStatus: "processing",
          leaseExpiresAt: { $lte: now },
        },
      ],
      ...(eventId ? { _id: eventId } : {}),
    };
    return eventModel.findOneAndUpdate(
      filter,
      {
        $set: {
          processingStatus: "processing",
          claimToken: token,
          leaseExpiresAt: new Date(now.getTime() + leaseMs),
        },
        $inc: { processingAttempts: 1 },
      },
      { new: true, sort: { receivedAt: 1, _id: 1 } }
    );
  },
  requeueFailedEvent(eventId, now, session) {
    const update = eventModel.findOneAndUpdate(
      { _id: eventId, processingStatus: "failed" },
      {
        $set: {
          processingStatus: "pending",
          nextAttemptAt: now,
          processingAttempts: 0,
          claimToken: null,
          leaseExpiresAt: null,
          failureCode: null,
          safeFailureMessage: null,
          processedAt: null,
        },
        $inc: { manualRetryCount: 1 },
      },
      { new: true }
    );
    return queryWithSession(update, session);
  },
});

const isDuplicateKeyError = (error) =>
  error?.code === 11000 || error?.code === "11000";

const safeProcessingFailure = (error) => {
  if (error?.code === "TRACKING_SHIPMENT_NOT_FOUND") {
    return {
      code: error.code,
      message: "The shipment could not be found for this tracking event.",
    };
  }
  return {
    code: "TRACKING_EVENT_PROCESSING_FAILED",
    message: "Tracking event processing failed and requires retry.",
  };
};

const createTrackingEventService = ({
  repository = createDefaultRepository(),
  transactionRunner = runMongoTransaction,
  now = () => new Date(),
  leaseMs = DEFAULT_LEASE_MS,
  maxProcessingAttempts = MAX_PROCESSING_ATTEMPTS,
} = {}) => {
  const createReceipt = async (document, session = null) =>
    repository.createReceipt(
      { receivedAt: now(), outcome: "received", ...document },
      session
    );

  const findExistingEvent = async (event, session) =>
    repository.findEventByIdentity(event, session);

  const recordInvalidEvent = async (
    input = {},
    error,
    receivedAt = now()
  ) =>
    transactionRunner(async (session) => {
      const sourceInput =
        input && typeof input === "object" ? input : {};
      const providerId =
        stringField(sourceInput.providerId, { maxLength: 64 }) || "unknown";
      const providerAccountReference =
        stringField(sourceInput.providerAccountReference, { maxLength: 120 }) ||
        null;
      const providerTrackingIdentifier =
        stringField(sourceInput.providerTrackingIdentifier, {
          maxLength: 160,
        }) ||
        null;
      const shipment = sourceInput.shipmentId
        ? await repository.getShipment(sourceInput.shipmentId, session)
        : providerTrackingIdentifier
          ? await repository.findShipmentByTrackingIdentifier(
              {
                providerId,
                providerAccountReference,
                providerTrackingIdentifier,
              },
              session
            )
          : null;
      const matchingShipment =
        providerTrackingIdentifier &&
        shipment &&
        shipment.providerId === providerId &&
        idString(shipment.providerAccountReference) ===
          idString(providerAccountReference) &&
        [
          shipment.awb,
          shipment.providerShipmentReference,
        ].some((identifier) => identifier === providerTrackingIdentifier)
          ? shipment
          : null;
      return createReceipt(
        {
          providerId:
            providerId,
          providerAccountReference,
          source: ["webhook", "polling", "manual"].includes(sourceInput.source)
            ? sourceInput.source
            : "invalid",
          providerTrackingIdentifier,
          providerEventId:
            stringField(sourceInput.event?.providerEventId, {
              maxLength: 200,
            }) ||
            null,
          order: matchingShipment?.order || null,
          shipment: matchingShipment?._id || null,
          trackingEvent: null,
          receivedAt,
          outcome: "failed",
          failureCode: error.code || "TRACKING_EVENT_INVALID",
          safeMessage: error.message,
          processedAt: now(),
        },
        session
      );
    });

  const persistNormalizedEvent = async (input, normalized) => {
    const receivedAt = now();
    try {
      return await transactionRunner(async (session) => {
        const existing = await findExistingEvent(normalized, session);
        if (existing) {
          const duplicate = sameEventPayload(existing, normalized);
          let receipt = null;
          if (!duplicate) {
            receipt = await createReceipt(
              {
                providerId: normalized.providerId,
                providerAccountReference:
                  normalized.providerAccountReference,
                source: normalized.source,
                providerTrackingIdentifier:
                  normalized.providerTrackingIdentifier,
                providerEventId: normalized.providerEventId,
                deduplicationKey: normalized.deduplicationKey,
                order: existing.order,
                shipment: existing.shipment,
                trackingEvent: existing._id,
                receivedAt,
                outcome: "failed",
                failureCode: "TRACKING_PROVIDER_EVENT_ID_COLLISION",
                safeMessage:
                  "The provider reused an event identifier for conflicting event data.",
                processedAt: now(),
              },
              session
            );
          }
          return {
            event: existing,
            receipt,
            duplicate,
          };
        }

        const shipment = input.shipmentId
          ? await repository.getShipment(input.shipmentId, session)
          : await repository.findShipmentByTrackingIdentifier(
              normalized,
              session
            );
        if (
          !shipment ||
          shipment.providerId !== normalized.providerId ||
          idString(shipment.providerAccountReference) !==
            idString(normalized.providerAccountReference) ||
          ![
            shipment.awb,
            shipment.providerShipmentReference,
          ].some(
            (identifier) =>
              identifier &&
              identifier === normalized.providerTrackingIdentifier
          )
        ) {
          const receipt = await createReceipt(
            {
              providerId: normalized.providerId,
              providerAccountReference:
                normalized.providerAccountReference,
              source: normalized.source,
              providerTrackingIdentifier:
                normalized.providerTrackingIdentifier,
              providerEventId: normalized.providerEventId,
              deduplicationKey: normalized.deduplicationKey,
              receivedAt,
              outcome: "failed",
              failureCode: "TRACKING_SHIPMENT_NOT_FOUND",
              safeMessage:
                "No matching shipment was found for this tracking identifier.",
              processedAt: now(),
            },
            session
          );
          return { event: null, receipt, duplicate: false };
        }

        const event = await repository.createEvent(
          {
            ...normalized,
            order: shipment.order,
            shipment: shipment._id,
            receivedAt,
            processingStatus: "pending",
            processingAttempts: 0,
            nextAttemptAt: receivedAt,
          },
          session
        );
        return { event, receipt: null, duplicate: false };
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return transactionRunner(async (session) => {
        const existing = await findExistingEvent(normalized, session);
        if (!existing) throw error;
        const duplicate = sameEventPayload(existing, normalized);
        let receipt = null;
        if (!duplicate) {
          receipt = await createReceipt(
            {
              providerId: normalized.providerId,
              providerAccountReference: normalized.providerAccountReference,
              source: normalized.source,
              providerTrackingIdentifier:
                normalized.providerTrackingIdentifier,
              providerEventId: normalized.providerEventId,
              deduplicationKey: normalized.deduplicationKey,
              order: existing.order,
              shipment: existing.shipment,
              trackingEvent: existing._id,
              receivedAt,
              outcome: "failed",
              failureCode: "TRACKING_PROVIDER_EVENT_ID_COLLISION",
              safeMessage:
                "The provider reused an event identifier for conflicting event data.",
              processedAt: now(),
            },
            session
          );
        }
        return { event: existing, receipt, duplicate };
      });
    }
  };

  const ignoreClaimedEvent = async (
    eventId,
    claimToken,
    session,
    event,
    reason
  ) => {
    event.processingStatus = "ignored";
    event.ignoredReason = reason;
    event.processedAt = now();
    event.claimToken = null;
    event.leaseExpiresAt = null;
    await repository.saveEvent(event, session);
    await repository.updateReceivedReceipts(
      eventId,
      "ignored",
      { processedAt: now(), safeMessage: reason },
      session
    );
    return event;
  };

  const processClaimedEvent = async (eventId, claimToken) =>
    transactionRunner(async (session) => {
      const event = await repository.getEvent(eventId, session);
      if (
        !event ||
        event.processingStatus !== "processing" ||
        event.claimToken !== claimToken
      ) {
        return event;
      }
      if (event.timestampIssue || !event.occurredAt) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          event.timestampIssue === "invalid"
            ? "Provider event timestamp is invalid."
            : "Provider event timestamp is missing."
        );
      }
      if (event.status === "unknown") {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "The provider event has no supported normalized status."
        );
      }

      const shipment = await repository.getShipment(event.shipment, session);
      const order = await repository.getOrder(event.order, session);
      if (!shipment || !order || idString(shipment.order) !== idString(order._id)) {
        throw new TrackingEventError(
          "The shipment could not be found for this tracking event.",
          404,
          "TRACKING_SHIPMENT_NOT_FOUND"
        );
      }
      if (order.orderStatus === "cancelled") {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "Tracking cannot change a cancelled order."
        );
      }
      if (shipment.bookingState === "cancelled") {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          event.status === "delivered"
            ? "Delivery was reported after shipment cancellation; manual reconciliation is required."
            : "Tracking cannot change a cancelled shipment."
        );
      }
      if (
        !["booked", "cancellation_unknown"].includes(
          shipment.bookingState
        )
      ) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "Tracking is not applicable before shipment booking is confirmed."
        );
      }

      const currentStatus = shipment.tracking?.status || "unknown";
      if (currentStatus === "delivered" && event.status !== "delivered") {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "Delivered shipment state is terminal."
        );
      }
      if (currentStatus === "lost" && event.status !== "lost") {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "Lost shipment state requires manual resolution."
        );
      }
      if (
        currentStatus === "return_to_origin" &&
        event.status !== "return_to_origin"
      ) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "Return-to-origin shipment state requires manual resolution."
        );
      }

      const lastEventAt = shipment.tracking?.lastEventAt;
      if (lastEventAt && event.occurredAt < lastEventAt) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "The provider event is older than the current shipment state."
        );
      }

      const equalTimestamp =
        lastEventAt &&
        event.occurredAt.getTime() === lastEventAt.getTime();
      if (
        equalTimestamp &&
        event.status !== currentStatus &&
        event.status !== "delivered"
      ) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          "A conflicting event with the same provider timestamp was already applied."
        );
      }

      const validSameState = event.status === currentStatus;
      const mayTransition = EVENT_TRANSITIONS[currentStatus]?.has(event.status);
      if (!validSameState && !mayTransition) {
        return ignoreClaimedEvent(
          eventId,
          claimToken,
          session,
          event,
          `The transition from ${currentStatus} to ${event.status} is not allowed.`
        );
      }

      if (!validSameState) {
        shipment.tracking.status = event.status;
      }
      if (!lastEventAt || event.occurredAt > lastEventAt) {
        shipment.tracking.lastEventAt = event.occurredAt;
      }
      if (
        HANDED_OVER_STATES.has(event.status) &&
        !shipment.tracking.handedOverAt
      ) {
        shipment.tracking.handedOverAt = event.occurredAt;
      }
      await repository.saveShipment(shipment, session);

      const quote = order.shippingQuote
        ? await repository.getQuote(order.shippingQuote, session)
        : null;
      const expectedShipmentCount = new Set(
        (quote?.packagePlan?.packages || []).map((packageItem) =>
          idString(packageItem.warehouseId)
        )
      ).size;
      if (expectedShipmentCount > 0) {
        const shipments = await repository.listShipments(order._id, session);
        const progress = summarizeShipmentProgress(
          shipments,
          expectedShipmentCount
        );
        order.orderStatus = progress.orderStatus;
        order.fulfilmentStatus = progress.fulfilmentStatus;
        await repository.saveOrder(order, session);
      }

      event.processingStatus = "accepted";
      event.ignoredReason = null;
      event.failureCode = null;
      event.safeFailureMessage = null;
      event.processedAt = now();
      event.claimToken = null;
      event.leaseExpiresAt = null;
      await repository.saveEvent(event, session);
      await repository.updateReceivedReceipts(
        eventId,
        "accepted",
        { processedAt: now(), safeMessage: null },
        session
      );
      return event;
    });

  const processEventById = async (eventId) => {
    if (!mongoose.Types.ObjectId.isValid(String(eventId))) {
      throw new TrackingEventError(
        "Tracking event ID is invalid.",
        400,
        "TRACKING_EVENT_ID_INVALID"
      );
    }
    const token = crypto.randomBytes(16).toString("hex");
    const claimed = await repository.claimEvent({
      eventId,
      token,
      now: now(),
      leaseMs,
      maxAttempts: maxProcessingAttempts,
    });
    if (!claimed) return repository.getEvent(eventId);
    return processClaimedEventWithRecovery(claimed, token);
  };

  const processClaimedEventWithRecovery = async (claimed, token) => {
    try {
      return await processClaimedEvent(claimed._id, token);
    } catch (error) {
      const failure = safeProcessingFailure(error);
      const retryAt = new Date(
        now().getTime() +
          Math.min(60_000, 1_000 * 2 ** Math.max(0, claimed.processingAttempts - 1))
      );
      const finalFailure =
        claimed.processingAttempts >= maxProcessingAttempts;
      await transactionRunner(async (session) => {
        const current = await repository.getEvent(claimed._id, session);
        if (
          !current ||
          current.processingStatus !== "processing" ||
          current.claimToken !== token
        ) {
          return;
        }
        current.processingStatus = finalFailure ? "failed" : "pending";
        current.nextAttemptAt = retryAt;
        current.failureCode = failure.code;
        current.safeFailureMessage = failure.message;
        current.processedAt = finalFailure ? now() : null;
        current.claimToken = null;
        current.leaseExpiresAt = null;
        await repository.saveEvent(current, session);
        if (finalFailure) {
          await repository.updateReceivedReceipts(
            current._id,
            "failed",
            {
              processedAt: now(),
              failureCode: failure.code,
              safeMessage: failure.message,
            },
            session
          );
        }
      });
      return repository.getEvent(claimed._id);
    }
  };

  const persistFailureReceipt = async (input, error) => {
    const safeMessage =
      error instanceof TrackingEventError
        ? error.message
        : "The normalized tracking event could not be accepted.";
    return recordInvalidEvent(
      input,
      {
        code:
          error instanceof TrackingEventError
            ? error.code
            : "TRACKING_EVENT_INVALID",
        message: safeMessage,
      }
    );
  };

  return {
    async ingestEvent(input = {}, { processImmediately = true } = {}) {
      let normalized;
      try {
        normalized = normalizeTrackingEvent(input);
      } catch (error) {
        return {
          event: null,
          receipt: await persistFailureReceipt(input, error),
          duplicate: false,
        };
      }
      const persisted = await persistNormalizedEvent(input, normalized);
      if (persisted.event && !persisted.duplicate && processImmediately) {
        persisted.event = await processEventById(persisted.event._id);
        if (!persisted.receipt && persisted.event.processingStatus === "failed") {
          persisted.receipt = await createReceipt(
            {
              providerId: persisted.event.providerId,
              providerAccountReference:
                persisted.event.providerAccountReference,
              providerTrackingIdentifier:
                persisted.event.providerTrackingIdentifier,
              providerEventId: persisted.event.providerEventId,
              deduplicationKey: persisted.event.deduplicationKey,
              order: persisted.event.order,
              shipment: persisted.event.shipment,
              trackingEvent: persisted.event._id,
              source: persisted.event.source,
              outcome: "failed",
              failureCode: persisted.event.failureCode,
              safeMessage: persisted.event.safeFailureMessage,
              processedAt: now(),
            }
          );
        } else if (persisted.receipt?._id) {
          persisted.receipt = await repository.getReceipt(persisted.receipt._id);
        }
      }
      return persisted;
    },

    async ingestEvents(input, events, { processImmediately = true } = {}) {
      const orderedEvents = [...(events || [])].sort((left, right) => {
        const leftTime = normalizeTimestamp(
          left?.occurredAt,
          left?.timestampIssue
        ).occurredAt?.getTime();
        const rightTime = normalizeTimestamp(
          right?.occurredAt,
          right?.timestampIssue
        ).occurredAt?.getTime();
        if (leftTime == null && rightTime == null) return 0;
        if (leftTime == null) return 1;
        if (rightTime == null) return -1;
        return leftTime - rightTime;
      });
      const results = [];
      for (const event of orderedEvents) {
        results.push(
          await this.ingestEvent(
            { ...input, event },
            { processImmediately }
          )
        );
      }
      return results;
    },

    processEventById,

    async getEventById(eventId) {
      if (!mongoose.Types.ObjectId.isValid(String(eventId))) {
        throw new TrackingEventError(
          "Tracking event ID is invalid.",
          400,
          "TRACKING_EVENT_ID_INVALID"
        );
      }
      return repository.getEvent(eventId);
    },

    async processNextPendingEvent() {
      const token = crypto.randomBytes(16).toString("hex");
      const claimed = await repository.claimEvent({
        token,
        now: now(),
        leaseMs,
        maxAttempts: maxProcessingAttempts,
      });
      return claimed
        ? processClaimedEventWithRecovery(claimed, token)
        : null;
    },

    async retryFailedEvent(eventId, actorId = null) {
      const failedEvent = await repository.getEvent(eventId);
      if (!failedEvent) {
        throw new TrackingEventError(
          "Tracking event was not found.",
          404,
          "TRACKING_EVENT_NOT_FOUND"
        );
      }
      const queued = await transactionRunner(async (session) => {
        const retryableEvent = await repository.requeueFailedEvent(
          eventId,
          now(),
          session
        );
        if (!retryableEvent) return null;
        await createReceipt(
          {
            providerId: retryableEvent.providerId,
            providerAccountReference:
              retryableEvent.providerAccountReference,
            providerTrackingIdentifier:
              retryableEvent.providerTrackingIdentifier,
            providerEventId: retryableEvent.providerEventId,
            deduplicationKey: retryableEvent.deduplicationKey,
            order: retryableEvent.order,
            shipment: retryableEvent.shipment,
            trackingEvent: retryableEvent._id,
            source: "manual",
            actor: actorId,
            outcome: "received",
          },
          session
        );
        return retryableEvent;
      });
      if (!queued) {
        throw new TrackingEventError(
          "Only a failed tracking event can be retried.",
          409,
          "TRACKING_EVENT_NOT_RETRYABLE"
        );
      }
      return processEventById(queued._id);
    },

    async listEventsForShipment(shipmentId) {
      if (!mongoose.Types.ObjectId.isValid(String(shipmentId))) {
        throw new TrackingEventError(
          "Shipment ID is invalid.",
          400,
          "SHIPMENT_ID_INVALID"
        );
      }
      return repository.listEventsForShipment(shipmentId);
    },

    async listReceiptsForShipment(shipmentId) {
      if (!mongoose.Types.ObjectId.isValid(String(shipmentId))) {
        throw new TrackingEventError(
          "Shipment ID is invalid.",
          400,
          "SHIPMENT_ID_INVALID"
        );
      }
      return repository.listReceiptsForShipment(shipmentId);
    },
  };
};

module.exports = {
  EVENT_TRANSITIONS,
  TrackingEventError,
  createDefaultRepository,
  createTrackingEventService,
  normalizeTrackingEvent,
  redactSensitiveText,
};
