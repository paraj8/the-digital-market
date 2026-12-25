import {
  FiAlertCircle,
  FiCheckCircle,
  FiLoader,
  FiMapPin,
  FiXCircle,
} from "react-icons/fi";

import CheckoutSection from "./common/CheckoutSection";
import type { ServiceabilityStatus } from "../../features/checkout/shippingCheckout";
import { formatShippingAmount } from "../../features/checkout/shippingCheckout";
import type { ShippingQuoteResponse } from "../../features/checkout/types/shipping";

interface CheckoutDeliveryProps {
  enabled?: boolean;
  showServiceability?: boolean;
  quote?: ShippingQuoteResponse | null;
  loading?: boolean;
  quoteLoading?: boolean;
  error?: string | null;
  serviceabilityStatus?: ServiceabilityStatus;
  serviceabilityMessage?: string | null;
  onRetryServiceability?: () => void | Promise<unknown>;
  onRetryQuote?: () => void | Promise<unknown>;
  configurationLoading?: boolean;
  configurationUnavailable?: boolean;
  onRetryConfiguration?: () => void | Promise<unknown>;
}

const serviceabilityStyles: Record<
  ServiceabilityStatus,
  { className: string; Icon: typeof FiMapPin }
> = {
  not_checked: {
    className: "border-slate-500/20 bg-slate-500/5 text-slate-300",
    Icon: FiMapPin,
  },
  checking: {
    className: "border-violet-500/20 bg-violet-500/5 text-violet-200",
    Icon: FiLoader,
  },
  verified: {
    className: "border-emerald-500/20 bg-emerald-500/5 text-emerald-300",
    Icon: FiCheckCircle,
  },
  unserviceable: {
    className: "border-amber-500/20 bg-amber-500/5 text-amber-200",
    Icon: FiXCircle,
  },
  error: {
    className: "border-amber-500/20 bg-amber-500/5 text-amber-200",
    Icon: FiAlertCircle,
  },
  expired: {
    className: "border-amber-500/20 bg-amber-500/5 text-amber-200",
    Icon: FiAlertCircle,
  },
};

