const { createRazorpayRefundApiClient } = require("./razorpay_service");
const {
  createRefundExecutionDisabledError,
  isRazorpayRefundEnabled,
} = require("./refund_feature_flag");

const REFUNDS_PAGE_SIZE = 100;
const MAX_REFUND_PAGES = 100;

const createRazorpayRefundProvider = () => {
  const client = createRazorpayRefundApiClient();

  return {
    fetchPayment: async (paymentId) =>
      (await client.get(`/payments/${encodeURIComponent(paymentId)}`)).data,
    fetchRefund: async (paymentId, refundId) =>
      (
        await client.get(
          `/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(refundId)}`
        )
      ).data,
    fetchRefunds: async (paymentId) => {
      const refunds = [];
      for (let page = 0; page < MAX_REFUND_PAGES; page += 1) {
        const skip = page * REFUNDS_PAGE_SIZE;
        const response = (
          await client.get(
            `/payments/${encodeURIComponent(paymentId)}/refunds`,
            {
              params: { count: REFUNDS_PAGE_SIZE, skip },
            }
          )
        ).data;
        if (!Array.isArray(response?.items)) {
          throw new Error("Razorpay returned an invalid refund list.");
        }
        refunds.push(...response.items);
        if (
          response.items.length < REFUNDS_PAGE_SIZE ||
          (Number.isSafeInteger(response.count) &&
            refunds.length >= response.count)
        ) {
          return refunds;
        }
      }
      throw new Error("Razorpay refund history exceeds the supported page limit.");
    },
    createRefund: async (paymentId, payload, idempotencyKey) => {
      if (!isRazorpayRefundEnabled()) {
        throw createRefundExecutionDisabledError();
      }
      return (
        await client.post(
          `/payments/${encodeURIComponent(paymentId)}/refund`,
          payload,
          {
            headers: { "X-Refund-Idempotency": idempotencyKey },
          }
        )
      ).data;
    },
  };
};

module.exports = {
  createRazorpayRefundProvider,
};
