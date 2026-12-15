export interface CheckoutAddress {
  _id: string;

  fullName: string;

  phone: string;

  addressLine1: string;
  addressLine2?: string;
  landmark?: string;

  city: string;
  state: string;

  postalCode: string;

  country: string;
  addressType?: "home" | "office" | "other";

  isDefault?: boolean;
}

export interface CheckoutItem {
  productId: string;
  categoryId: string;

  title: string;

  slug: string;

  image: string;

  brand?: string;

  price: number;

  salePrice: number;

  quantity: number;

  shippingRequired?: boolean;

  variantId?: string;
  attributes?: Record<string, string>;
  sku?: string;
}

export type PaymentMethod =
  | "Razorpay"
  | "CashFree";

export interface CheckoutSummary {
  subtotal: number;
  shipping: number;
  discount: number;
  tax: number;
  total: number;
}