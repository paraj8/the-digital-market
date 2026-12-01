
import API from "../../api/axios";

export type AdminOrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export type AdminPaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded";

export interface AdminOrder {
  _id: string;

  user: {
    _id: string;
    fullName: string;
    email: string;
  } | null;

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
  }[];

  shippingAddress: {
    _id: string;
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
  };

  coupon: {
    _id: string;
    code: string;
    discountType: string;
    discountValue: number;
  } | null;

  subtotal: number;
  discount: number;
  additionalDiscount?: number;
  shippingCharge: number;
  tax: number;
  totalAmount: number;

  paymentMethod: "CashFree";

  paymentStatus: AdminPaymentStatus;

  orderStatus: AdminOrderStatus;

  notes: string;

  createdAt: string;
  updatedAt: string;
}

export interface AdminOrderPagination {
  currentPage: number;
  limit: number;
  totalOrders: number;
  totalPages: number;
}

export interface AdminOrdersResponse {
  success: boolean;
  data: AdminOrder[];
  pagination: AdminOrderPagination;
}

export interface AdminOrderResponse {
  success: boolean;
  message: string;
  data: AdminOrder;
}

export interface GetAllOrdersParams {
  page?: number;
  limit?: number;
  status?: AdminOrderStatus | "all";
  paymentStatus?: AdminPaymentStatus | "all";
  search?: string;
}

/*
====================================
GET ALL ORDERS - ADMIN
====================================
*/

export const getAllOrders = async ({
  page = 1,
  limit = 20,
  status = "all",
  paymentStatus = "all",
  search = "",
}: GetAllOrdersParams = {}): Promise<AdminOrdersResponse> => {
  const response =
    await API.get<AdminOrdersResponse>(
      "/admin/orders",
      {
        params: {
          page,
          limit,
          status:
            status === "all"
              ? undefined
              : status,
          paymentStatus:
            paymentStatus === "all"
              ? undefined
              : paymentStatus,
          search:
            search.trim() || undefined,
        },
      }
    );

  return response.data;
};

/*
====================================
UPDATE ORDER STATUS - ADMIN
====================================
*/

export const updateOrderStatus =
  async (
    orderId: string,
    orderStatus: AdminOrderStatus
  ): Promise<AdminOrderResponse> => {
    const response =
      await API.patch<AdminOrderResponse>(
        `/admin/orders/${orderId}/status`,
        {
          orderStatus,
        }
      );

    return response.data;
  };

 /*
====================================
GET ORDER BY ID - ADMIN
====================================
*/

export const getOrderById =
  async (
    orderId: string
  ): Promise<AdminOrderResponse> => {
    const response =
      await API.get<AdminOrderResponse>(
        `/admin/orders/${orderId}`
      );

    return response.data;
  };
