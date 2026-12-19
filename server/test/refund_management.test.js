const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  RefundValidationError,
  calculateSuggestedRefund,
  validateApprovedRefund,
  validateDeductions,
} = require("../src/modules/razorpay/refund_calculations");
const {
  createRefundService,
  summarizeRefunds,
} = require("../src/modules/razorpay/refund_service");
const PaymentRefund = require("../src/modules/razorpay/refund_model");
const RefundWebhookEvent = require(
  "../src/modules/razorpay/refund_webhook_event_model"
);
const {
  createRazorpayPaymentClient,
  createRazorpayRefundApiClient,
  verifyWebhookSignature,
} = require("../src/modules/razorpay/razorpay_service");
const axios = require("axios");
const {
  REFUND_EXECUTION_DISABLED_REASON,
  isRazorpayRefundEnabled,
} = require("../src/modules/razorpay/refund_feature_flag");
const { createRazorpayRefundProvider } = require(
  "../src/modules/razorpay/razorpay_refund_provider"
);
const {
  classifyDeclaredIndex,
  getTopologyReport,
  hasPrivilege,
} = require("../src/scripts/provision_refund_collections");

const makeQuery = (value) => ({
  session() {
    return this;
  },
  sort() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const makeFixture = ({
  providerRefundStatus = "processed",
  refundExecutionEnabled = () => true,
  returnCases = [],
} = {}) => {
  const state = {
    order: {
      _id: "order-1",
      paymentMethod: "Razorpay",
      paymentStatus: "paid",
      paymentCaptureStatus: "captured",
      paymentAmountPaise: 1000,
      razorpayPaymentId: "pay-1",
      customerShippingCharge: 0,
      orderStatus: "cancelled",
    },
    refunds: [],
    webhookEvents: [],
    providerRefunds: [],
    providerPayment: {
      id: "pay-1",
      amount: 1000,
      amount_refunded: 0,
      currency: "INR",
      status: "captured",
    },
    providerCalls: [],
    providerFactoryCalls: 0,
    nextRefund: 1,
  };

  const matches = (document, filter) => {
    if (!document) return false;
    return Object.entries(filter).every(([key, value]) => {
      if (key === "$or") {
        return value.some((condition) => matches(document, condition));
      }
      if (value && typeof value === "object" && "$ne" in value) {
        return document[key] !== value.$ne;
      }
      return String(document[key]) === String(value);
    });
  };

  class MockRefund {
    constructor(fields) {
      Object.assign(this, fields);
      this._id = fields._id?.toString() || `refund-${state.nextRefund++}`;
      this.createdAt = fields.createdAt || new Date("2026-03-01T00:00:00.000Z");
      this.reconciliationHistory = fields.reconciliationHistory || [];
    }

    async save() {
      if (
        this.submissionLock &&
        state.refunds.some(
          (existing) =>
            existing.providerPaymentId === this.providerPaymentId &&
            existing.submissionLock &&
            String(existing._id) !== String(this._id)
        )
      ) {
        const duplicate = new Error("duplicate submission lock");
        duplicate.code = 11000;
        throw duplicate;
      }
      const current = state.refunds.find(
        (entry) => String(entry._id) === String(this._id)
      );
      if (current) Object.assign(current, this);
      else state.refunds.push(this);
      return this;
    }
  }
  MockRefund.find = (filter) =>
    makeQuery(state.refunds.filter((refund) => matches(refund, filter)));
  MockRefund.findOne = (filter) =>
    makeQuery(state.refunds.find((refund) => matches(refund, filter)) || null);
  MockRefund.findById = (id) =>
    makeQuery(
      state.refunds.find((refund) => String(refund._id) === String(id)) || null
    );

  class MockWebhookEvent {
    constructor(fields) {
      Object.assign(this, fields);
    }
    async save() {
      if (state.webhookEvents.some((entry) => entry.eventId === this.eventId)) {
        const duplicate = new Error("duplicate event");
        duplicate.code = 11000;
        throw duplicate;
      }
      state.webhookEvents.push(this);
      return this;
    }
  }
  MockWebhookEvent.findOne = (filter) =>
    makeQuery(
      state.webhookEvents.find((entry) => matches(entry, filter)) || null
    );

  const orderModel = {
    findById: () => makeQuery(state.order),
    async updateOne(_filter, update) {
      Object.assign(state.order, update.$set || {});
      return { matchedCount: 1 };
    },
  };
  const shipmentModel = {
    find: () => makeQuery([]),
  };
  const returnCaseModel = {
    find: () => makeQuery(returnCases),
  };
  const provider = {
    async fetchPayment() {
      return { ...state.providerPayment };
    },
    async fetchRefunds() {
      return state.providerRefunds.map((refund) => ({ ...refund }));
    },
    async fetchRefund(paymentId, refundId) {
      return state.providerRefunds.find(
        (refund) => refund.payment_id === paymentId && refund.id === refundId
      );
    },
    async createRefund(paymentId, payload, idempotencyKey) {
      state.providerCalls.push({ paymentId, payload, idempotencyKey });
      if (state.createRefundError) throw state.createRefundError;
      const response = {
        id: `rfnd-${state.nextRefund++}`,
        payment_id: paymentId,
        amount: payload.amount,
        currency: "INR",
        status: providerRefundStatus,
        receipt: payload.receipt,
      };
      state.providerRefunds.push(response);
      if (response.status === "processed") {
        state.providerPayment.amount_refunded += response.amount;
        if (state.providerPayment.amount_refunded === state.providerPayment.amount) {
          state.providerPayment.status = "refunded";
        }
      }
      return response;
    },
  };
  const service = createRefundService({
    orderModel,
    shipmentModel,
    returnCaseModel,
    refundModel: MockRefund,
    webhookEventModel: MockWebhookEvent,
    providerFactory: () => {
      state.providerFactoryCalls += 1;
      return provider;
    },
    transactionRunner: async (operation) => operation({}),
    ...(refundExecutionEnabled
      ? { refundExecutionEnabled }
      : {}),
  });

  const input = (overrides = {}) => ({
    forwardDeliveryDeductionPaise: 0,
    rtoDeductionPaise: 0,
    otherDeductionPaise: 0,
    deductionExplanation: "",
    finalAmountPaise: 500,
    overrideExplanation: "",
    reason: "Customer-approved partial refund",
    adminNotes: "Reviewed order policy.",
    ...overrides,
  });

  return { input, service, state };
};

test("refund calculation uses integer paise and requires explanation for overrides", () => {
  const deductions = validateDeductions({
    forwardDeliveryDeductionPaise: 125,
    rtoDeductionPaise: 75,
    otherDeductionPaise: 0,
  });
  assert.equal(calculateSuggestedRefund(1000, deductions), 800);
  assert.throws(
    () =>
      validateApprovedRefund({
        finalAmountPaise: 700,
        remainingBalancePaise: 1000,
        suggestedAmountPaise: 800,
      }),
    (error) =>
      error instanceof RefundValidationError &&
      error.code === "REFUND_OVERRIDE_EXPLANATION_REQUIRED"
  );
  assert.throws(
    () =>
      validateDeductions({
        forwardDeliveryDeductionPaise: -1,
        rtoDeductionPaise: 0,
        otherDeductionPaise: 0,
      }),
    /non-negative/
  );
});

test("refund execution is disabled when the feature flag is missing, false, or invalid", async () => {
  const previous = process.env.RAZORPAY_REFUND_ENABLED;
  try {
    for (const setting of [undefined, "false", "TRUE", "1", "true "]) {
      if (setting === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
      else process.env.RAZORPAY_REFUND_ENABLED = setting;
      assert.equal(isRazorpayRefundEnabled(), false);
      const { input, service, state } = makeFixture({
        refundExecutionEnabled: null,
      });
      await assert.rejects(
        service.submitRefund("order-1", "admin-1", input()),
        (error) =>
          error.code === "REFUND_EXECUTION_DISABLED" &&
          error.statusCode === 503 &&
          error.message === REFUND_EXECUTION_DISABLED_REASON
      );
      assert.equal(state.providerFactoryCalls, 0);
      assert.equal(state.providerCalls.length, 0);
    }
    process.env.RAZORPAY_REFUND_ENABLED = "true";
    assert.equal(isRazorpayRefundEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
    else process.env.RAZORPAY_REFUND_ENABLED = previous;
  }
});

test("the refund provider and its direct API client reject disabled refund POSTs", async () => {
  const priorCreate = axios.create;
  const priorKeyId = process.env.RAZORPAY_KEY_ID;
  const priorKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const priorRefundEnabled = process.env.RAZORPAY_REFUND_ENABLED;
  let postCalls = 0;
  process.env.RAZORPAY_KEY_ID = "test-key-id";
  process.env.RAZORPAY_KEY_SECRET = "test-key-secret";
  axios.create = () => ({
    get: async () => ({ data: {} }),
    post: async () => {
      postCalls += 1;
      return { data: {} };
    },
  });
  try {
    for (const setting of [undefined, "false", "TRUE", "1", "true "]) {
      if (setting === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
      else process.env.RAZORPAY_REFUND_ENABLED = setting;

      const provider = createRazorpayRefundProvider();
      await assert.rejects(
        provider.createRefund(
          "pay-1",
          { amount: 500, receipt: "refund_1" },
          "idempotency-key-1"
        ),
        (error) => error.code === "REFUND_EXECUTION_DISABLED"
      );
      const directClient = createRazorpayRefundApiClient();
      assert.throws(
        () => directClient.post("/payments/pay-1/refund", { amount: 500 }),
        (error) => error.code === "REFUND_EXECUTION_DISABLED"
      );
    }
    assert.equal(postCalls, 0);
  } finally {
    axios.create = priorCreate;
    if (priorKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = priorKeyId;
    if (priorKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = priorKeySecret;
    if (priorRefundEnabled === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
    else process.env.RAZORPAY_REFUND_ENABLED = priorRefundEnabled;
  }
});

test("normal Razorpay payment client construction is unaffected by the refund flag", () => {
  const priorKeyId = process.env.RAZORPAY_KEY_ID;
  const priorKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const priorRefundEnabled = process.env.RAZORPAY_REFUND_ENABLED;
  process.env.RAZORPAY_KEY_ID = "test-key-id";
  process.env.RAZORPAY_KEY_SECRET = "test-key-secret";
  delete process.env.RAZORPAY_REFUND_ENABLED;
  try {
    const paymentClient = createRazorpayPaymentClient();
    assert.equal(typeof paymentClient.orders.create, "function");
    assert.equal(typeof paymentClient.payments.fetch, "function");
  } finally {
    if (priorKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = priorKeyId;
    if (priorKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = priorKeySecret;
    if (priorRefundEnabled === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
    else process.env.RAZORPAY_REFUND_ENABLED = priorRefundEnabled;
  }
});

test("partial and multiple refunds submit explicit amounts and only full total changes payment status", async () => {
  const { input, service, state } = makeFixture();
  const first = await service.submitRefund("order-1", "admin-1", input({
    finalAmountPaise: 400,
    overrideExplanation: "Approved partial payment after review.",
  }));
  assert.equal(first.refund.status, "processed");
  assert.equal(state.providerCalls[0].payload.amount, 400);
  assert.match(state.providerCalls[0].idempotencyKey, /^[A-Za-z0-9_-]{10,}$/);
  assert.equal(state.order.paymentStatus, "paid");

  const second = await service.submitRefund("order-1", "admin-1", input({
    finalAmountPaise: 600,
    overrideExplanation: "Approved remaining balance after review.",
  }));
  assert.equal(second.refund.status, "processed");
  assert.equal(state.providerCalls[1].payload.amount, 600);
  assert.equal(state.order.paymentStatus, "refunded");
  assert.equal(state.refunds.length, 2);
});

test("deduction explanation, override explanation, minimum and balance are enforced before provider submission", async () => {
  const { input, service, state } = makeFixture();
  await assert.rejects(
    service.submitRefund(
      "order-1",
      "admin-1",
      input({
        forwardDeliveryDeductionPaise: 100,
        finalAmountPaise: 900,
      })
    ),
    (error) => error.code === "REFUND_DEDUCTION_EXPLANATION_REQUIRED"
  );
  await assert.rejects(
    service.submitRefund(
      "order-1",
      "admin-1",
      input({
        forwardDeliveryDeductionPaise: 100,
        deductionExplanation: "Allowed under the reviewed policy.",
        finalAmountPaise: 800,
      })
    ),
    (error) => error.code === "REFUND_OVERRIDE_EXPLANATION_REQUIRED"
  );
  await assert.rejects(
    service.submitRefund(
      "order-1",
      "admin-1",
      input({ finalAmountPaise: 50 })
    ),
    (error) => error.code === "INVALID_REFUND_AMOUNT"
  );
  await assert.rejects(
    service.submitRefund(
      "order-1",
      "admin-1",
      input({ finalAmountPaise: 1001 })
    ),
    (error) => error.code === "REFUND_BALANCE_EXCEEDED"
  );
  assert.equal(state.providerCalls.length, 0);
});

test("pending refunds reserve balance while allowing a smaller later approved refund", async () => {
  const { input, service, state } = makeFixture({
    providerRefundStatus: "pending",
  });
  const first = await service.submitRefund("order-1", "admin-1", input({
    finalAmountPaise: 600,
    overrideExplanation: "Partial refund approved after review.",
  }));
  assert.equal(first.refund.status, "pending");

  const summary = await service.getAdminSummary("order-1");
  assert.equal(summary.reservedRefundsPaise, 600);
  assert.equal(summary.remainingRefundableBalancePaise, 400);

  const second = await service.submitRefund("order-1", "admin-1", input({
    finalAmountPaise: 300,
    overrideExplanation: "Partial refund approved after review.",
  }));
  assert.equal(second.refund.status, "pending");
  assert.equal(state.providerCalls.length, 2);
});

test("uncertain provider outcomes reserve funds and reconciliation never resubmits", async () => {
  const { input, service, state } = makeFixture();
  const timeout = new Error("timed out");
  timeout.code = "ETIMEDOUT";
  state.createRefundError = timeout;

  const result = await service.submitRefund(
    "order-1",
    "admin-1",
    input({
      finalAmountPaise: 300,
      overrideExplanation: "Partial refund approved after review.",
    })
  );
  assert.equal(result.refund.status, "unknown");
  assert.equal(result.requiresReconciliation, true);
  assert.equal(state.providerCalls.length, 1);

  const reconciled = await service.reconcileRefund("order-1", result.refund.id);
  assert.equal(reconciled.reconciled, false);
  assert.equal(reconciled.refund.status, "unknown");
  assert.equal(state.providerCalls.length, 1);
  const summary = await service.getAdminSummary("order-1");
  assert.equal(summary.reservedRefundsPaise, 300);
  assert.ok(summary.blockers.length > 0);
});

test("duplicate submission locks prevent concurrent refund requests", async () => {
  const { input, service, state } = makeFixture();
  state.refunds.push({
    _id: "pending-refund",
    providerPaymentId: "pay-1",
    providerReceipt: "receipt-1",
    finalAmountPaise: 100,
    status: "submitting",
    balanceReserved: true,
    submissionLock: true,
    reconciliationHistory: [],
  });

  await assert.rejects(
    service.submitRefund(
      "order-1",
      "admin-1",
      input({
        finalAmountPaise: 500,
        overrideExplanation: "Partial refund approved after review.",
      })
    ),
    (error) => error.code === "REFUND_SUBMISSION_IN_PROGRESS"
  );
  assert.equal(state.providerCalls.length, 0);
});

test("refund webhooks deduplicate and out-of-order events do not regress a processed refund", async () => {
  const { input, service, state } = makeFixture({
    providerRefundStatus: "pending",
  });
  const created = await service.submitRefund(
    "order-1",
    "admin-1",
    input({
      finalAmountPaise: 500,
      overrideExplanation: "Partial refund approved after review.",
    })
  );
  const providerRefund = state.providerRefunds[0];
  const processedEntity = { ...providerRefund, status: "processed" };

  const firstEvent = await service.processRefundWebhook({
    eventId: "evt-1",
    eventType: "refund.processed",
    refundEntity: processedEntity,
  });
  assert.equal(firstEvent.processed, true);
  assert.equal(state.order.paymentStatus, "paid");

  const duplicate = await service.processRefundWebhook({
    eventId: "evt-1",
    eventType: "refund.processed",
    refundEntity: processedEntity,
  });
  assert.equal(duplicate.duplicate, true);

  const delayedCreated = await service.processRefundWebhook({
    eventId: "evt-2",
    eventType: "refund.created",
    refundEntity: { ...providerRefund, status: "pending" },
  });
  assert.equal(delayedCreated.processed, true);
  const record = state.refunds.find(
    (refund) => String(refund._id) === String(created.refund.id)
  );
  assert.equal(record.status, "processed");
  assert.equal(state.order.paymentStatus, "paid");
});

test("invalid refund webhook signatures are rejected", () => {
  const previous = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
  try {
    const body = Buffer.from('{"event":"refund.processed"}');
    const signature = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(body)
      .digest("hex");
    assert.doesNotThrow(() => verifyWebhookSignature(body, signature));
    assert.throws(() => verifyWebhookSignature(body, "invalid"));
    assert.throws(() => verifyWebhookSignature(body, undefined));
  } finally {
    if (previous === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previous;
  }
});

test("refund provider uses the documented endpoint, explicit amount, and idempotency header without network access", async () => {
  const priorCreate = axios.create;
  const priorKeyId = process.env.RAZORPAY_KEY_ID;
  const priorKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const priorRefundEnabled = process.env.RAZORPAY_REFUND_ENABLED;
  const calls = [];
  process.env.RAZORPAY_KEY_ID = "test-key-id";
  process.env.RAZORPAY_KEY_SECRET = "test-key-secret";
  process.env.RAZORPAY_REFUND_ENABLED = "true";
  axios.create = (configuration) => {
    assert.equal(configuration.baseURL, "https://api.razorpay.com/v1");
    assert.equal(configuration.auth.username, "test-key-id");
    assert.equal(configuration.auth.password, "test-key-secret");
    return {
      async post(path, body, options) {
        calls.push({ method: "POST", path, body, options });
        return { data: { id: "rfnd-1" } };
      },
      async get(path, options) {
        calls.push({ method: "GET", path, options });
        return {
          data:
            path === "/payments/pay-1/refunds"
              ? { count: 0, items: [] }
              : { id: "pay-1" },
        };
      },
    };
  };
  try {
    const provider = createRazorpayRefundProvider();
    await provider.fetchPayment("pay-1");
    await provider.fetchRefunds("pay-1");
    await provider.createRefund(
      "pay-1",
      { amount: 1250, receipt: "refund_123" },
      "key-1234567890"
    );
    assert.equal(calls[0].path, "/payments/pay-1");
    assert.equal(calls[1].path, "/payments/pay-1/refunds");
    assert.deepEqual(calls[1].options.params, { count: 100, skip: 0 });
    assert.equal(calls[2].path, "/payments/pay-1/refund");
    assert.equal(calls[2].body.amount, 1250);
    assert.equal(calls[2].options.headers["X-Refund-Idempotency"], "key-1234567890");
  } finally {
    axios.create = priorCreate;
    if (priorKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = priorKeyId;
    if (priorKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = priorKeySecret;
    if (priorRefundEnabled === undefined) delete process.env.RAZORPAY_REFUND_ENABLED;
    else process.env.RAZORPAY_REFUND_ENABLED = priorRefundEnabled;
  }
});

test("explicit provider rejection releases reservation and never changes order status", async () => {
  const { input, service, state } = makeFixture();
  const rejection = new Error("provider rejected request");
  rejection.response = { status: 422 };
  state.createRefundError = rejection;
  const result = await service.submitRefund(
    "order-1",
    "admin-1",
    input({
      finalAmountPaise: 500,
      overrideExplanation: "Approved partial refund after review.",
    })
  );
  assert.equal(result.refund.status, "failed");
  assert.equal(state.refunds[0].balanceReserved, false);
  assert.equal(state.order.paymentStatus, "paid");
});

test("failed refund webhooks release reservation without changing payment status", async () => {
  const { input, service, state } = makeFixture({
    providerRefundStatus: "pending",
  });
  const submitted = await service.submitRefund(
    "order-1",
    "admin-1",
    input({
      finalAmountPaise: 500,
      overrideExplanation: "Approved partial refund after review.",
    })
  );
  const providerRefund = state.providerRefunds[0];
  await service.processRefundWebhook({
    eventId: "evt-failed",
    eventType: "refund.failed",
    refundEntity: { ...providerRefund, status: "failed" },
  });
  const refund = state.refunds.find(
    (entry) => String(entry._id) === String(submitted.refund.id)
  );
  assert.equal(refund.status, "failed");
  assert.equal(refund.balanceReserved, false);
  assert.equal(state.order.paymentStatus, "paid");
});

test("historical non-Razorpay orders remain readable without provider access", async () => {
  const { service, state } = makeFixture();
  state.order.paymentMethod = "CashFree";
  const summary = await service.getAdminSummary("order-1");
  assert.equal(summary.eligible, false);
  assert.equal(summary.remainingRefundableBalancePaise, null);
});

test("admin refund summary reports the disabled flag and blocks confirmation", async () => {
  const { service, state } = makeFixture({
    refundExecutionEnabled: () => false,
  });
  const summary = await service.getAdminSummary("order-1");
  assert.equal(summary.refundExecutionEnabled, false);
  assert.equal(summary.canSubmitRefund, false);
  assert.ok(summary.blockers.includes(REFUND_EXECUTION_DISABLED_REASON));
  assert.equal(state.providerCalls.length, 0);
});

test("refund review summary shows only verified warehouse return and RTO evidence", async () => {
  const { service } = makeFixture({
    returnCases: [
      {
        _id: "return-1",
        sourceAwb: "AWB-001",
        status: "refund_review",
        receipts: [{}],
        receiptClosedAt: new Date("2026-03-01T00:00:00.000Z"),
        inspections: [{}],
        lines: [
          {
            authorizedReturnQuantity: 3,
            receivedQuantity: 2,
            sellableQuantity: 1,
            damagedQuantity: 1,
            missingQuantity: 1,
            mismatchedQuantity: 0,
          },
        ],
        rtoExpenseEvidence: [
          {
            amountMinor: 2400,
            currency: "INR",
            description: "Verified courier invoice",
            evidenceReferences: [{ reference: "invoice-1" }],
            verifiedAt: new Date("2026-03-01T00:00:00.000Z"),
          },
        ],
      },
    ],
  });
  const summary = await service.getAdminSummary("order-1");
  assert.equal(summary.shipmentExpenses.rtoCourierCostPaise, 2400);
  assert.equal(summary.shipmentExpenses.rtoReceiptRecorded, true);
  assert.equal(summary.shipmentExpenses.returnInspectionRecorded, true);
  assert.equal(summary.returnCases[0].quantities.missing, 1);
  assert.equal(summary.returnCases[0].rtoExpenses[0].amountMinor, 2400);
});

test("refund provisioning detects exact indexes and conflicts without changing them", () => {
  const declared = PaymentRefund.schema.indexes();
  assert.equal(declared.length, 4);
  assert.equal(RefundWebhookEvent.schema.indexes().length, 1);
  assert.equal(PaymentRefund.schema.options.autoIndex, false);
  assert.equal(PaymentRefund.schema.options.autoCreate, false);
  assert.equal(RefundWebhookEvent.schema.options.autoIndex, false);
  assert.equal(RefundWebhookEvent.schema.options.autoCreate, false);
  assert.equal(
    classifyDeclaredIndex(
      [{ providerPaymentId: 1 }, { unique: true, partialFilterExpression: { submissionLock: true } }],
      [{ key: { providerPaymentId: 1 }, unique: true, partialFilterExpression: { submissionLock: true } }]
    ),
    "present"
  );
  assert.equal(
    classifyDeclaredIndex(
      [{ providerPaymentId: 1 }, { unique: true, partialFilterExpression: { submissionLock: true } }],
      [{ key: { providerPaymentId: 1 }, unique: true, partialFilterExpression: { balanceReserved: true } }]
    ),
    "conflict"
  );
  assert.deepEqual(
    getTopologyReport({
      setName: "refund-rs",
      logicalSessionTimeoutMinutes: 30,
    }),
    {
      topology: "replica set (refund-rs)",
      sessionsAvailable: true,
      transactionsSupportedByTopology: true,
    }
  );
  assert.equal(
    getTopologyReport({ logicalSessionTimeoutMinutes: 30 })
      .transactionsSupportedByTopology,
    false
  );
  assert.equal(
    hasPrivilege(
      [
        {
          resource: { db: "market", collection: "paymentrefunds" },
          actions: ["createIndex"],
        },
      ],
      "createIndex",
      "market",
      "paymentrefunds"
    ),
    true
  );
});

test("refund summaries count pending reservations and reject provider over-refunds", () => {
  const summary = summarizeRefunds({
    capturedAmountPaise: 1000,
    paymentAmountRefundedPaise: 300,
    providerRefunds: [
      {
        id: "rfnd-1",
        payment_id: "pay-1",
        amount: 300,
        status: "processed",
      },
      {
        id: "rfnd-2",
        payment_id: "pay-1",
        amount: 400,
        status: "pending",
      },
    ],
    localRefunds: [],
  });
  assert.equal(summary.processedRefundsPaise, 300);
  assert.equal(summary.reservedRefundsPaise, 400);
  assert.equal(summary.remainingRefundableBalancePaise, 300);

  const overRefunded = summarizeRefunds({
    capturedAmountPaise: 1000,
    paymentAmountRefundedPaise: 1000,
    providerRefunds: [
      {
        id: "rfnd-1",
        payment_id: "pay-1",
        amount: 1000,
        status: "processed",
      },
      {
        id: "rfnd-2",
        payment_id: "pay-1",
        amount: 1,
        status: "pending",
      },
    ],
    localRefunds: [],
  });
  assert.equal(overRefunded.balanceInvalid, true);
  assert.equal(overRefunded.status, "reconciliation_required");
});