function CheckoutDelivery({
  enabled = false,
  showServiceability = true,
  quote = null,
  loading = false,
  quoteLoading = false,
  error = null,
  serviceabilityStatus = "not_checked",
  serviceabilityMessage = null,
  onRetryServiceability,
  onRetryQuote,
  configurationLoading = false,
  configurationUnavailable = false,
  onRetryConfiguration,
}: CheckoutDeliveryProps) {
  const serviceabilityStyle =
    serviceabilityStyles[serviceabilityStatus];
  const StatusIcon = serviceabilityStyle.Icon;
  const selectedOption = quote?.providerOptions.find(
    (option) =>
      option.providerId === quote.selectedCourier &&
      option.selected
  );
  const estimatedDelivery =
    selectedOption?.estimatedDeliveryDays;
  const courierLabel = quote
    ? quote.selectedCourier ||
      (quote.shippingMethod === "free"
        ? "Not rated for configured free shipping"
        : "Not required")
    : "Delivery options unavailable";
  const packageCount =
    quote?.packageCount ?? quote?.packagePlan.packages.length ?? 0;
  const hasFreeShippingPackages =
    quote?.packagePlan.packages.some(
      (packageItem) => packageItem.shippingChargeType !== "charge"
    ) ?? false;
  const shippingMethod =
    quote?.shippingMethod === "charge"
      ? hasFreeShippingPackages
        ? "Standard delivery"
        : "Standard delivery"
      : quote?.shippingMethod === "free"
        ? "Configured free shipping"
        : "Not required";
  const shippingCharge =
    quote?.shippingMethod === "charge"
      ? formatShippingAmount(quote.customerShippingCharge)
      : quote?.shippingMethod === "free"
        ? "Free (configured for this product)"
        : "Not required";
  const statusMessage =
    serviceabilityMessage ||
    (serviceabilityStatus === "checking"
      ? "Checking delivery availability..."
      : serviceabilityStatus === "not_checked"
        ? "Select a delivery address to check availability."
        : null);

  return (
    <CheckoutSection
      title="Delivery"
      subtitle={
        showServiceability
          ? "We verify delivery availability for your selected address."
          : "Delivery options for your order."
      }
    >
      <div className="space-y-3 text-sm">
        {configurationLoading && (
          <p role="status" className="text-slate-300">
            Loading shipping checkout settings...
          </p>
        )}

        {configurationUnavailable && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-amber-200"
          >
            <p>
              Shipping checkout settings are unavailable. Checkout is paused
              until the server can confirm its configuration.
            </p>
            {onRetryConfiguration && (
              <button
                type="button"
                onClick={() => void onRetryConfiguration()}
                className="min-h-10 rounded-lg px-3 text-sm font-medium text-amber-100 transition hover:bg-amber-500/10"
              >
                Retry shipping settings
              </button>
            )}
          </div>
        )}

        {showServiceability && (
          <>
            {!enabled && (
              <p className="text-slate-400">
                No separate shipping charge under current checkout pricing.
              </p>
            )}
            <div
              role="status"
              aria-live="polite"
              className={`flex items-start gap-3 rounded-xl border p-3 ${serviceabilityStyle.className}`}
            >
              <StatusIcon
                aria-hidden="true"
                className={`mt-0.5 shrink-0 ${
                  serviceabilityStatus === "checking"
                    ? "animate-spin"
                    : ""
                }`}
              />
              <p>{statusMessage}</p>
            </div>

            {(serviceabilityStatus === "error" ||
              serviceabilityStatus === "expired") &&
              onRetryServiceability && (
                <button
                  type="button"
                  onClick={() => void onRetryServiceability()}
                  disabled={loading}
                  className="min-h-10 rounded-lg px-3 text-sm font-medium text-violet-300 transition hover:bg-violet-500/10 hover:text-violet-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? "Checking..." : "Check availability again"}
                </button>
              )}
          </>
        )}

        {enabled && (
          <>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-slate-400">Courier</span>
              <span>
                {loading
                  ? "Calculating delivery options..."
                  : courierLabel}
              </span>
            </div>

            {quote && (
              <>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-slate-400">Shipping method</span>
                  <span>{shippingMethod}</span>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-slate-400">Shipping charge</span>
                  <span>{shippingCharge}</span>
                </div>

                {quote.shippingMethod === "charge" &&
                  hasFreeShippingPackages && (
                    <p className="text-xs text-slate-400">
                      Eligible free-shipping items remain free; the quoted
                      charge applies to chargeable parcels.
                    </p>
                  )}

                {packageCount > 1 && (
                  <p className="rounded-lg border border-violet-500/20 bg-violet-500/5 px-3 py-2 text-xs text-violet-200">
                    Your order will arrive in {packageCount} separate
                    parcels.
                  </p>
                )}
                {packageCount === 1 && (
                  <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
                    Your items will arrive together in one package.
                  </p>
                )}

                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-slate-400">Estimated delivery</span>
                  <span>
                    {estimatedDelivery === null ||
                    estimatedDelivery === undefined
                      ? "Not provided"
                      : `${estimatedDelivery} ${
                          estimatedDelivery === 1 ? "day" : "days"
                        }`}
                  </span>
                </div>
              </>
            )}
          </>
        )}

        {enabled && error && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-200"
          >
            <p>{error}</p>
            {onRetryQuote && (
              <button
                type="button"
                onClick={() => void onRetryQuote()}
                disabled={quoteLoading}
                className="min-h-10 rounded-lg px-3 font-medium text-amber-100 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {quoteLoading ? "Calculating..." : "Retry shipping quote"}
              </button>
            )}
          </div>
        )}
      </div>
    </CheckoutSection>
  );
}

export default CheckoutDelivery;
