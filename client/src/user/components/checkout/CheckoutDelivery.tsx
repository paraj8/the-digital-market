import {
  FiAlertCircle,
  FiCheckCircle,
  FiLoader,
  FiMapPin,
  FiXCircle,
} from "react-icons/fi";

import CheckoutSection from "./common/CheckoutSection";
import type { ServiceabilityStatus } from "../../features/checkout/shippingCheckout";
import type { ShippingQuoteResponse } from "../../features/checkout/types/shipping";

interface CheckoutDeliveryProps {
  enabled?: boolean;
  showServiceability?: boolean;
  quote?: ShippingQuoteResponse | null;
  loading?: boolean;
  error?: string | null;
  serviceabilityStatus?: ServiceabilityStatus;
  serviceabilityMessage?: string | null;
  onRetryServiceability?: () => void | Promise<unknown>;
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
  error = null,
  serviceabilityStatus = "not_checked",
  serviceabilityMessage = null,
  onRetryServiceability,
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
        {showServiceability && (
          <>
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
                  ? "Preparing delivery options..."
                  : quote
                    ? quote.selectedCourier || "No courier required"
                    : "Delivery options unavailable"}
              </span>
            </div>

            {quote && (
              <>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-slate-400">Shipping</span>
                  <span>Free</span>
                </div>

                {estimatedDelivery !== null &&
                  estimatedDelivery !== undefined && (
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-slate-400">
                        Estimated delivery
                      </span>
                      <span>
                        {estimatedDelivery} business{" "}
                        {estimatedDelivery === 1 ? "day" : "days"}
                      </span>
                    </div>
                  )}
              </>
            )}
          </>
        )}

        {enabled && error && (
          <p role="alert" className="text-sm text-amber-200">
            {error}
          </p>
        )}
      </div>
    </CheckoutSection>
  );
}

export default CheckoutDelivery;
