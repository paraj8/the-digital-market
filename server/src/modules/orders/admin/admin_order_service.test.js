const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildAdminOrderFilter,
  getOrderActionEligibility,
} = require("./admin_order_service");

test("admin order filters compose fulfilment and payment statuses", () => {
  assert.deepEqual(
    buildAdminOrderFilter({
      status: "processing",
      paymentStatus: "paid",
    }),
    {
      orderStatus: "processing",
      paymentStatus: "paid",
    }
  );
  assert.deepEqual(buildAdminOrderFilter({ paymentStatus: "failed" }), {
    paymentStatus: "failed",
  });
  assert.throws(
    () => buildAdminOrderFilter({ status: "failed" }),
    /Invalid order status/
  );
  assert.throws(
    () => buildAdminOrderFilter({ paymentStatus: "processing" }),
    /Invalid payment status/
  );
});

test("admin action eligibility follows payment, inventory, and shipment safeguards", () => {
  const pending = {
    orderStatus: "pending",
    paymentStatus: "paid",
    reservationRequired: true,
    inventoryStatus: "deducted",
    fulfilmentStatus: "ready",
  };
  assert.deepEqual(getOrderActionEligibility(pending), {
    confirmOrder: { available: true, reason: null },
    cancelOrder: { available: true, reason: null },
    refundReview: {
      eligible: false,
      reason: "Refund review is not prepared for this payment method.",
    },
  });

  const unpaid = getOrderActionEligibility({
    ...pending,
    paymentStatus: "pending",
  });
  assert.equal(unpaid.confirmOrder.available, false);
  assert.match(unpaid.confirmOrder.reason, /Payment/);

  const inventoryNotReady = getOrderActionEligibility({
    ...pending,
    fulfilmentStatus: "reserved",
  });
  assert.equal(inventoryNotReady.confirmOrder.available, false);
  assert.match(inventoryNotReady.confirmOrder.reason, /fulfilment/);

  const attemptedBooking = getOrderActionEligibility(pending, {
    hasShipmentAttempt: true,
  });
  assert.equal(attemptedBooking.cancelOrder.available, false);
  assert.match(attemptedBooking.cancelOrder.reason, /booking attempt/);

  const cancelled = getOrderActionEligibility({
    ...pending,
    orderStatus: "cancelled",
  });
  assert.equal(cancelled.cancelOrder.available, false);
  assert.match(cancelled.cancelOrder.reason, /cannot be reopened/);
});

test("refund review requires a captured Razorpay payment reference and verified provider balance", () => {
  const capturedOrder = {
    paymentMethod: "Razorpay",
    paymentStatus: "paid",
    paymentCaptureStatus: "captured",
    razorpayPaymentId: "pay_test_reference",
  };
  const candidate = getOrderActionEligibility(capturedOrder).refundReview;
  assert.equal(candidate.eligible, true);
  assert.match(candidate.reason, /Verify the provider refund balance/);

  const missingReference = getOrderActionEligibility({
    ...capturedOrder,
    razorpayPaymentId: null,
  }).refundReview;
  assert.equal(missingReference.eligible, false);
  assert.match(missingReference.reason, /reference is missing/);
});

test("admin action eligibility remains separate from status filters across the lifecycle", () => {
  const expected = [
    ["pending", true, true],
    ["confirmed", false, true],
    ["processing", false, true],
    ["shipped", false, false],
    ["delivered", false, false],
    ["cancelled", false, false],
  ];

  for (const [orderStatus, canConfirm, canCancel] of expected) {
    const eligibility = getOrderActionEligibility({
      orderStatus,
      paymentStatus: "paid",
      reservationRequired: false,
    });
    assert.equal(eligibility.confirmOrder.available, canConfirm, orderStatus);
    assert.equal(eligibility.cancelOrder.available, canCancel, orderStatus);
  }
});
