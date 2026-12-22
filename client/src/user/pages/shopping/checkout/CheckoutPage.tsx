
import { useEffect, useMemo, useState } from "react";
import {
  useLocation,
  useNavigate,
} from "react-router-dom";

import CheckoutHeader from "../../../components/checkout/CheckoutHeader";
import CheckoutItems from "../../../components/checkout/items/CheckoutItems";
import CheckoutAddress from "../../../components/checkout/CheckoutAddress";
import CheckoutDelivery from "../../../components/checkout/CheckoutDelivery";
import CheckoutPayment from "../../../components/checkout/CheckoutPayment";
import CheckoutSummary from "../../../components/checkout/CheckoutSummary";

import { useCheckout } from "../../../features/checkout/hooks/useCheckout";
import { useShippingQuote } from "../../../features/checkout/hooks/useShippingQuote";
import { useShippingCheckoutStatus } from "../../../features/checkout/hooks/useShippingCheckoutStatus";
import { useCheckoutServiceability } from "../../../features/checkout/hooks/useCheckoutServiceability";
import { useShippingQuoteExpiry } from "../../../features/checkout/hooks/useShippingQuoteExpiry";
import type { ShippingQuoteResponse } from "../../../features/checkout/types/shipping";
import {
  buildShippingCheckoutRequest,
  getShippingChargeLabel,
  getShippingCheckoutKey,
  getShippingErrorMessage,
  hasPhysicalItems,
  isServiceabilityStateValid,
} from "../../../features/checkout/shippingCheckout";

