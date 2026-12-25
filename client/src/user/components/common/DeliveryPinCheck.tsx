import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiLoader,
  FiMapPin,
  FiTruck,
  FiXCircle,
} from "react-icons/fi";

import {
  checkPinCodeServiceability,
  checkPinCodeTransitEstimate,
} from "../../features/checkout/api/shippingApi";
import type { Address } from "../../features/addresses/types/address";
import type {
  PinCodeServiceabilityResponse,
  PinCodeTransitEstimateEntry,
  PinCodeTransitEstimateContext,
  PinCodeTransitEstimateResponse,
} from "../../features/checkout/types/shipping";

export type DeliveryAvailabilityStatus =
  | "none"
  | "checking"
  | "serviceable"
  | "unserviceable"
  | "error";

export interface DeliveryAvailabilityState {
  status: DeliveryAvailabilityStatus;
  pinCode: string | null;
  selectedAddressId: string | null;
}

interface DeliveryPinCheckProps {
  context?: PinCodeTransitEstimateContext;
  contextKey?: string;
  addresses?: Address[];
  accountKey?: string;
  onStateChange?: (state: DeliveryAvailabilityState) => void;
  onSelectionChange?: (selection: {
    selectedAddressId: string | null;
    pinCode: string;
  }) => void;
}

const serviceabilityCache = new Map<
  string,
  Promise<PinCodeServiceabilityResponse>
>();
const transitCache = new Map<
  string,
  Promise<PinCodeTransitEstimateResponse>
