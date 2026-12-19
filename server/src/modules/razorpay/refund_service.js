const crypto = require("crypto");
const mongoose = require("mongoose");

const Order = require("../orders/order_model");
const Shipment = require("../shipping/shipment_model");
const WarehouseReturnCase = require("../returns/warehouse_return_case_model");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const PaymentRefund = require("./refund_model");
const RefundWebhookEvent = require("./refund_webhook_event_model");
const { createRazorpayRefundProvider } = require("./razorpay_refund_provider");
const {
  REFUND_EXECUTION_DISABLED_REASON,
  isRazorpayRefundEnabled,
} = require("./refund_feature_flag");
const {
  RefundValidationError,
  calculateSuggestedRefund,
  validateApprovedRefund,
  validateDeductions,
} = require("./refund_calculations");

const FINAL_STATUSES = new Set(["processed", "failed"]);

class RefundOperationError extends Error {
  constructor(message, code, statusCode = 400) {
    super(message);
    this.name = "RefundOperationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const isValidProviderRefund = (refund, paymentId) =>
  Boolean(
    refund &&
      typeof refund.id === "string" &&
      refund.id &&
      typeof paymentId === "string" &&
      paymentId &&
      refund.payment_id === paymentId &&
      Number.isSafeInteger(Number(refund.amount)) &&
      Number(refund.amount) > 0 &&
      ["pending", "processed", "failed"].includes(refund.status) &&
      (!refund.currency || refund.currency === "INR")
  );

const parseProviderRefunds = (refunds, paymentId) => {
  if (!Array.isArray(refunds) || !refunds.every((refund) =>
    isValidProviderRefund(refund, paymentId)
  )) {
    throw new RefundOperationError(
      "Razorpay returned refund history that could not be verified.",
      "RAZORPAY_REFUND_HISTORY_INVALID",
      502
    );
  }
  return refunds;
};

const providerRefundMatchesRecord = (providerRefund, record) =>
  providerRefund.id === record.providerRefundId ||
  providerRefund.receipt === record.providerReceipt;

const summarizeRefunds = ({
  capturedAmountPaise,
  paymentAmountRefundedPaise,
  providerRefunds,
  localRefunds,
}) => {
  const processedFromList = providerRefunds
    .filter((refund) => refund.status === "processed")
    .reduce((sum, refund) => sum + Number(refund.amount), 0);
  const pendingFromList = providerRefunds
    .filter((refund) => refund.status === "pending")
    .reduce((sum, refund) => sum + Number(refund.amount), 0);
  let localProcessedNotInList = 0;
  let localReservedNotInList = 0;
  let hasUnknown = false;
  let hasFailed = providerRefunds.some((refund) => refund.status === "failed");
  let localRecordMismatch = false;

  for (const localRefund of localRefunds) {
    const matchingProviderRefund = providerRefunds.find((providerRefund) =>
      providerRefundMatchesRecord(providerRefund, localRefund)
    );
    if (matchingProviderRefund) {
      if (
        Number(matchingProviderRefund.amount) !== localRefund.finalAmountPaise ||
        (localRefund.providerRefundId &&
          matchingProviderRefund.id !== localRefund.providerRefundId) ||
        (matchingProviderRefund.receipt &&
          matchingProviderRefund.receipt !== localRefund.providerReceipt)
      ) {
        localRecordMismatch = true;
      }
      continue;
    }

    if (localRefund.status === "processed") {
      localProcessedNotInList += localRefund.finalAmountPaise;
    } else if (localRefund.balanceReserved) {
      localReservedNotInList += localRefund.finalAmountPaise;
      hasUnknown ||= localRefund.status === "unknown";
    } else if (localRefund.status === "failed") {
      hasFailed = true;
    }
  }

  const processedRefundsPaise = Math.max(
    Number(paymentAmountRefundedPaise),
    processedFromList + localProcessedNotInList
  );
  const reservedRefundsPaise = pendingFromList + localReservedNotInList;
  const providerAmountMismatch =
    processedFromList !== Number(paymentAmountRefundedPaise);
  const balanceInvalid =
    processedRefundsPaise + reservedRefundsPaise > capturedAmountPaise;
  const remainingRefundableBalancePaise = Math.max(
    0,
    capturedAmountPaise - processedRefundsPaise - reservedRefundsPaise
  );

  let status = "not_refunded";
  if (
    providerAmountMismatch ||
    localRecordMismatch ||
    balanceInvalid ||
    hasUnknown
  ) {
    status = "reconciliation_required";
  } else if (reservedRefundsPaise > 0) {
    status = "refund_pending";
  } else if (processedRefundsPaise >= capturedAmountPaise) {
    status = "fully_refunded";
  } else if (processedRefundsPaise > 0) {
    status = "partially_refunded";
  } else if (hasFailed) {
    status = "refund_failed";
  }

  return {
    processedRefundsPaise,
    reservedRefundsPaise,
    remainingRefundableBalancePaise,
    status,
    providerAmountMismatch,
    localRecordMismatch,
    balanceInvalid,
  };
};

const toPublicRefund = (refund) => ({
  id: String(refund._id),
  amountPaise: refund.finalAmountPaise,
  status: refund.status,
  reason: refund.reason,
  createdAt: refund.createdAt,
  providerRefundId: refund.providerRefundId,
  reconciliationHistory: refund.reconciliationHistory.map((entry) => ({
    outcome: entry.outcome,
    providerStatus: entry.providerStatus,
    recordedAt: entry.recordedAt,
  })),
});

const getVerifiedRtoCostPaise = (returnCases) => {
  const expenses = returnCases.flatMap((returnCase) =>
    (returnCase.rtoExpenseEvidence || []).filter(
      (expense) => expense.currency === "INR"
    )
  );
  if (!expenses.length) return null;
  const total = expenses.reduce((sum, expense) => sum + expense.amountMinor, 0);
  return Number.isSafeInteger(total) ? total : null;
};

const getShipmentExpenses = (shipments, returnCases = []) => {
  const verifiedForwardCourierCosts = shipments
    .filter(
      (shipment) =>
        Number.isFinite(shipment.actualCourierCost?.amount) &&
        shipment.actualCourierCost.amount >= 0 &&
        shipment.actualCourierCost.currency === "INR"
    )
    .map((shipment) => ({
      amount: shipment.actualCourierCost.amount,
      currency: shipment.actualCourierCost.currency,
    }));
  const incompleteForwardCostCount =
    shipments.length - verifiedForwardCourierCosts.length;
  const knownForwardCostPaise = verifiedForwardCourierCosts.reduce(
    (total, cost) => total + Math.round(cost.amount * 100),
    0
  );
  return {
    verifiedForwardCourierCostPaise:
      verifiedForwardCourierCosts.length > 0 ? knownForwardCostPaise : null,
    verifiedForwardCourierCostPackageCount: verifiedForwardCourierCosts.length,
    incompleteForwardCostCount,
    shipmentCount: shipments.length,
    rtoCourierCostPaise: getVerifiedRtoCostPaise(returnCases),
    rtoReceiptRecorded: returnCases.some(
      (returnCase) => returnCase.receipts?.length > 0
    ),
    returnInspectionRecorded: returnCases.some(
      (returnCase) => returnCase.inspections?.length > 0
    ),
  };
};

const toPublicReturnReview = (returnCase) => ({
  id: String(returnCase._id),
  sourceAwb: returnCase.sourceAwb,
  status: returnCase.status,
  receiptRecorded: Boolean(returnCase.receipts?.length),
  receiptClosed: Boolean(returnCase.receiptClosedAt),
  inspectionRecorded: Boolean(returnCase.inspections?.length),
  quantities: (returnCase.lines || []).reduce(
    (totals, line) => ({
      authorized: totals.authorized + line.authorizedReturnQuantity,
      received: totals.received + line.receivedQuantity,
      sellable: totals.sellable + line.sellableQuantity,
      damaged: totals.damaged + line.damagedQuantity,
      missing: totals.missing + line.missingQuantity,
      mismatched: totals.mismatched + line.mismatchedQuantity,
    }),
    {
      authorized: 0,
      received: 0,
      sellable: 0,
      damaged: 0,
      missing: 0,
      mismatched: 0,
    }
  ),
  rtoExpenses: (returnCase.rtoExpenseEvidence || []).map((expense) => ({
    amountMinor: expense.amountMinor,
    currency: expense.currency,
    description: expense.description,
    evidenceReferences: expense.evidenceReferences,
    verifiedAt: expense.verifiedAt,
  })),
});

const createRefundService = ({
  orderModel = Order,
  shipmentModel = Shipment,
  returnCaseModel = WarehouseReturnCase,
  refundModel = PaymentRefund,
  webhookEventModel = RefundWebhookEvent,
  providerFactory = createRazorpayRefundProvider,
  transactionRunner = runMongoTransaction,
  refundExecutionEnabled = isRazorpayRefundEnabled,
  now = () => new Date(),
} = {}) => {
  const getOrder = async (orderId, session = null) => {
    const query = orderModel.findById(orderId);
    if (session) query.session(session);
    const order = await query;
    if (!order) {
      throw new RefundOperationError("Order not found.", "ORDER_NOT_FOUND", 404);
    }
    return order;
  };

  const verifyOrderEligibility = (order, { allowLegacyRefunded = false } = {}) => {
    if (
      order.paymentMethod !== "Razorpay" ||
      (!allowLegacyRefunded && order.paymentStatus !== "paid") ||
      (allowLegacyRefunded &&
        !["paid", "refunded"].includes(order.paymentStatus)) ||
      order.paymentCaptureStatus !== "captured" ||
      !order.razorpayPaymentId ||
      !Number.isSafeInteger(order.paymentAmountPaise) ||
      order.paymentAmountPaise < 1
    ) {
      throw new RefundOperationError(
        "A paid, captured Razorpay payment with a verified amount is required.",
        "REFUND_PAYMENT_NOT_ELIGIBLE",
        409
      );
    }
  };

  const getProviderSnapshot = async (order) => {
    const provider = providerFactory();
    let payment;
    let providerRefunds;
    try {
      [payment, providerRefunds] = await Promise.all([
        provider.fetchPayment(order.razorpayPaymentId),
        provider.fetchRefunds(order.razorpayPaymentId),
      ]);
    } catch (error) {
      throw new RefundOperationError(
        "Razorpay payment and refund history could not be verified. No refund was submitted.",
        "RAZORPAY_BALANCE_UNAVAILABLE",
        503
      );
    }

    if (
      !payment ||
      payment.id !== order.razorpayPaymentId ||
      !Number.isSafeInteger(Number(payment.amount)) ||
      Number(payment.amount) !== order.paymentAmountPaise ||
      payment.currency !== "INR" ||
      !Number.isSafeInteger(Number(payment.amount_refunded)) ||
      Number(payment.amount_refunded) < 0 ||
      Number(payment.amount_refunded) > order.paymentAmountPaise ||
      !["captured", "refunded"].includes(payment.status)
    ) {
      throw new RefundOperationError(
        "Razorpay payment details do not match the saved captured payment.",
        "RAZORPAY_PAYMENT_VERIFICATION_FAILED",
        409
      );
    }
    return {
      provider,
      payment,
      providerRefunds: parseProviderRefunds(
        providerRefunds,
        order.razorpayPaymentId
      ),
    };
  };

  const getLocalRefunds = async (paymentId, session = null) => {
    const query = refundModel.find({ providerPaymentId: paymentId }).sort({
      createdAt: 1,
    });
    if (session) query.session(session);
    return query;
  };

  const summarize = (order, snapshot, localRefunds) => {
    const summary = summarizeRefunds({
      capturedAmountPaise: order.paymentAmountPaise,
      paymentAmountRefundedPaise: snapshot.payment.amount_refunded,
      providerRefunds: snapshot.providerRefunds,
      localRefunds,
    });
    const blockers = [];
    if (order.paymentStatus === "refunded") {
      blockers.push(
        "The order has a legacy refunded status; reconcile its provider refund history before any further refund."
      );
    }
    if (snapshot.payment.status !== "captured") {
      blockers.push("The Razorpay payment is not currently captured.");
    }
    if (summary.providerAmountMismatch) {
      blockers.push(
        "Razorpay's captured refund total does not match the listed processed refunds."
      );
    }
    if (summary.localRecordMismatch) {
      blockers.push(
        "A provider refund does not match the approved local refund record."
      );
    }
    if (summary.balanceInvalid) {
      blockers.push("Processed and pending refunds exceed the captured payment.");
    }
    if (summary.status === "reconciliation_required") {
      blockers.push(
        "An uncertain or inconsistent refund requires reconciliation before further action."
      );
    }
    if (summary.processedRefundsPaise >= order.paymentAmountPaise) {
      blockers.push("The captured payment has no remaining refundable balance.");
    } else if (summary.remainingRefundableBalancePaise < 100) {
      blockers.push(
        "The remaining refundable balance is below Razorpay's ₹1.00 minimum."
      );
    }
    const executionEnabled = refundExecutionEnabled();
    const executionDisabledReason = executionEnabled
      ? null
      : REFUND_EXECUTION_DISABLED_REASON;
    return {
      ...summary,
      capturedAmountPaise: order.paymentAmountPaise,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      providerPaymentStatus: snapshot.payment.status,
      providerAmountRefundedPaise: Number(snapshot.payment.amount_refunded),
      refunds: localRefunds.map(toPublicRefund),
      blockers: executionDisabledReason
        ? [...blockers, executionDisabledReason]
        : blockers,
      refundExecutionEnabled: executionEnabled,
      refundExecutionDisabledReason: executionDisabledReason,
      canSubmitRefund:
        executionEnabled &&
        blockers.length === 0 &&
        summary.remainingRefundableBalancePaise >= 100,
    };
  };

  const getAdminSummary = async (orderId) => {
    const order = await getOrder(orderId);
    const [shipments, returnCases] = await Promise.all([
      shipmentModel.find({ order: order._id }),
      returnCaseModel.find({ order: order._id }).sort({ createdAt: 1 }),
    ]);
    const returnReview = returnCases.map(toPublicReturnReview);
    const shipmentExpenses = getShipmentExpenses(shipments, returnCases);
    const eligible =
      order.paymentMethod === "Razorpay" &&
      Boolean(order.razorpayPaymentId) &&
      order.paymentCaptureStatus === "captured" &&
      ["paid", "refunded"].includes(order.paymentStatus) &&
      Number.isSafeInteger(order.paymentAmountPaise);
    if (!eligible) {
      const executionEnabled = refundExecutionEnabled();
      return {
        eligible: false,
        blockers: [
          order.paymentMethod !== "Razorpay"
            ? "Refund execution is not prepared for this payment method."
            : !order.razorpayPaymentId
              ? "A Razorpay payment reference is unavailable."
              : order.paymentCaptureStatus !== "captured"
                ? "The Razorpay payment is not recorded as captured."
                : !["paid", "refunded"].includes(order.paymentStatus)
                  ? "The order payment status is not eligible for refund review."
                : "A verified captured payment amount is unavailable.",
          ...(!executionEnabled ? [REFUND_EXECUTION_DISABLED_REASON] : []),
        ],
        refundExecutionEnabled: executionEnabled,
        refundExecutionDisabledReason: executionEnabled
          ? null
          : REFUND_EXECUTION_DISABLED_REASON,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        capturedAmountPaise: null,
        processedRefundsPaise: null,
        reservedRefundsPaise: null,
        remainingRefundableBalancePaise: null,
        status:
          order.paymentStatus === "refunded"
            ? "reconciliation_required"
            : "not_refunded",
        refunds: [],
        originalCustomerShippingCharge: order.customerShippingCharge ?? null,
        shipmentExpenses,
        returnCases: returnReview,
      };
    }

    verifyOrderEligibility(order, { allowLegacyRefunded: true });
    const snapshot = await getProviderSnapshot(order);
    const localRefunds = await getLocalRefunds(order.razorpayPaymentId);
    const summary = summarize(order, snapshot, localRefunds);
    return {
      eligible: true,
      ...summary,
      originalCustomerShippingCharge: order.customerShippingCharge ?? null,
      shipmentExpenses,
      returnCases: returnReview,
    };
  };

  const applyProviderRefund = (refund, providerRefund, outcome) => {
    if (!isValidProviderRefund(providerRefund, refund.providerPaymentId)) {
      refund.status = "unknown";
      refund.balanceReserved = true;
      refund.submissionLock = false;
      refund.reconciliationHistory.push({
        outcome: "provider_mismatch",
        recordedAt: now(),
      });
      return false;
    }
    if (
      Number(providerRefund.amount) !== refund.finalAmountPaise ||
      (providerRefund.receipt &&
        providerRefund.receipt !== refund.providerReceipt)
    ) {
      refund.providerRefundId = providerRefund.id;
      refund.status = "unknown";
      refund.balanceReserved = true;
      refund.submissionLock = false;
      refund.reconciliationHistory.push({
        outcome: "provider_mismatch",
        providerRefundId: providerRefund.id,
        providerStatus: providerRefund.status,
        recordedAt: now(),
      });
      return false;
    }
    if (!FINAL_STATUSES.has(refund.status)) {
      refund.providerRefundId = providerRefund.id;
      refund.status = providerRefund.status;
      refund.balanceReserved = providerRefund.status === "pending";
    }
    refund.submissionLock = false;
    refund.reconciliationHistory.push({
      outcome,
      providerRefundId: providerRefund.id,
      providerStatus: providerRefund.status,
      recordedAt: now(),
    });
    return true;
  };

  const markFullPaymentRefundedIfVerified = async (
    order,
    providerRefunds,
    currentRefund,
    session
  ) => {
    const allProviderRefunds = providerRefunds.filter(
      (refund) => refund.status === "processed"
    );
    const knownProviderRefundIds = new Set(
      allProviderRefunds.map((refund) => refund.id)
    );
    const locallyProcessed = await refundModel
      .find({
        providerPaymentId: order.razorpayPaymentId,
        status: "processed",
      })
      .session(session);
    for (const localRefund of locallyProcessed) {
      if (
        localRefund.providerRefundId &&
        !knownProviderRefundIds.has(localRefund.providerRefundId)
      ) {
        knownProviderRefundIds.add(localRefund.providerRefundId);
        allProviderRefunds.push({
          id: localRefund.providerRefundId,
          amount: localRefund.finalAmountPaise,
        });
      }
    }
    const processedTotal = allProviderRefunds.reduce(
      (total, refund) => total + Number(refund.amount),
      0
    );
    if (
      processedTotal === order.paymentAmountPaise &&
      currentRefund?.status === "processed"
    ) {
      await orderModel.updateOne(
        { _id: order._id, paymentStatus: { $ne: "refunded" } },
        { $set: { paymentStatus: "refunded" } },
        { session }
      );
    }
  };

  const submitRefund = async (orderId, adminId, input) => {
    if (!refundExecutionEnabled()) {
      const error = new RefundOperationError(
        REFUND_EXECUTION_DISABLED_REASON,
        "REFUND_EXECUTION_DISABLED",
        503
      );
      throw error;
    }
    const order = await getOrder(orderId);
    verifyOrderEligibility(order);
    const snapshot = await getProviderSnapshot(order);
    const localRefunds = await getLocalRefunds(order.razorpayPaymentId);
    const currentSummary = summarize(order, snapshot, localRefunds);
    if (currentSummary.blockers.length) {
      throw new RefundOperationError(
        currentSummary.blockers[0],
        "REFUND_RECONCILIATION_REQUIRED",
        409
      );
    }

    const deductionTotalPaise = validateDeductions(input);
    const suggestedAmountPaise = calculateSuggestedRefund(
      currentSummary.remainingRefundableBalancePaise,
      deductionTotalPaise
    );
    validateApprovedRefund({
      finalAmountPaise: input.finalAmountPaise,
      remainingBalancePaise: currentSummary.remainingRefundableBalancePaise,
      suggestedAmountPaise,
      overrideExplanation: input.overrideExplanation,
    });
    if (
      deductionTotalPaise > 0 &&
      (typeof input.deductionExplanation !== "string" ||
        !input.deductionExplanation.trim())
    ) {
      throw new RefundValidationError(
        "Explain the policy basis for the entered deductions.",
        "REFUND_DEDUCTION_EXPLANATION_REQUIRED"
      );
    }
    if (
      typeof input.reason !== "string" ||
      !input.reason.trim() ||
      input.reason.length > 500
    ) {
      throw new RefundValidationError(
        "A refund reason of at most 500 characters is required.",
        "INVALID_REFUND_REASON"
      );
    }
    if (
      typeof input.deductionExplanation !== "string" ||
      input.deductionExplanation.length > 1000 ||
      typeof input.overrideExplanation !== "string" ||
      input.overrideExplanation.length > 1000
    ) {
      throw new RefundValidationError(
        "Refund explanations must be text of at most 1000 characters.",
        "INVALID_REFUND_EXPLANATION"
      );
    }
    if (typeof input.adminNotes !== "string" || input.adminNotes.length > 2000) {
      throw new RefundValidationError(
        "Internal notes must be 2000 characters or fewer.",
        "INVALID_REFUND_NOTES"
      );
    }

    const refundId = new mongoose.Types.ObjectId();
    const idempotencyKey = crypto.randomUUID();
    const providerReceipt = `refund_${refundId.toString()}`;
    let refund;
    try {
      refund = await transactionRunner(async (session) => {
        const freshOrder = await getOrder(orderId, session);
        verifyOrderEligibility(freshOrder);
        if (
          freshOrder.razorpayPaymentId !== order.razorpayPaymentId ||
          freshOrder.paymentAmountPaise !== order.paymentAmountPaise
        ) {
          throw new RefundOperationError(
            "The saved payment changed during refund approval.",
            "REFUND_PAYMENT_CHANGED",
            409
          );
        }
        const freshLocalRefunds = await getLocalRefunds(
          freshOrder.razorpayPaymentId,
          session
        );
        const freshSummary = summarize(freshOrder, snapshot, freshLocalRefunds);
        if (
          freshSummary.blockers.length ||
          input.finalAmountPaise > freshSummary.remainingRefundableBalancePaise
        ) {
          throw new RefundOperationError(
            "The verified refundable balance changed. Refresh the refund review.",
            "REFUND_BALANCE_CHANGED",
            409
          );
        }
        const existingSubmission = freshLocalRefunds.find(
          (entry) => entry.submissionLock
        );
        if (existingSubmission) {
          throw new RefundOperationError(
            "Another refund request for this payment is being submitted.",
            "REFUND_SUBMISSION_IN_PROGRESS",
            409
          );
        }

        const created = new refundModel({
          _id: refundId,
          order: freshOrder._id,
          providerPaymentId: freshOrder.razorpayPaymentId,
          capturedAmountPaise: freshOrder.paymentAmountPaise,
          forwardDeliveryDeductionPaise: input.forwardDeliveryDeductionPaise,
          rtoDeductionPaise: input.rtoDeductionPaise,
          otherDeductionPaise: input.otherDeductionPaise,
          suggestedAmountPaise,
          finalAmountPaise: input.finalAmountPaise,
          deductionExplanation: input.deductionExplanation?.trim() || "",
          overrideExplanation: input.overrideExplanation?.trim() || "",
          reason: input.reason.trim(),
          adminNotes: input.adminNotes.trim(),
          requestedBy: adminId,
          approvedBy: adminId,
          idempotencyKey,
          providerReceipt,
          status: "requested",
          balanceReserved: true,
          submissionLock: true,
          reconciliationHistory: [{ outcome: "request_started", recordedAt: now() }],
        });
        await created.save({ session });
        return created;
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new RefundOperationError(
          "A refund submission for this payment is already in progress.",
          "REFUND_SUBMISSION_IN_PROGRESS",
          409
        );
      }
      throw error;
    }

    refund.status = "submitting";
    await refund.save();
    let providerResponse;
    try {
      providerResponse = await snapshot.provider.createRefund(
        refund.providerPaymentId,
        {
          amount: refund.finalAmountPaise,
          receipt: refund.providerReceipt,
        },
        refund.idempotencyKey
      );
    } catch (error) {
      const responseStatus = error?.response?.status;
      const confirmedRejection = [400, 401, 403, 422].includes(responseStatus);
      refund.status = confirmedRejection ? "failed" : "unknown";
      refund.balanceReserved = !confirmedRejection;
      refund.submissionLock = false;
      refund.reconciliationHistory.push({
        outcome: confirmedRejection ? "provider_failed" : "request_unknown",
        recordedAt: now(),
      });
      await refund.save();
      return {
        refund: toPublicRefund(refund),
        requiresReconciliation: !confirmedRejection,
        message: confirmedRejection
          ? "Razorpay rejected the refund request."
          : "The refund request outcome is unknown. Reconcile it before taking further action.",
      };
    }

    const valid = isValidProviderRefund(
      providerResponse,
      refund.providerPaymentId
    );
    await transactionRunner(async (session) => {
      const currentRefund = await refundModel.findById(refund._id).session(session);
      const currentOrder = await getOrder(orderId, session);
      applyProviderRefund(
        currentRefund,
        providerResponse,
        valid && providerResponse.status === "pending"
          ? "provider_pending"
          : valid && providerResponse.status === "processed"
            ? "provider_processed"
            : valid
              ? "provider_failed"
              : "provider_mismatch"
      );
      await currentRefund.save({ session });
      if (valid) {
        await markFullPaymentRefundedIfVerified(
          currentOrder,
          snapshot.providerRefunds,
          currentRefund,
          session
        );
      }
      refund = currentRefund;
    });
    return {
      refund: toPublicRefund(refund),
      requiresReconciliation: refund.status === "unknown",
      message:
        refund.status === "unknown"
          ? "The Razorpay response could not be matched safely. Reconcile this refund before further action."
          : "Refund request submitted to Razorpay.",
    };
  };

  const reconcileRefund = async (orderId, refundId) => {
    const order = await getOrder(orderId);
    if (!order.razorpayPaymentId) {
      throw new RefundOperationError(
        "The saved Razorpay payment reference is unavailable.",
        "REFUND_PAYMENT_NOT_ELIGIBLE",
        409
      );
    }
    const refund = await refundModel.findOne({
      _id: refundId,
      order: order._id,
      providerPaymentId: order.razorpayPaymentId,
    });
    if (!refund) {
      throw new RefundOperationError("Refund not found.", "REFUND_NOT_FOUND", 404);
    }
    if (refund.status === "failed" || refund.status === "processed") {
      return { refund: toPublicRefund(refund), reconciled: true };
    }

    const provider = providerFactory();
    let providerRefund;
    let providerRefunds;
    try {
      [providerRefunds, providerRefund] = await Promise.all([
        provider.fetchRefunds(refund.providerPaymentId),
        refund.providerRefundId
          ? provider.fetchRefund(refund.providerPaymentId, refund.providerRefundId)
          : Promise.resolve(null),
      ]);
    } catch (error) {
      throw new RefundOperationError(
        "Razorpay refund history is unavailable. The refund remains reserved.",
        "RAZORPAY_RECONCILIATION_UNAVAILABLE",
        503
      );
    }
    const parsedRefunds = parseProviderRefunds(
      providerRefunds,
      refund.providerPaymentId
    );
    providerRefund =
      providerRefund ||
      parsedRefunds.find(
        (entry) =>
          entry.id === refund.providerRefundId ||
          entry.receipt === refund.providerReceipt
      ) ||
      null;

    await transactionRunner(async (session) => {
      const currentRefund = await refundModel.findById(refund._id).session(session);
      const currentOrder = await getOrder(orderId, session);
      if (providerRefund) {
        applyProviderRefund(currentRefund, providerRefund, "reconciled");
      } else {
        currentRefund.status = "unknown";
        currentRefund.balanceReserved = true;
        currentRefund.submissionLock = false;
        currentRefund.reconciliationHistory.push({
          outcome: "not_found",
          recordedAt: now(),
        });
      }
      await currentRefund.save({ session });
      if (providerRefund?.status === "processed") {
        await markFullPaymentRefundedIfVerified(
          currentOrder,
          parsedRefunds,
          currentRefund,
          session
        );
      }
      refund.status = currentRefund.status;
      refund.balanceReserved = currentRefund.balanceReserved;
      refund.submissionLock = currentRefund.submissionLock;
      refund.providerRefundId = currentRefund.providerRefundId;
      refund.reconciliationHistory = currentRefund.reconciliationHistory;
    });
    return {
      refund: toPublicRefund(refund),
      reconciled: Boolean(providerRefund),
    };
  };

  const processRefundWebhook = async ({
    eventId,
    eventType,
    refundEntity,
  }) => {
    if (
      typeof eventId !== "string" ||
      !eventId.trim() ||
      eventId.length > 255 ||
      !["refund.created", "refund.processed", "refund.failed", "refund.speed_changed"].includes(
        eventType
      ) ||
      !refundEntity ||
      !isValidProviderRefund(refundEntity, refundEntity.payment_id)
    ) {
      throw new RefundOperationError(
        "Refund webhook event is incomplete or invalid.",
        "INVALID_REFUND_WEBHOOK",
        400
      );
    }
    if (
      (eventType === "refund.created" && refundEntity.status !== "pending") ||
      (eventType === "refund.processed" && refundEntity.status !== "processed") ||
      (eventType === "refund.failed" && refundEntity.status !== "failed")
    ) {
      throw new RefundOperationError(
        "Refund webhook event type and provider status do not match.",
        "INVALID_REFUND_WEBHOOK",
        400
      );
    }

    try {
      return await transactionRunner(async (session) => {
        const existingEvent = await webhookEventModel
          .findOne({ eventId })
          .session(session);
        if (existingEvent) return { duplicate: true, processed: false };

        const refundMatch = [
          { providerRefundId: refundEntity.id },
          ...(typeof refundEntity.receipt === "string"
            ? [{ providerReceipt: refundEntity.receipt }]
            : []),
        ];
        const localRefund = await refundModel
          .findOne({
            providerPaymentId: refundEntity.payment_id,
            $or: refundMatch,
          })
          .session(session);
        const receipt = new webhookEventModel({
          eventId,
          eventType,
          providerPaymentId: refundEntity.payment_id,
          providerRefundId: refundEntity.id,
          outcome: localRefund ? "processed" : "ignored",
          receivedAt: now(),
          processedAt: now(),
        });
        if (!localRefund) {
          await receipt.save({ session });
          return { duplicate: false, processed: false };
        }

        if (
          Number(refundEntity.amount) !== localRefund.finalAmountPaise ||
          (refundEntity.receipt &&
            refundEntity.receipt !== localRefund.providerReceipt)
        ) {
          localRefund.status = "unknown";
          localRefund.balanceReserved = true;
          localRefund.submissionLock = false;
          localRefund.reconciliationHistory.push({
            outcome: "provider_mismatch",
            providerRefundId: refundEntity.id,
            providerStatus: refundEntity.status,
            recordedAt: now(),
          });
        } else if (!FINAL_STATUSES.has(localRefund.status)) {
          localRefund.providerRefundId = refundEntity.id;
          localRefund.status = refundEntity.status;
          localRefund.balanceReserved = refundEntity.status === "pending";
          localRefund.submissionLock = false;
          localRefund.reconciliationHistory.push({
            outcome: "webhook",
            providerRefundId: refundEntity.id,
            providerStatus: refundEntity.status,
            recordedAt: now(),
          });
        }
        await localRefund.save({ session });
        await receipt.save({ session });

        if (localRefund.status === "processed") {
          const order = await getOrder(localRefund.order, session);
          const processedRefunds = await refundModel
            .find({
              providerPaymentId: localRefund.providerPaymentId,
              status: "processed",
            })
            .session(session);
          const totalProcessed = processedRefunds.reduce(
            (total, entry) => total + entry.finalAmountPaise,
            0
          );
          if (totalProcessed === order.paymentAmountPaise) {
            await orderModel.updateOne(
              { _id: order._id, paymentStatus: { $ne: "refunded" } },
              { $set: { paymentStatus: "refunded" } },
              { session }
            );
          }
        }
        return { duplicate: false, processed: true };
      });
    } catch (error) {
      if (error?.code === 11000) return { duplicate: true, processed: false };
      throw error;
    }
  };

  return {
    getAdminSummary,
    processRefundWebhook,
    reconcileRefund,
    submitRefund,
  };
};

module.exports = {
  RefundOperationError,
  createRefundService,
  summarizeRefunds,
};
