export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded";

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export type CheckoutMode =
  | "cart"
  | "buyNow";

export type PaymentMethod =
  | "CashFree"
  | "Razorpay";

export interface OrderItem {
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
}

export interface ShippingAddress {
  _id?: string;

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

  isDefault?: boolean;
}

export interface Order {
  _id: string;

  user: string;

  items: OrderItem[];

  shippingAddress: ShippingAddress;
  shippingDestination?: ShippingAddress | null;
  inventoryReservation?: string | null;
  reservationExpiresAt?: string | null;
  reservationRequired?: boolean;
  fulfilmentStatus?:
    | "not_started"
    | "reserved"
    | "ready"
    | "expired"
    | "reconciliation_required"
    | "booking"
    | "booking_unknown"
    | "booked"
    | "partially_shipped"
    | "shipped"
    | "delivered"
    | "shipment_cancelled"
    | "tracking_exception";

  coupon: string | null;

  subtotal: number;

  discount: number;

  additionalDiscount?: number;

  shippingCharge: number;
  shippingMethod?: "none" | "free" | "charge" | "included";

  tax: number;

  totalAmount: number;

  checkoutMode: CheckoutMode;

  paymentMethod: PaymentMethod;

  paymentStatus: PaymentStatus;

  orderStatus: OrderStatus;

  notes: string;

  createdAt: string;

  updatedAt: string;
}