>();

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
  ) return false;
  if (value.status === "unavailable") {
    return value.reason === undefined || typeof value.reason === "string";
  }
  return (
    value.transportMode === "S" &&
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

const formatTransit = (days: number) =>
  `${days} ${days === 1 ? "day" : "days"} after dispatch`;

const getTransitUnavailableMessage = (reason: string | null) => {
  switch (reason) {
    case "no_physical_shipment":
      return "No physical delivery is required.";
    case "warehouse_origin_unavailable":
      return "A fulfilment warehouse could not be resolved.";
    case "shipping_mode_unavailable":
      return "No verified shipping method is available.";
    case "serviceability_unavailable":
      return "A transit estimate is unavailable.";
    case "rate_limited":
      return "Transit estimates are temporarily busy. Please retry.";
    default:
      return "A transit estimate is unavailable.";
  }
};

function DeliveryPinCheck({
  context,
  contextKey,
  addresses = [],
  accountKey = "anonymous",
  onStateChange,
  onSelectionChange,
}: DeliveryPinCheckProps) {
  const [pinCode, setPinCode] = useState("");
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showAddressChooser, setShowAddressChooser] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [serviceabilityResult, setServiceabilityResult] =
    useState<PinCodeServiceabilityResponse | null>(null);
  const [transitResult, setTransitResult] =
    useState<PinCodeTransitEstimateResponse | null>(null);
  const [status, setStatus] = useState<DeliveryAvailabilityStatus>("none");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transitError, setTransitError] = useState<string | null>(null);
  const [checkingTransit, setCheckingTransit] = useState(false);
  const [retryRevision, setRetryRevision] = useState(0);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const serviceabilitySequence = useRef(0);
  const transitSequence = useRef(0);
  const initializedAccount = useRef("");
  const resolvedContextKey =
    contextKey ?? (context ? JSON.stringify(context) : "no-context");

  useEffect(
    () => () => {
      serviceabilityCache.clear();
      transitCache.clear();
    },
    []
  );

  const emitState = useCallback(
    (
      nextStatus: DeliveryAvailabilityStatus,
      nextPinCode: string,
      nextAddressId: string | null
    ) => {
      onStateChange?.({
        status: nextStatus,
        pinCode: nextPinCode || null,
        selectedAddressId: nextAddressId,
      });
    },
    [onStateChange]
  );

  useEffect(() => {
    if (initializedAccount.current === accountKey) return;
    initializedAccount.current = accountKey;
    serviceabilitySequence.current += 1;
    transitSequence.current += 1;
    setSelectedAddressId(null);
    setPinCode("");
    setManualMode(false);
    setShowAddressChooser(false);
    setServiceabilityResult(null);
    setTransitResult(null);
    setStatus("none");
    setErrorMessage(null);
    setTransitError(null);
  }, [accountKey]);

  useEffect(() => {
    if (manualMode || addresses.length === 0) return;
    const defaultAddress = addresses.find((address) => address.isDefault);
    const nextAddress =
      defaultAddress ??
      (addresses.length === 1 ? addresses[0] : null);
    if (!nextAddress) {
      queueMicrotask(() => setShowAddressChooser(true));
      return;
    }
    queueMicrotask(() =>
      setSelectedAddressId((current) =>
        current === nextAddress._id ? current : nextAddress._id
      )
    );
  }, [addresses, manualMode]);

  useEffect(() => {
    if (!selectedAddressId || manualMode) return;
    const address = addresses.find((item) => item._id === selectedAddressId);
    if (!address) return;
    const nextPinCode = address.postalCode.replace(/\D/g, "").slice(0, 6);
    queueMicrotask(() =>
      setPinCode((current) => (current === nextPinCode ? current : nextPinCode))
    );
  }, [addresses, manualMode, selectedAddressId]);

  useEffect(() => {
    onSelectionChange?.({
      selectedAddressId: manualMode ? null : selectedAddressId,
      pinCode,
    });
  }, [manualMode, selectedAddressId, pinCode, onSelectionChange]);

  useEffect(() => {
    if (addresses.length === 0 && !hasSubmitted) {
      queueMicrotask(() => setStatus("none"));
      return;
    }
    if (!/^[1-9]\d{5}$/.test(pinCode)) {
      queueMicrotask(() => setStatus("none"));
      emitState("none", "", selectedAddressId);
      queueMicrotask(() => {
        setServiceabilityResult(null);
        setTransitResult(null);
        setErrorMessage(null);
        setTransitError(null);
      });
      return;
    }

    const requestId = ++serviceabilitySequence.current;
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      setStatus("checking");
      setErrorMessage(null);
      setServiceabilityResult(null);
      setTransitResult(null);
      setTransitError(null);
      setCheckingTransit(false);
    });
    emitState("checking", pinCode, selectedAddressId);

    const cached =
      serviceabilityCache.get(pinCode) ??
      ((): Promise<PinCodeServiceabilityResponse> => {
        const request = checkPinCodeServiceability(
          pinCode,
          controller.signal
        );
        serviceabilityCache.set(pinCode, request);
        return request;
      })();

    void cached
      .then((result) => {
        if (!active || serviceabilitySequence.current !== requestId) return;
        setServiceabilityResult(result);
        if (result.serviceable) {
          setStatus("serviceable");
          emitState("serviceable", result.pinCode ?? pinCode, selectedAddressId);
        } else {
          setStatus("unserviceable");
          emitState("unserviceable", result.pinCode ?? pinCode, selectedAddressId);
        }
      })
      .catch((error: unknown) => {
        if (!active || serviceabilitySequence.current !== requestId) return;
        serviceabilityCache.delete(pinCode);
        setStatus("error");
        setErrorMessage(
          axios.isAxiosError<{ message?: string }>(error)
            ? error.response?.data?.message ??
              "Unable to check delivery. Please retry."
            : error instanceof Error
              ? `${error.message}.`
              : "Unable to check delivery. Please retry."
        );
        emitState("error", pinCode, selectedAddressId);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [pinCode, resolvedContextKey, selectedAddressId, retryRevision, hasSubmitted, addresses.length, emitState]);

  useEffect(() => {
    if (
      !context ||
      !serviceabilityResult?.serviceable ||
      !pinCode ||
      status !== "serviceable"
    ) return;

    const requestId = ++transitSequence.current;
    const controller = new AbortController();
    const cacheKey = JSON.stringify([pinCode, context, resolvedContextKey]);
    let active = true;
    queueMicrotask(() => {
      setCheckingTransit(true);
      setTransitResult(null);
      setTransitError(null);
    });

    const cached =
      transitCache.get(cacheKey) ??
      ((): Promise<PinCodeTransitEstimateResponse> => {
        const request = checkPinCodeTransitEstimate(
          pinCode,
          context,
          controller.signal
        );
        transitCache.set(cacheKey, request);
        return request;
      })();

    void cached
      .then((result) => {
        if (!active || transitSequence.current !== requestId) return;
        if (!isTransitEstimateResponse(result, pinCode)) {
          setTransitError("A transit estimate is unavailable.");
          return;
        }
        setTransitResult(result);
      })
      .catch(() => {
        if (!active || transitSequence.current !== requestId) return;
        transitCache.delete(cacheKey);
        setTransitError("A transit estimate is unavailable.");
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
  }, [context, pinCode, resolvedContextKey, selectedAddressId, serviceabilityResult, status]);

  const selectedAddress = addresses.find(
    (address) => address._id === selectedAddressId
  );

  const chooseAddress = (addressId: string) => {
    setManualMode(false);
    setSelectedAddressId(addressId);
    setShowAddressChooser(false);
  };

  const enterManualPin = () => {
    setManualMode(true);
    setSelectedAddressId(null);
    setShowAddressChooser(false);
    setPinCode("");
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-[#121826] p-4">
      <div className="flex items-start gap-3">
        <FiMapPin aria-hidden="true" className="mt-1 shrink-0 text-violet-300" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Delivery availability</h2>
              {pinCode && (
                <p className="mt-1 text-sm text-slate-400">
                  Delivering to <span className="font-medium text-slate-200">{pinCode}</span>
                </p>
              )}
            </div>
            {(addresses.length > 0 || manualMode) && (
              <button
                type="button"
                onClick={() => setShowAddressChooser((current) => !current)}
                className="shrink-0 rounded-lg border border-violet-500/30 px-2.5 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/10"
              >
                Change
              </button>
            )}
          </div>

          {selectedAddress && (
            <p className="mt-2 text-xs leading-5 text-slate-400">
              {selectedAddress.addressLine1}
              {selectedAddress.addressLine2 ? `, ${selectedAddress.addressLine2}` : ""}
              {`, ${selectedAddress.city}, ${selectedAddress.state}`}
            </p>
          )}

          {(showAddressChooser || (addresses.length > 1 && !selectedAddressId)) && (
            <div className="mt-3 space-y-2">
              {addresses.map((address) => (
                <button
                  key={address._id}
                  type="button"
                  aria-pressed={selectedAddressId === address._id}
                  onClick={() => chooseAddress(address._id)}
                  className={`w-full rounded-lg border p-3 text-left text-sm transition ${
                    selectedAddressId === address._id
                      ? "border-violet-500 bg-violet-500/10"
                      : "border-white/10 hover:border-violet-400/60"
                  }`}
                >
                  <span className="font-medium text-slate-200">{address.fullName}</span>
                  <span className="mt-1 block text-xs text-slate-400">
                    {address.addressLine1}, {address.city} {address.postalCode}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={enterManualPin}
                className="min-h-10 w-full rounded-lg border border-white/10 px-3 text-sm text-slate-300 hover:bg-white/5"
              >
                Enter a different PIN code
              </button>
            </div>
          )}

          {(manualMode || addresses.length === 0) && (
            <form
              className="mt-3 flex min-w-0 flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (/^[1-9]\d{5}$/.test(pinCode)) {
                  setHasSubmitted(true);
                  setRetryRevision((revision) => revision + 1);
                }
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
                value={pinCode}
                onChange={(event) => {
                  setPinCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                }}
                placeholder="6-digit PIN code"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b1120] px-3 text-white outline-none placeholder:text-slate-500 focus:border-violet-400"
              />
              <span className="sr-only" aria-live="polite">Automatic PIN check enabled</span>
              <button
                type="submit"
                disabled={!/^[1-9]\d{5}$/.test(pinCode) || status === "checking"}
                className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {status === "checking" ? "Checking..." : "Check"}
              </button>
            </form>
          )}

          {status === "checking" && (
            <p role="status" className="mt-3 flex items-center gap-2 text-sm text-violet-200">
              <FiLoader aria-hidden="true" className="animate-spin" />
              Checking delivery availability...
            </p>
          )}
          {status === "serviceable" && (
            <div role="status" aria-live="polite" className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-300">
                <FiCheckCircle aria-hidden="true" />
                Delivery available
              </p>
              {checkingTransit ? (
                <p className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                  <FiTruck aria-hidden="true" />
                  Checking transit estimate...
                </p>
              ) : transitResult?.status === "available" ? (
                transitResult.estimates
                  .filter((estimate) => estimate.status === "available")
                  .map((estimate) => (
                    <p
                      key={estimate.warehouseId}
                      data-testid="transit-estimate"
                      className="mt-2 flex items-center gap-2 text-xs text-slate-300"
                    >
                      <FiTruck aria-hidden="true" />
                      Standard delivery
                      {estimate.tatDays !== undefined
                        ? ` · ${formatTransit(estimate.tatDays)}`
                        : ""}
                    </p>
                  ))
              ) : transitResult?.status === "unavailable" ? (
                <p className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                  <FiTruck aria-hidden="true" />
                  {getTransitUnavailableMessage(transitResult.reason)}
                </p>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                  <FiTruck aria-hidden="true" />
                  {transitError ?? "Standard delivery · Transit estimate unavailable"}
                </p>
              )}
            </div>
          )}
          {status === "unserviceable" && (
            <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-amber-200">
              <FiXCircle aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{serviceabilityResult?.reason ?? "Delivery unavailable for this PIN code."}</span>
            </p>
          )}
          {status === "error" && errorMessage && (
            <div role="alert" className="mt-3 flex items-start gap-2 text-sm text-amber-200">
              <FiAlertCircle aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>
                {errorMessage}{" "}
                <button
                  type="button"
                  onClick={() => setRetryRevision((revision) => revision + 1)}
                  className="underline underline-offset-2"
                >
                  Retry
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default DeliveryPinCheck;
