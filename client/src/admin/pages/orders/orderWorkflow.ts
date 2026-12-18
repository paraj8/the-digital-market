import type { AdminOrderStatus } from "../../api/adminOrderApi";

export const ORDER_PROGRESS_STAGES: AdminOrderStatus[] = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
];

export function getOrderProgress(orderStatus: AdminOrderStatus) {
  if (orderStatus === "cancelled") {
    return { currentIndex: -1, cancelled: true };
  }
  return {
    currentIndex: ORDER_PROGRESS_STAGES.indexOf(orderStatus),
    cancelled: false,
  };
}

export function getFulfilmentNotice(
  fulfilmentStatus: string | undefined
): string | null {
  if (fulfilmentStatus === "partially_shipped") {
    return "Partially shipped";
  }
  if (fulfilmentStatus === "tracking_exception") {
    return "Shipment exception";
  }
  if (fulfilmentStatus === "booking_unknown") {
    return "Booking outcome requires reconciliation";
  }
  if (fulfilmentStatus === "shipment_cancelled") {
    return "Shipment cancelled";
  }
  return null;
}