function CheckoutPage() {
  const { state } = useLocation();
  const navigate = useNavigate();

  const {
    items,
    addresses,
    selectedAddress,

    selectedAddressId,
    setSelectedAddressId,

    summary,
    paymentMethod,
    setPaymentMethod,
  } = useCheckout(state);
  const {
    mutateAsync: requestShippingQuote,
    isPending: requestingShippingQuote,
  } = useShippingQuote();
  const shippingCheckoutStatus = useShippingCheckoutStatus();
  const isShippingCheckoutEnabled = shippingCheckoutStatus.enabled;
  const [shippingQuote, setShippingQuote] =
    useState<ShippingQuoteResponse | null>(null);
  const [shippingQuoteInputKey, setShippingQuoteInputKey] =
    useState<string | null>(null);
  const [shippingQuoteError, setShippingQuoteError] = useState<{
    inputKey: string | null;
    message: string;
  } | null>(null);
  const [isContinuing, setIsContinuing] = useState(false);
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
    isValid: currentServiceabilityIsValid,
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
  const currentShippingQuoteError =
    shippingQuoteError?.inputKey === currentShippingInputKey
      ? shippingQuoteError.message
      : null;
  const quotedShippingCharge =
    currentQuoteIsValid && shippingQuote
      ? shippingQuote.customerShippingCharge
      : 0;
  const checkoutSummary = {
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

  const retryShippingQuote = async () => {
    if (!shippingRequest || !currentShippingInputKey) return;
    setShippingQuoteError(null);
    try {
      const nextQuote = await requestShippingQuote(shippingRequest);
      setShippingQuote(nextQuote);
      setShippingQuoteInputKey(currentShippingInputKey);
      setShippingQuoteError(null);
    } catch (error: unknown) {
      setShippingQuoteError({
        inputKey: currentShippingInputKey,
        message: getShippingErrorMessage(error),
      });
    }
  };

  useEffect(() => {
    if (
      !isShippingCheckoutEnabled ||
      !shippingRequest ||
      !currentShippingInputKey ||
      !currentServiceabilityIsValid
    ) {
      return;
    }

    const quoteIsCurrent =
      shippingQuote !== null &&
      shippingQuoteInputKey === currentShippingInputKey &&
      new Date(shippingQuote.expiresAt).getTime() > Date.now();
    if (quoteIsCurrent) {
      return;
    }

    let active = true;
    void requestShippingQuote(shippingRequest)
      .then((nextQuote) => {
        if (active) {
          setShippingQuote(nextQuote);
          setShippingQuoteInputKey(currentShippingInputKey);
          setShippingQuoteError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setShippingQuoteError({
            inputKey: currentShippingInputKey,
            message: getShippingErrorMessage(error),
          });
        }
      });

    return () => {
      active = false;
    };
  }, [
    currentServiceabilityIsValid,
    currentShippingInputKey,
    isShippingCheckoutEnabled,
    requestShippingQuote,
    shippingQuote,
    shippingQuoteInputKey,
    shippingRequest,
  ]);

  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(
    typeof state?.couponCode === "string" && state.couponCode.trim()
      ? state.couponCode.trim()
      : null
  );
  const [couponDiscount, setCouponDiscount] = useState(
    typeof state?.couponDiscount === "number" ? state.couponDiscount : 0
  );

  const handleContinueToReview = async () => {
    if (
      !selectedAddressId ||
      isContinuing ||
      (requiresShipping && !shippingCheckoutStatus.available)
    ) {
      return;
    }
    setIsContinuing(true);
    try {
      const activeServiceabilityResponse = requiresShipping
        ? isServiceabilityStateValid(
            serviceabilityState,
            currentShippingInputKey,
            true,
            Date.now()
          )
          ? serviceabilityState.response
          : await verifyServiceability()
        : null;
      if (requiresShipping && !activeServiceabilityResponse) {
        return;
      }

      const quoteIsNotExpired =
        shippingQuote !== null &&
        new Date(shippingQuote.expiresAt).getTime() > Date.now();
      if (
        isShippingCheckoutEnabled &&
        (!currentQuoteIsValid || !quoteIsNotExpired)
      ) {
        setShippingQuoteError({
          inputKey: currentShippingInputKey,
          message:
            "A current delivery quote is required before continuing.",
        });
        return;
      }

      navigate("/checkout/review", {
        state: {
          ...state,
          selectedAddressId,
          couponCode: appliedCouponCode || undefined,
          couponDiscount,
          paymentMethod,
          serviceabilityEvidenceId:
            activeServiceabilityResponse
              ?.serviceabilityEvidenceId,
          serviceabilityEvidenceExpiresAt:
            activeServiceabilityResponse
              ?.serviceabilityEvidenceExpiresAt,
          serviceabilityInputKey: currentShippingInputKey,
          ...(currentQuoteIsValid && shippingQuote
            ? {
                shippingQuote,
                shippingQuoteId: shippingQuote._id,
                shippingQuoteExpiresAt: shippingQuote.expiresAt,
                shippingQuoteInputKey,
              }
            : {}),
        },
      });
    } finally {
      setIsContinuing(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <CheckoutHeader
        itemCount={items.reduce(
          (sum, item) =>
            sum + item.quantity,
          0
        )}
      />

      <div
        className="
          mt-8
          grid
          gap-8
          lg:grid-cols-[2fr_1fr]
        "
      >
        {/* LEFT */}

        <div className="space-y-6">
          <CheckoutItems
            items={items}
          />

          <CheckoutAddress
            addresses={addresses}
            selectedAddressId={
              selectedAddressId
            }
            onSelect={
              setSelectedAddressId
            }
          />

          {(requiresShipping || isShippingCheckoutEnabled) && (
            <CheckoutDelivery
              enabled={isShippingCheckoutEnabled}
              showServiceability={requiresShipping}
              quote={currentQuoteIsValid ? shippingQuote : null}
              loading={isContinuing}
              quoteLoading={requestingShippingQuote}
              error={currentShippingQuoteError}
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
          )}

          <CheckoutPayment
            paymentMethod={paymentMethod}
            onChange={setPaymentMethod}
          />
        </div>

        {/* RIGHT */}

        <div
          className="
            h-fit
            lg:sticky
            lg:top-24
          "
        >
          <CheckoutSummary
            items={items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              categoryId: item.categoryId,
              sellingPrice: item.salePrice,
            }))}
            subtotal={checkoutSummary.subtotal}
            shipping={checkoutSummary.shipping}
            discount={checkoutSummary.discount}
            tax={checkoutSummary.tax}
            total={checkoutSummary.total}
            shippingLabel={shippingLabel}
            couponCode={appliedCouponCode}
            initialCouponDiscount={couponDiscount}
            onCouponChange={setAppliedCouponCode}
            onCouponDiscountChange={setCouponDiscount}
            loading={
              checkingServiceability ||
              (requiresShipping &&
                !shippingCheckoutStatus.available &&
                !shippingCheckoutStatus.isError) ||
              (isShippingCheckoutEnabled &&
                requestingShippingQuote) ||
              isContinuing
            }
            showShipping={
              requiresShipping || isShippingCheckoutEnabled
            }
            payableAmountLabel={
              isShippingCheckoutEnabled && !currentQuoteIsValid
                ? requestingShippingQuote
                  ? "Calculating shipping..."
                  : "Shipping quote required"
                : undefined
            }
            disabled={
              !selectedAddressId ||
              !currentServiceabilityIsValid ||
              (requiresShipping && !shippingCheckoutStatus.available) ||
              (isShippingCheckoutEnabled && !currentQuoteIsValid)
            }
            onPlaceOrder={
              handleContinueToReview
            }
          />
        </div>
      </div>
    </div>
  );
}

export default CheckoutPage;
