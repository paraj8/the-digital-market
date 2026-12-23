const HANDED_OVER_STATES = new Set([
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivery_attempted",
  "delivered",
  "return_to_origin",
]);
const EXCEPTION_STATES = new Set([
  "exception",
  "lost",
  "return_to_origin",
]);

const hasBeenHandedOver = (shipment) =>
  Boolean(shipment.tracking?.handedOverAt) ||
  HANDED_OVER_STATES.has(shipment.tracking?.status);

const summarizeShipmentProgress = (shipments, expectedCount) => {
  const completeSet =
    expectedCount > 0 && shipments.length >= expectedCount;
  const requiredShipments = shipments.slice(0, expectedCount);
  const allDelivered =
    completeSet &&
    requiredShipments.every(
      (shipment) =>
        shipment.bookingState === "booked" &&
        shipment.tracking?.status === "delivered"
    );
  const allHandedOver =
    completeSet &&
    requiredShipments.every(
      (shipment) =>
        shipment.bookingState === "booked" && hasBeenHandedOver(shipment)
    );
  const anyHandedOver = shipments.some(
    (shipment) =>
      shipment.bookingState === "booked" && hasBeenHandedOver(shipment)
  );
  const anyUnknown = shipments.some(
    (shipment) =>
      shipment.bookingState === "booking_unknown" ||
      shipment.bookingState === "cancellation_unknown"
  );
  const anyCancelled = shipments.some(
    (shipment) => shipment.bookingState === "cancelled"
  );
  const anyTrackingException = shipments.some((shipment) =>
    EXCEPTION_STATES.has(shipment.tracking?.status)
  );
  const allBooked =
    completeSet &&
    requiredShipments.every(
      (shipment) => shipment.bookingState === "booked"
    );
  const allConfirmedAbsent =
    shipments.length > 0 &&
    shipments.every(
      (shipment) => shipment.bookingState === "booking_failed"
    );
  const activeShipmentCount = shipments.filter(
    (shipment) => shipment.bookingState === "booked"
  ).length;

  return {
    orderStatus: allDelivered
      ? "delivered"
      : allHandedOver
        ? "shipped"
        : anyHandedOver ||
            anyUnknown ||
            anyCancelled ||
            shipments.some(
              (shipment) =>
                !["booking_failed", "cancelled"].includes(
                  shipment.bookingState
                )
            )
          ? "processing"
          : "confirmed",
    fulfilmentStatus: allDelivered
      ? "delivered"
      : anyUnknown
        ? "booking_unknown"
        : anyCancelled
          ? activeShipmentCount > 0
            ? allHandedOver
              ? "shipped"
              : anyHandedOver
                ? "partially_shipped"
                : "booking"
            : "shipment_cancelled"
          : anyTrackingException
            ? "tracking_exception"
            : allHandedOver
              ? "shipped"
              : anyHandedOver
                ? "partially_shipped"
                : allBooked
                  ? "booked"
                  : shipments.length && !allConfirmedAbsent
                    ? "booking"
                    : "ready",
  };
};

module.exports = {
  HANDED_OVER_STATES,
  EXCEPTION_STATES,
  hasBeenHandedOver,
  summarizeShipmentProgress,
};
