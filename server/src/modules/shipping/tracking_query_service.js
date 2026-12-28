const mongoose = require("mongoose");
const Order = require("../orders/order_model");
const Shipment = require("./shipment_model");
const TrackingEvent = require("./tracking_event_model");
const { redactSensitiveText } = require("./tracking_event_service");

class TrackingQueryError extends Error {
  constructor(message, statusCode = 404, code = "ORDER_NOT_FOUND") {
    super(message);
    this.name = "TrackingQueryError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const idString = (value) => (value == null ? null : String(value?._id ?? value));

const validDate = (value) => {
  if (value == null) return null;
  const date = value instanceof Date ? new Date(value) : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

const eventFingerprint = (event) =>
  [
    event.status,
    validDate(event.occurredAt)?.toISOString() || "",
    event.description || "",
  ].join("|");

const createTrackingQueryService = ({
  orderModel = Order,
  shipmentModel = Shipment,
  eventModel = TrackingEvent,
} = {}) => ({
  async getCustomerOrderTracking(userId, orderId) {
    if (
      !mongoose.Types.ObjectId.isValid(String(userId)) ||
      !mongoose.Types.ObjectId.isValid(String(orderId))
    ) {
      throw new TrackingQueryError(
        "Order was not found.",
        404,
        "ORDER_NOT_FOUND"
      );
    }

    const order = await orderModel
      .findOne({ _id: orderId, user: userId })
      .select("_id orderStatus fulfilmentStatus");
    if (!order) {
      throw new TrackingQueryError(
        "Order was not found.",
        404,
        "ORDER_NOT_FOUND"
      );
    }

    const shipments = await shipmentModel
      .find({ order: order._id })
      .select("_id providerId providerShipmentReference awb bookingState tracking")
      .sort({ createdAt: 1, _id: 1 });
    const shipmentIds = shipments.map((shipment) => shipment._id);
    const canonicalEvents = shipmentIds.length
      ? await eventModel
          .find({
            shipment: { $in: shipmentIds },
            processingStatus: "accepted",
          })
          .sort({ occurredAt: 1, receivedAt: 1, _id: 1 })
          .select("shipment eventCode status description location occurredAt")
      : [];
    const canonicalEventsByShipment = new Map();
    for (const event of canonicalEvents) {
      const shipmentId = idString(event.shipment);
      if (!canonicalEventsByShipment.has(shipmentId)) {
        canonicalEventsByShipment.set(shipmentId, []);
      }
      canonicalEventsByShipment.get(shipmentId).push(event);
    }
    const shipmentTimelines = shipments.map((shipment) => {
        const events = [];
        const seen = new Set();
        for (const event of [
          ...(shipment.tracking?.events || []),
          ...(canonicalEventsByShipment.get(idString(shipment._id)) || []),
        ]) {
          const fingerprint = eventFingerprint(event);
          if (seen.has(fingerprint)) continue;
          seen.add(fingerprint);
          const occurredAt = validDate(event.occurredAt);
          events.push({
            eventCode: event.eventCode || event.status,
            status: event.status || "unknown",
            description:
              typeof event.description === "string"
                ? redactSensitiveText(event.description).slice(0, 300)
                : "",
            location: event.location
              ? {
                  city: event.location.city || null,
                  state: event.location.state || null,
                  country: event.location.country || null,
                }
              : null,
            occurredAt,
            timestampIssue: occurredAt
              ? null
              : event.occurredAt == null
                ? "missing"
                : "invalid",
          });
        }
        events.sort((left, right) => {
          if (!left.occurredAt && !right.occurredAt) return 0;
          if (!left.occurredAt) return 1;
          if (!right.occurredAt) return -1;
          return left.occurredAt - right.occurredAt;
        });
        return {
          shipmentId: idString(shipment._id),
          providerId: shipment.providerId,
          trackingIdentifier: shipment.awb || null,
          status: shipment.tracking?.status || "unknown",
          lastFetchedAt: validDate(shipment.tracking?.lastFetchedAt),
          bookingState: shipment.bookingState,
          events,
        };
      });

    return {
      orderId: idString(order._id),
      orderStatus: order.orderStatus,
      fulfilmentStatus: order.fulfilmentStatus || "not_started",
      shipments: shipmentTimelines,
    };
  },
});

module.exports = {
  TrackingQueryError,
  createTrackingQueryService,
};
