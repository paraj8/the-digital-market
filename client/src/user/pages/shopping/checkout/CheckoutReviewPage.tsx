
import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  FiArrowLeft,
} from "react-icons/fi";

import {
  useLocation,
  useNavigate,
} from "react-router-dom";
import { getSessionUser } from "../../../../auth/authStorage";

import CheckoutHeader from "../../../components/checkout/CheckoutHeader";
import CheckoutDelivery from "../../../components/checkout/CheckoutDelivery";
import CheckoutReview from "../../../components/checkout/review/CheckoutReview";

import { useCheckout } from "../../../features/checkout/hooks/useCheckout";
import { useCashfree } from "../../../features/cashfree/hooks/useCashfree";
import { useRazorpay } from "../../../features/razorpay/hooks/useRazorpay";
import { openRazorpayCheckout } from "../../../features/razorpay/utils/razorpay";
import { useAvailableDiscounts } from "../../../features/discounts/hooks/useAvailableDiscounts";
import { calculateDiscountEstimate } from "../../../features/discounts/utils/calculateDiscountEstimate";
import {
  useShippingQuote,
} from "../../../features/checkout/hooks/useShippingQuote";
import { useShippingCheckoutStatus } from "../../../features/checkout/hooks/useShippingCheckoutStatus";
import { useCheckoutServiceability } from "../../../features/checkout/hooks/useCheckoutServiceability";
import { useShippingQuoteExpiry } from "../../../features/checkout/hooks/useShippingQuoteExpiry";
import type { ShippingQuoteResponse } from "../../../features/checkout/types/shipping";
import {
  buildShippingCheckoutRequest,
  getShippingChargeLabel,
  getShippingCheckoutKey,
  getShippingErrorMessage,
  getShippingQuoteErrorCode,
  hasPhysicalItems,
  isServiceabilityStateValid,
} from "../../../features/checkout/shippingCheckout";

