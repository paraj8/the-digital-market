import { useState } from "react";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  getAllOrders,
  type AdminPaymentStatus,
  updateOrderStatus,
  type AdminOrderStatus,
} from "../api/adminOrderApi";

export function useAdminOrders(
  initialSearch = "",
  initialStatus: AdminOrderStatus | "all" = "all",
  initialPaymentStatus: AdminPaymentStatus | "all" = "all"
) {
  const queryClient = useQueryClient();

  // =====================================
  // FILTER / PAGINATION STATE
  // =====================================

  const [page, setPage] = useState(1);

  const [limit, setLimit] = useState(20);

  const [status, setStatus] =
    useState<AdminOrderStatus | "all">(initialStatus);

  const [search, setSearch] = useState(initialSearch);
  const [paymentStatus, setPaymentStatus] =
    useState<AdminPaymentStatus | "all">(initialPaymentStatus);

  // =====================================
  // GET ORDERS
  // =====================================

  const ordersQuery = useQuery({
    queryKey: [
      "admin-orders",
      page,
      limit,
      status,
      paymentStatus,
      search,
    ],

    queryFn: () =>
      getAllOrders({
        page,
        limit,
        status,
        paymentStatus,
        search,
      }),
  });

  // =====================================
  // UPDATE ORDER STATUS
  // =====================================

  const updateStatusMutation = useMutation({
    mutationFn: ({
      orderId,
      orderStatus,
    }: {
      orderId: string;
      orderStatus: AdminOrderStatus;
    }) =>
      updateOrderStatus(
        orderId,
        orderStatus
      ),

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admin-orders"],
      });
      queryClient.invalidateQueries({
        queryKey: ["admin-dashboard"],
      });
      queryClient.invalidateQueries({
        queryKey: ["admin-order"],
      });
    },
    onError: () => {
      queryClient.invalidateQueries({
        queryKey: ["admin-orders"],
      });
      queryClient.invalidateQueries({
        queryKey: ["admin-order"],
      });
    },
  });

  // =====================================
  // RETURN
  // =====================================

  return {
    orders:
      ordersQuery.data?.data ?? [],

    pagination:
      ordersQuery.data?.pagination ?? {
        currentPage: 1,
        limit,
        totalOrders: 0,
        totalPages: 0,
      },

    loading: ordersQuery.isLoading,

    error: ordersQuery.error,

    // Pagination
    page,
    setPage,

    limit,
    setLimit,

    // Filters
    status,
    setStatus,

    paymentStatus,
    setPaymentStatus,

    search,
    setSearch,

    // Update status
    updateStatus:
      updateStatusMutation.mutateAsync,

    updating:
      updateStatusMutation.isPending,

    updateError:
      updateStatusMutation.error,

    refetch:
      ordersQuery.refetch,
  };
}