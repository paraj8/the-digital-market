import { adminApi as API } from "../../api/axios";

export type AdminCustomerSort =
  | "newest"
  | "oldest"
  | "nameAsc"
  | "nameDesc"
  | "highestSpending"
  | "mostOrders";

export type AdminCustomerStatus = "all" | "active" | "blocked";
export type AdminCustomerOrderFilter = "all" | "with" | "without";

export interface AdminCustomer {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  profileImage: string;
  isBlocked: boolean;
  createdAt: string;
  totalOrders: number;
  totalSpent: number;
  mostRecentOrder: AdminCustomerOrder | null;
}

export interface AdminCustomerAddress {
  _id: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  addressType: "home" | "office" | "other";
  isDefault: boolean;
}

export interface AdminCustomerOrder {
  _id: string;
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  createdAt: string;
}

export interface AdminCustomerDetails extends AdminCustomer {
  addresses: AdminCustomerAddress[];
  orders: AdminCustomerOrder[];
}

export interface AdminCustomerStatistics {
  totalCustomers: number;
  activeCustomers: number;
  blockedCustomers: number;
  newCustomers: number;
}

export interface AdminCustomerFilters {
  page: number;
  limit: number;
  search: string;
  status: AdminCustomerStatus;
  orders: AdminCustomerOrderFilter;
  registeredFrom: string;
  registeredTo: string;
  sort: AdminCustomerSort;
}

export interface AdminCustomerPagination {
  currentPage: number;
  limit: number;
  totalCustomers: number;
  totalPages: number;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface AdminCustomersResponse extends ApiResponse<AdminCustomer[]> {
  pagination: AdminCustomerPagination;
}

export const getAdminCustomers = async (
  filters: AdminCustomerFilters
): Promise<AdminCustomersResponse> => {
  const response = await API.get<AdminCustomersResponse>(
    "/admin/customers",
    { params: filters }
  );
  return response.data;
};

export const getAdminCustomerStatistics = async (): Promise<
  ApiResponse<AdminCustomerStatistics>
> => {
  const response = await API.get<ApiResponse<AdminCustomerStatistics>>(
    "/admin/customers/stats"
  );
  return response.data;
};

export const getAdminCustomerDetails = async (
  customerId: string
): Promise<ApiResponse<AdminCustomerDetails>> => {
  const response = await API.get<ApiResponse<AdminCustomerDetails>>(
    `/admin/customers/${customerId}`
  );
  return response.data;
};

export const setAdminCustomerBlocked = async (
  customerId: string,
  isBlocked: boolean
): Promise<ApiResponse<AdminCustomer>> => {
  const response = await API.patch<ApiResponse<AdminCustomer>>(
    `/admin/customers/${customerId}/status`,
    { isBlocked }
  );
  return response.data;
};
