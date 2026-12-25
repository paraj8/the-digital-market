import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { FiCheckCircle, FiMapPin, FiXCircle } from "react-icons/fi";

import {
  checkPinCodeServiceability,
  checkPinCodeTransitEstimate,
} from "../../features/checkout/api/shippingApi";
import type {
  PinCodeServiceabilityResponse,
  PinCodeTransitEstimateEntry,
  PinCodeTransitEstimateContext,
  PinCodeTransitEstimateResponse,
} from "../../features/checkout/types/shipping";

interface DeliveryPinCheckProps {
  context?: PinCodeTransitEstimateContext;
  contextKey?: string;
}

const getTransitUnavailableMessage = (reason: string | null) => {
  switch (reason) {
    case "no_physical_shipment":
      return "No physical delivery is required for these items.";
    case "warehouse_origin_unavailable":
      return "A fulfilment warehouse origin could not be resolved.";
    case "shipping_mode_unavailable":
      return "No verified shipping method is available for this route.";
    case "serviceability_unavailable":
      return "A transit estimate is unavailable for this route.";
    case "rate_limited":
      return "Transit estimates are temporarily busy. Try again shortly.";
    default:
      return "A transit estimate is unavailable right now.";
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isTransitEstimateEntry = (
  value: unknown
): value is PinCodeTransitEstimateEntry => {
  if (
    !isRecord(value) ||
    typeof value.warehouseId !== "string" ||
    typeof value.warehouseName !== "string" ||
    !["available", "unavailable"].includes(String(value.status))
  ) {
    return false;
  }
  if (value.status === "unavailable") {
    return value.reason === undefined || typeof value.reason === "string";
  }
  return (
    value.transportMode === "S" &&
    value.shippingMethod === "Surface" &&
    typeof value.tatDays === "number" &&
    Number.isFinite(value.tatDays) &&
    value.tatDays > 0
  );
};

const isTransitEstimateResponse = (
  value: unknown,
  expectedPinCode: string
): value is PinCodeTransitEstimateResponse =>
  isRecord(value) &&
  value.providerId === "delhivery" &&
  value.pinCode === expectedPinCode &&
  ["available", "unavailable"].includes(String(value.status)) &&
  (value.reason === null || typeof value.reason === "string") &&
  Array.isArray(value.estimates) &&
  value.estimates.every(isTransitEstimateEntry) &&
  (value.status !== "available" ||
    value.estimates.some((estimate) => estimate.status === "available"));

function DeliveryPinCheck({
  context,
  contextKey,
}: DeliveryPinCheckProps) {
  const [pinCode, setPinCode] = useState("");
  const [serviceabilityResult, setServiceabilityResult] =
    useState<PinCodeServiceabilityResponse | null>(null);
  const [transitResult, setTransitResult] =
    useState<PinCodeTransitEstimateResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transitError, setTransitError] = useState<string | null>(null);
  const [checkingServiceability, setCheckingServiceability] =
    useState(false);
  const [checkingTransit, setCheckingTransit] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [checkRevision, setCheckRevision] = useState(0);
  const [checkedPinCode, setCheckedPinCode] = useState<string | null>(null);
  const serviceabilitySequence = useRef(0);
  const transitSequence = useRef(0);
  const contextRef = useRef(context);
  const resolvedContextKey =
    contextKey ?? (context ? JSON.stringify(context) : "no-context");

  useEffect(() => {
    contextRef.current = context;
  }, [context]);

  useEffect(() => {
    if (!hasSubmitted) {
      return;
    }
    if (!/^[1-9]\d{5}$/.test(pinCode)) {
      return;
    }

    const requestId = ++serviceabilitySequence.current;
    const controller = new AbortController();
    let active = true;

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setCheckingServiceability(true);
        setServiceabilityResult(null);
        setCheckedPinCode(null);
        setTransitResult(null);
        setTransitError(null);
        setCheckingTransit(false);
        setErrorMessage(null);
        return checkPinCodeServiceability(pinCode, controller.signal);
      })
      .then((result) => {
        if (
          !result ||
          !active ||
          serviceabilitySequence.current !== requestId
        ) {
          return;
        }
        setServiceabilityResult(result);
        setCheckedPinCode(pinCode);
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          !active ||
          serviceabilitySequence.current !== requestId
        ) {
          return;
        }
        setErrorMessage(
          axios.isAxiosError<{ message?: string }>(error)
            ? error.response?.data?.message ??
                "We couldn't check delivery availability right now."
            : error instanceof Error
              ? error.message
              : "We couldn't check delivery availability right now."
        );
      })
      .finally(() => {
        if (active && serviceabilitySequence.current === requestId) {
          setCheckingServiceability(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [checkRevision, hasSubmitted, pinCode]);

  useEffect(() => {
    const selectedContext = contextRef.current;
    if (
      !selectedContext ||
      !checkedPinCode ||
      checkedPinCode !== pinCode ||
      !serviceabilityResult
    ) {
      return;
    }
    if (
      !serviceabilityResult.serviceable ||
      serviceabilityResult.prepaidSupported !== true
    ) {
      return;
    }

    const requestId = ++transitSequence.current;
    const controller = new AbortController();
    let active = true;

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setTransitResult(null);
        setTransitError(null);
        setCheckingTransit(true);
        return checkPinCodeTransitEstimate(
          pinCode,
          selectedContext,
          controller.signal
        );
      })
      .then((result) => {
        if (!result || !active || transitSequence.current !== requestId) {
          return;
        }
        if (!isTransitEstimateResponse(result, pinCode)) {
          setTransitError("A transit estimate is unavailable right now.");
          return;
        }
        setTransitResult(result);
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          !active ||
          transitSequence.current !== requestId
        ) {
          return;
        }
        setTransitError(
          axios.isAxiosError(error) && error.response?.status === 429
            ? "Transit estimates are temporarily busy. Try again shortly."
            : "A transit estimate is unavailable right now."
        );
      })
      .finally(() => {
        if (active && transitSequence.current === requestId) {
          setCheckingTransit(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    checkedPinCode,
    resolvedContextKey,
    pinCode,
    serviceabilityResult,
  ]);

  const handleCheck = () => {
    if (!/^[1-9]\d{5}$/.test(pinCode)) {
      setErrorMessage("Enter a valid 6-digit Indian PIN code.");
      setCheckingServiceability(false);
      setCheckingTransit(false);
      setServiceabilityResult(null);
      setCheckedPinCode(null);
      setTransitResult(null);
      setTransitError(null);
      return;
    }
    setHasSubmitted(true);
    setCheckRevision((revision) => revision + 1);
  };

  const visibleServiceability =
    checkedPinCode === pinCode ? serviceabilityResult : null;
  const transitUnavailableForRoute =
    visibleServiceability &&
    (!visibleServiceability.serviceable ||
      visibleServiceability.prepaidSupported !== true);

  return (
    <section className="rounded-2xl border border-white/10 bg-[#121826] p-5">
      <div className="flex items-start gap-3">
        <FiMapPin aria-hidden="true" className="mt-1 shrink-0 text-violet-300" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Check delivery availability</h2>
          <p className="mt-1 text-sm text-slate-400">
            Enter your PIN code to check prepaid Delhivery serviceability and
            available transit estimates.
          </p>

          <form
            className="mt-4 flex min-w-0 flex-col gap-3 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              handleCheck();
            }}
          >
            <label className="sr-only" htmlFor="delivery-pin-code">
              Delivery PIN code
            </label>
            <input
              id="delivery-pin-code"
              type="text"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              disabled={checkingServiceability}
              value={pinCode}
              onChange={(event) => {
                setPinCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                setCheckingServiceability(false);
                setCheckingTransit(false);
                setServiceabilityResult(null);
                setCheckedPinCode(null);
                setTransitResult(null);
                setErrorMessage(null);
                setTransitError(null);
              }}
              placeholder="6-digit PIN code"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b1120] px-3 text-white outline-none transition placeholder:text-slate-500 focus:border-violet-400 disabled:cursor-not-allowed disabled:opacity-60"
              aria-invalid={Boolean(errorMessage)}
            />
            <button
              type="submit"
              disabled={
                checkingServiceability || !/^[1-9]\d{5}$/.test(pinCode)
              }
              className="min-h-11 w-full rounded-lg bg-violet-600 px-5 font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {checkingServiceability ? "Checking..." : "Check"}
            </button>
          </form>

          {checkingServiceability && (
            <p role="status" className="mt-3 text-sm text-slate-300">
              Checking delivery availability...
            </p>
          )}
          {visibleServiceability && (
            <p
              role="status"
              aria-live="polite"
              className={`mt-3 flex items-start gap-2 text-sm ${
                visibleServiceability.serviceable
                  ? "text-emerald-300"
                  : "text-amber-200"
              }`}
            >
              {visibleServiceability.serviceable ? (
                <FiCheckCircle
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
              ) : (
                <FiXCircle
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
              )}
              <span>
                {visibleServiceability.serviceable
                  ? `Prepaid delivery is available for ${visibleServiceability.pinCode ?? pinCode}.`
                  : visibleServiceability.reason ??
                    `Delivery is unavailable for ${visibleServiceability.pinCode ?? pinCode}.`}
              </span>
            </p>
          )}
          {errorMessage && (
            <p role="alert" className="mt-3 text-sm text-amber-200">
              {errorMessage}
            </p>
          )}

          {checkingTransit && (
            <p role="status" className="mt-3 text-sm text-slate-300">
              Checking transit estimate...
            </p>
          )}
          {transitError && (
            <p role="status" className="mt-3 text-sm text-amber-200">
              {transitError}
            </p>
          )}
          {transitUnavailableForRoute && !checkingTransit && (
            <p role="status" className="mt-3 text-sm text-slate-300">
              A transit estimate is unavailable for this route.
            </p>
          )}
          {transitResult?.status === "unavailable" &&
            !transitError &&
            !checkingTransit && (
              <p role="status" className="mt-3 text-sm text-slate-300">
                {getTransitUnavailableMessage(transitResult.reason)}
              </p>
            )}
          {transitResult?.estimates.map((estimate) => (
            <div
              key={estimate.warehouseId}
              className="mt-3 rounded-lg border border-white/10 p-3 text-sm"
              data-testid="transit-estimate"
            >
              {transitResult.estimates.length > 1 && (
                <p className="mb-1 font-medium text-slate-200">
                  {estimate.warehouseName}
                </p>
              )}
              {estimate.status === "available" &&
              estimate.shippingMethod &&
              estimate.tatDays !== undefined ? (
                <>
                  <p className="font-medium text-slate-200">
                    Supported shipping method: {estimate.shippingMethod}
                  </p>
                  <p className="mt-1 text-emerald-300">
                    {`Estimated transit: ${estimate.tatDays} days after handover`}
                  </p>
                </>
              ) : (
                <p className="text-slate-300">
                  Transit estimate unavailable for this warehouse.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default DeliveryPinCheck;
