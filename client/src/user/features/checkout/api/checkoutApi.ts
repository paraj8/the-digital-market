import API from "../../../../api/axios";

import type {
  PaymentMethod,
} from "../types/checkout";

/*
====================================
CREATE CHECKOUT ORDER REQUEST
====================================
*/

export interface CreateCheckoutOrderRequest {
  addressId: string;

  couponCode?: string;

  shippingQuoteId?: string;

  serviceabilityEvidenceId?: string;

  paymentMethod: PaymentMethod;

  mode: "cart" | "buyNow";

  /*
  Required only for Buy Now
  */

  productId?: string;

  variantId?: string;

  quantity?: number;
}

/*
====================================
CHECKOUT ORDER
====================================
*/

export interface CheckoutOrder {
  _id: string;

  user: string;

  items: {
    product: string;
    variantId?: string | null;
    attributes?: Record<string, string>;
    sku?: string;
    title: string;
    image: string;
    price: number;
    quantity: number;
    subtotal: number;
    inventoryMode?: "legacy" | "warehouse" | "untracked";
    stockDeductedQuantity?: number;
    allocations?: {
      warehouseId: string;
      warehouseName: string;
      warehouseCode: string;
      quantity: number;
    }[];
  }[];

  shippingAddress: string;
  shippingDestination?: {
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    landmark?: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    addressType: "home" | "office" | "other";
  } | null;
  inventoryReservation?: string | null;
  reservationExpiresAt?: string | null;
  fulfilmentStatus?:
    | "not_started"
    | "reserved"
    | "ready"
    | "expired"
    | "reconciliation_required";
  reservationRequired?: boolean;

  coupon: string | null;

  subtotal: number;

  discount: number;

  additionalDiscount: number;

  tax: number;

  shippingCharge: number;
  customerShippingCharge?: number;
  shippingMethod?: "none" | "free" | "charge" | "included";
  shippingQuote?: string | null;
  paymentAmountPaise?: number | null;
  paymentCurrency?: string | null;

  totalAmount: number;

  checkoutMode:
    | "cart"
    | "buyNow";

  paymentMethod: PaymentMethod;

  paymentStatus:
    | "pending"
    | "paid"
    | "failed"
    | "refunded";

  orderStatus:
    | "pending"
    | "confirmed"
    | "processing"
    | "shipped"
    | "delivered"
    | "cancelled";

  createdAt: string;

  updatedAt: string;
}

/*
====================================
CREATE CHECKOUT ORDER RESPONSE
====================================
*/

export interface CreateCheckoutOrderResponse {
  success: boolean;

  message: string;

  data: CheckoutOrder;
}

/*
====================================
CREATE PENDING ORDER
====================================
*/

export const createCheckoutOrder =
  async (
    data: CreateCheckoutOrderRequest
  ): Promise<CreateCheckoutOrderResponse> => {
    const response =
      await API.post<CreateCheckoutOrderResponse>(
        "/orders",
        data
      );

    return response.data;
  };