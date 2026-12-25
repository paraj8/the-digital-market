import api from "../../../../api/axios";

import type {
  Order,
  OrderItem,
} from "../types/order";

/*
====================================
ORDER LIST TYPE
====================================
*/

export interface OrderSummary {
  _id: string;

  items: OrderItem[];

  totalAmount: number;

  checkoutMode:
    | "cart"
    | "buyNow";

  orderStatus:
    | "pending"
    | "confirmed"
    | "processing"
    | "shipped"
    | "delivered"
    | "cancelled";

  paymentStatus:
    | "pending"
    | "paid"
    | "failed"
    | "refunded";

  paymentMethod:
    | "CashFree"
    | "Razorpay";

  createdAt: string;
}

export interface CustomerTrackingEvent {
  eventCode: string;
  status: string;
  description: string;
  location: {
    city: string | null;
    state: string | null;
    country: string | null;
  } | null;
  occurredAt: string | null;
  timestampIssue: "missing" | "invalid" | null;
}

export interface CustomerShipmentTimeline {
  shipmentId: string;
  providerId: string;
  trackingIdentifier: string | null;
  status: string;
  lastFetchedAt: string | null;
  bookingState: string;
  events: CustomerTrackingEvent[];
}

export interface CustomerOrderTracking {
  orderId: string;
  orderStatus: string;
  fulfilmentStatus: string;
  shipments: CustomerShipmentTimeline[];
}

/*
====================================
API RESPONSE TYPES
====================================
*/

interface OrdersResponse {
  success: boolean;

  data: OrderSummary[];
}

interface OrderResponse {
  success: boolean;

  data: Order;
}

/*
====================================
GET MY ORDERS
====================================
*/

export const getOrders =
  async (): Promise<OrderSummary[]> => {
    const response =
      await api.get<OrdersResponse>(
        "/orders"
      );

    return response.data.data;
  };

/*
====================================
GET SINGLE ORDER
====================================
*/

export const getOrderById =
  async (
    orderId: string
  ): Promise<Order> => {
    const response =
      await api.get<OrderResponse>(
        `/orders/${orderId}`
      );

    return response.data.data;
  };

  export const getOrderTracking = async (
    orderId: string
  ): Promise<CustomerOrderTracking> => {
    const response = await api.get<{
      success: boolean;
      data: CustomerOrderTracking;
    }>(`/orders/${orderId}/tracking`);
    return response.data.data;
  };

/*
====================================
CREATE ORDER
====================================
*/

export const createOrder =
  async (
    checkoutData: unknown
  ): Promise<Order> => {
    const response =
      await api.post<OrderResponse>(
        "/orders",
        checkoutData
      );

    return response.data.data;
  };