function CheckoutReviewPage() {
  const { state } = useLocation();
  const navigate = useNavigate();

  /*
  ====================================
  CHECKOUT
  ====================================
  */

  const {
    items,
    selectedAddress,
    selectedAddressId,
    summary,
    placeOrder,
    isLoading,
    creatingOrder,
    orderError,
    paymentMethod,
  } = useCheckout(state);
  const {
    mutateAsync: requestShippingQuote,
    isPending: requestingShippingQuote,
    error: shippingQuoteRequestError,
  } = useShippingQuote();
  const shippingCheckoutStatus = useShippingCheckoutStatus();
  const isShippingCheckoutEnabled = shippingCheckoutStatus.enabled;
  const [shippingQuote, setShippingQuote] =
    useState<ShippingQuoteResponse | null>(
      state?.shippingQuote ?? null
    );
  const [shippingQuoteInputKey, setShippingQuoteInputKey] =
    useState<string | null>(
      state?.shippingQuoteInputKey ?? null
    );
  const [shippingQuoteError, setShippingQuoteError] =
    useState<string | null>(null);
  const checkoutMode =
    state?.mode === "buyNow" ? "buyNow" : "cart";
  const shippingRequest = useMemo(
    () =>
      buildShippingCheckoutRequest(
        selectedAddressId,
        checkoutMode,
        items
      ),
    [selectedAddressId, checkoutMode, items]
  );
  const currentShippingInputKey = useMemo(
    () =>
      shippingRequest
        ? getShippingCheckoutKey(
            shippingRequest,
            items,
            selectedAddress
          )
        : null,
    [shippingRequest, items, selectedAddress]
  );
  const requiresShipping = hasPhysicalItems(items);
  const {
    state: serviceabilityState,
    isChecking: checkingServiceability,
    verify: verifyServiceability,
  } = useCheckoutServiceability(
    shippingRequest,
    currentShippingInputKey,
    requiresShipping
  );
  const quoteExpired = useShippingQuoteExpiry(
    shippingQuote?._id,
    shippingQuote?.expiresAt
  );
  const currentQuoteIsValid =
    isShippingCheckoutEnabled &&
    shippingQuote !== null &&
    shippingQuoteInputKey === currentShippingInputKey &&
    !quoteExpired;

  const retryShippingQuote = async () => {
    if (!shippingRequest || !currentShippingInputKey) return;
    setShippingQuoteError(null);
    try {
      const refreshedQuote = await requestShippingQuote(shippingRequest);
      setShippingQuote(refreshedQuote);
      setShippingQuoteInputKey(currentShippingInputKey);
    } catch (error: unknown) {
      setShippingQuoteError(getShippingErrorMessage(error));
    }
  };

  useEffect(() => {
    if (
      !isShippingCheckoutEnabled ||
      !requiresShipping ||
      !shippingRequest ||
      !currentShippingInputKey ||
      !isServiceabilityStateValid(
        serviceabilityState,
        currentShippingInputKey,
        true
      ) ||
      (shippingQuote &&
        shippingQuoteInputKey === currentShippingInputKey &&
        !quoteExpired)
    ) {
      return;
    }

    let active = true;
    void requestShippingQuote(shippingRequest)
      .then((response) => {
        if (!active) return;
        setShippingQuoteError(null);
        setShippingQuote(response);
        setShippingQuoteInputKey(currentShippingInputKey);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setShippingQuoteError(getShippingErrorMessage(error));
      });

    return () => {
      active = false;
    };
  }, [
    currentShippingInputKey,
    isShippingCheckoutEnabled,
    quoteExpired,
    requestShippingQuote,
    requiresShipping,
    serviceabilityState,
    shippingQuote,
    shippingQuoteInputKey,
    shippingRequest,
  ]);
  const quotedShippingCharge =
    currentQuoteIsValid && shippingQuote
      ? shippingQuote.customerShippingCharge
      : 0;
  const reviewSummary = {
    ...summary,
    shipping: quotedShippingCharge,
    total: summary.total - summary.shipping + quotedShippingCharge,
  };
  const shippingLabel = isShippingCheckoutEnabled
    ? getShippingChargeLabel(
        shippingQuote,
        currentQuoteIsValid,
        requestingShippingQuote
      )
    : shippingCheckoutStatus.available
      ? requiresShipping
        ? "No separate shipping charge"
        : "Not required"
      : "Unavailable";
  const {
    data: availableDiscounts = [],
    isError: isDiscountQueryError,
    error: discountQueryError,
  } = useAvailableDiscounts();
  const estimatedDiscount = calculateDiscountEstimate(
    availableDiscounts,
    items.map((item) => ({
      productId: item.productId,
      categoryId: item.categoryId,
      sellingPrice: item.salePrice,
      quantity: item.quantity,
    })),
    Math.max(0, summary.subtotal - (Number(state?.couponDiscount) || 0))
  );

  /*
  ====================================
  CASHFREE
  ====================================
  */

  const {
    createPaymentOrder,
    openCheckout,
    creatingOrder:
      creatingCashfreeOrder,
    createError:
      cashfreeError,
  } = useCashfree();
  const {
    createPaymentOrder: createRazorpayPaymentOrder,
    verifyPayment: verifyRazorpayPayment,
    markPaymentFailed: markRazorpayPaymentFailed,
    creatingOrder: creatingRazorpayOrder,
    verifyingPayment: verifyingRazorpayPayment,
    createError: razorpayCreateError,
    verifyError: razorpayVerifyError,
  } = useRazorpay();

  /*
  ====================================
  BACK TO CHECKOUT
  ====================================
  */

  const handleBack = () => {
    if (isPaymentLoading) {
      return;
    }
    navigate("/checkout", {
      state,
    });
  };

  /*
  ====================================
  PAYMENT LOADING
  ====================================
  */

  const isPaymentLoading =
    creatingOrder ||
    creatingCashfreeOrder ||
    creatingRazorpayOrder ||
    verifyingRazorpayPayment ||
    checkingServiceability ||
    (requiresShipping &&
      !shippingCheckoutStatus.available &&
      !shippingCheckoutStatus.isError) ||
    (isShippingCheckoutEnabled && requestingShippingQuote);

  /*
  ====================================
  CONFIRM & PAY
  ====================================
  */

  const handleConfirm = async () => {
    /*
    Prevent duplicate clicks
    */

    if (
      isPaymentLoading ||
      (requiresShipping && !shippingCheckoutStatus.available)
    ) {
      return;
    }
    setShippingQuoteError(null);

    try {
      if (!selectedAddressId || !shippingRequest || !currentShippingInputKey) {
        return;
      }

      let activeServiceabilityEvidenceId:
        | string
        | undefined;
      if (requiresShipping) {
        const serviceabilityResponse = isServiceabilityStateValid(
          serviceabilityState,
          currentShippingInputKey,
          true,
          Date.now()
        )
          ? serviceabilityState.response
          : await verifyServiceability();
        if (!serviceabilityResponse) {
          return;
        }
        activeServiceabilityEvidenceId =
          serviceabilityResponse.serviceabilityEvidenceId;
      }

      let activeShippingQuoteId: string | undefined;
      if (isShippingCheckoutEnabled) {
        const quoteHasNotExpired =
          shippingQuote !== null &&
          new Date(shippingQuote.expiresAt).getTime() > Date.now();
        let validQuote =
          currentQuoteIsValid && quoteHasNotExpired
            ? shippingQuote
            : null;
        if (!validQuote) {
          setShippingQuoteError(null);
          validQuote =
            await requestShippingQuote(shippingRequest);
          setShippingQuote(validQuote);
          setShippingQuoteInputKey(currentShippingInputKey);
          return;
        }
        activeShippingQuoteId = validQuote._id;
      }

      /*
      --------------------------------
      STEP 1
      Create pending application order
      --------------------------------
      */

      const order =
        await placeOrder(
          typeof state?.couponCode === "string"
            ? state.couponCode.trim()
            : undefined,
          activeShippingQuoteId,
          activeServiceabilityEvidenceId
        );

      if (!order) {
        return;
      }

      /*
      --------------------------------
      STEP 2
      Get logged-in customer
      --------------------------------
      */

      const user = getSessionUser("customer");
      if (!user) {
        throw new Error(
          "User information not found. Please login again."
        );
      }

      /*
      --------------------------------
      Validate customer
      --------------------------------
      */

      const customerId =
        user._id || user.id;

      if (!customerId) {
        throw new Error(
          "Customer information is incomplete. Please login again."
        );
      }

      if (!user.email) {
        throw new Error(
          "Customer email is missing. Please login again."
        );
      }

      if (paymentMethod === "Razorpay") {
        const razorpayResponse =
          await createRazorpayPaymentOrder({
            orderId: order._id,
          });

        const payment =
          razorpayResponse.data;
        if (!payment?.razorpayOrderId || !payment.keyId) {
          throw new Error(
            "Razorpay payment order could not be created."
          );
        }

        await openRazorpayCheckout({
          keyId: payment.keyId,
          razorpayOrderId: payment.razorpayOrderId,
          amount: payment.amount,
          currency: payment.currency,
          name:
            user.fullName ||
            user.name ||
            "Customer",
          email: user.email,
          phone: user.phone || selectedAddress?.phone,
          onSuccess: async (response) => {
            await verifyRazorpayPayment({
              orderId: order._id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            navigate(
              `/checkout/payment-status?orderId=${order._id}&provider=Razorpay`
            );
          },
          onFailure: async () => {
            await markRazorpayPaymentFailed(
              order._id,
              "Razorpay payment window closed or payment cancelled"
            );
            navigate(
              `/checkout/payment-status?orderId=${order._id}&provider=Razorpay`
            );
          },
        });
        return;
      }

      /*
      STEP 3 - Create Cashfree payment order
      */

      const cashfreeResponse =
        await createPaymentOrder({
          orderId:
            order._id,

          amount:
            order.totalAmount,

          customer: {
            id: customerId,

            name:
              user.fullName ||
              user.name ||
              "Customer",

            email:
              user.email,

            phone:
              user.phone ||
              selectedAddress?.phone ||
              "",
          },

          /*
          Cashfree redirects the
          customer to the payment
          status page after checkout.
          */

          returnUrl:
            `${window.location.origin}/checkout/payment-status?orderId=${order._id}`,
        });

      /*
      --------------------------------
      STEP 4
      Get payment session
      --------------------------------
      */

      const paymentSessionId =
        cashfreeResponse.data
          ?.payment_session_id;

      if (!paymentSessionId) {
        throw new Error(
          "Cashfree payment session could not be created."
        );
      }

      /*
      --------------------------------
      STEP 5
      Open Cashfree checkout
      --------------------------------
      */

      await openCheckout(
        paymentSessionId
      );
    } catch (error) {
      const errorCode = getShippingQuoteErrorCode(error);
      if (
        errorCode === "SHIPPING_SERVICEABILITY_EVIDENCE_EXPIRED" ||
        errorCode === "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH" ||
        errorCode === "SHIPPING_SERVICEABILITY_EVIDENCE_CLAIM_FAILED"
      ) {
        await verifyServiceability();
        return;
      }
      if (
        isShippingCheckoutEnabled &&
        shippingRequest &&
        [
          "SHIPPING_QUOTE_EXPIRED",
          "SHIPPING_QUOTE_FINGERPRINT_MISMATCH",
          "SHIPPING_QUOTE_CHECKOUT_MISMATCH",
          "SHIPPING_QUOTE_INPUT_CHANGED",
        ].includes(errorCode || "")
      ) {
        try {
          if (requiresShipping) {
            const serviceability = await verifyServiceability();
            if (!serviceability) {
              return;
            }
          }
          const refreshedQuote =
            await requestShippingQuote(shippingRequest);
          setShippingQuote(refreshedQuote);
          setShippingQuoteInputKey(currentShippingInputKey);
          setShippingQuoteError(
            "Checkout details changed. The delivery quote was refreshed; confirm again to continue."
          );
          return;
        } catch (refreshError) {
          setShippingQuoteError(
            getShippingErrorMessage(refreshError)
          );
          return;
        }
      }
      console.error(
        "Payment initialization failed:",
        error
      );
    }
  };

  /*
  ====================================
  LOADING
  ====================================
  */

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8">
        Loading review...
      </div>
    );
  }

  /*
  ====================================
  EMPTY CHECKOUT
  ====================================
  */

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div
          className="
            rounded-2xl
            border border-white/10
            bg-[#121826]
            p-10
            text-center
          "
        >
          <h2 className="text-xl font-semibold">
            Unable to review order
          </h2>

          <p className="mt-2 text-sm text-slate-400">
            Your checkout items could not
            be loaded.
          </p>

          <button
            type="button"
            onClick={handleBack}
            className="
              mt-6
              rounded-xl
              bg-violet-600
              px-5
              py-3
              font-medium
              transition
              hover:bg-violet-500
            "
          >
            Back to Checkout
          </button>
        </div>
      </div>
    );
  }

  /*
  ====================================
  ERROR
  ====================================
  */

  const displayError =
    shippingQuoteError ||
    (shippingQuoteRequestError
      ? getShippingErrorMessage(shippingQuoteRequestError)
      : null) ||
    (orderError instanceof Error ? orderError.message : null) ||
    (cashfreeError
      ? getShippingErrorMessage(cashfreeError)
      : null) ||
    (razorpayCreateError
      ? getShippingErrorMessage(razorpayCreateError)
      : null) ||
    (razorpayVerifyError
      ? getShippingErrorMessage(razorpayVerifyError)
      : null);

  /*
  ====================================
  PAGE
  ====================================
  */

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* Back */}

      <button
        type="button"
        onClick={handleBack}
        disabled={isPaymentLoading}
        className="
          mb-6
          flex
          items-center
          gap-2
          text-sm
          text-slate-400
          transition
          hover:text-white
          disabled:cursor-not-allowed
          disabled:opacity-50
        "
      >
        <FiArrowLeft size={16} />

        Back to Checkout
      </button>

      {/* Header */}

      <CheckoutHeader
        itemCount={items.reduce(
          (sum, item) =>
            sum + item.quantity,
          0
        )}
      />

      {(requiresShipping || isShippingCheckoutEnabled) && (
        <div className="mt-6">
          <CheckoutDelivery
            enabled={isShippingCheckoutEnabled}
            showServiceability={requiresShipping}
            quote={currentQuoteIsValid ? shippingQuote : null}
            loading={
              checkingServiceability ||
              (isShippingCheckoutEnabled &&
                requestingShippingQuote)
            }
            quoteLoading={requestingShippingQuote}
            error={
              shippingQuoteError ||
              (isShippingCheckoutEnabled &&
              !currentQuoteIsValid &&
              !requestingShippingQuote
                ? "A current shipping quote is required before payment."
                : null)
            }
            serviceabilityStatus={serviceabilityState.status}
            serviceabilityMessage={serviceabilityState.message}
            onRetryServiceability={verifyServiceability}
            onRetryQuote={retryShippingQuote}
            configurationLoading={
              requiresShipping &&
              !shippingCheckoutStatus.available &&
              !shippingCheckoutStatus.isError
            }
            configurationUnavailable={
              requiresShipping && shippingCheckoutStatus.isError
            }
            onRetryConfiguration={shippingCheckoutStatus.refetch}
          />
        </div>
      )}

      {/* Error */}

      {displayError && (
        <div
          className="
            mt-6
            rounded-xl
            border border-red-500/20
            bg-red-500/10
            px-4
            py-3
            text-sm
            text-red-400
          "
        >
          {displayError}
        </div>
      )}

      {/* Review */}

      <div className="mt-8">
        <CheckoutReview
          items={items}
          address={selectedAddress}
          summary={reviewSummary}
          additionalDiscount={estimatedDiscount?.amount ?? 0}
          additionalDiscountName={estimatedDiscount?.discount.name}
          couponCode={typeof state?.couponCode === "string" ? state.couponCode : null}
          couponDiscount={Number(state?.couponDiscount) || 0}
          discountQueryError={
            isDiscountQueryError
              ? discountQueryError instanceof Error
                ? discountQueryError.message
                : "Promotional discounts could not be loaded."
              : null
          }
          paymentMethod={paymentMethod}
          shippingLabel={shippingLabel}
          payableAmountLabel={
            isShippingCheckoutEnabled && !currentQuoteIsValid
              ? requestingShippingQuote
                ? "Calculating shipping..."
                : "Shipping quote required"
              : undefined
          }
          disabled={
            isShippingCheckoutEnabled && !currentQuoteIsValid
          }
          confirmLabel={
            isShippingCheckoutEnabled && !currentQuoteIsValid
              ? "Refresh shipping quote"
              : "Confirm & Pay"
          }
          showShipping={
            requiresShipping || isShippingCheckoutEnabled
          }
          deliveryEstimate={
            currentQuoteIsValid && shippingQuote
              ? (() => {
                  const selectedOption =
                    shippingQuote.providerOptions.find(
                      (option) =>
                        option.providerId ===
                          shippingQuote.selectedCourier &&
                        option.selected
                    );
                  if (
                    selectedOption?.estimatedDeliveryDays === null ||
                    selectedOption?.estimatedDeliveryDays === undefined
                  ) {
                    return null;
                  }
                  const days =
                    selectedOption.estimatedDeliveryDays;
                  return `${days} business ${days === 1 ? "day" : "days"}`;
                })()
              : null
          }
          onConfirm={handleConfirm}
          confirming={
            creatingOrder ||
            creatingCashfreeOrder ||
            creatingRazorpayOrder ||
            verifyingRazorpayPayment
          }
          verificationPending={
            checkingServiceability ||
            (requiresShipping &&
              !shippingCheckoutStatus.available) ||
            (isShippingCheckoutEnabled &&
              requestingShippingQuote)
          }
        />
      </div>
    </div>
  );
}

export default CheckoutReviewPage;
