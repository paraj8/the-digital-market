import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useShippingServiceability } from "./useShippingQuote";
import {
  getServiceabilityErrorState,
  getServiceabilityStateForResponse,
  isServiceabilityStateValid,
  type CheckoutServiceabilityState,
} from "../shippingCheckout";
import type {
  ShippingCheckoutRequest,
  ShippingServiceabilityResponse,
} from "../types/shipping";

const createNotCheckedState = (
  inputKey: string | null,
  required: boolean
): CheckoutServiceabilityState => ({
  inputKey,
  status: "not_checked",
  response: null,
  message: required
    ? "Select a delivery address to check availability."
    : null,
});

export function useCheckoutServiceability(
  request: ShippingCheckoutRequest | null,
  inputKey: string | null,
  required: boolean
) {
  const { mutateAsync: requestServiceability } =
    useShippingServiceability();
  const requestServiceabilityRef = useRef(requestServiceability);
  useEffect(() => {
    requestServiceabilityRef.current = requestServiceability;
  }, [requestServiceability]);
  const [serviceabilityState, setServiceabilityState] =
    useState<CheckoutServiceabilityState>(() =>
      required && request && inputKey
        ? {
            inputKey,
            status: "checking",
            response: null,
            message: "Checking delivery availability...",
          }
        : createNotCheckedState(inputKey, required)
    );
  const attemptRef = useRef(0);
  const currentInputKeyRef = useRef(inputKey);
  useLayoutEffect(() => {
    currentInputKeyRef.current = inputKey;
  }, [inputKey]);

  const verify = useCallback(async ():
    Promise<ShippingServiceabilityResponse | null> => {
    if (!required || !request || !inputKey) {
      setServiceabilityState(
        createNotCheckedState(inputKey, required)
      );
      return null;
    }

    const attempt = ++attemptRef.current;
    setServiceabilityState({
      inputKey,
      status: "checking",
      response: null,
      message: "Checking delivery availability...",
    });

    try {
      const response = await requestServiceabilityRef.current({
        request,
        inputKey,
      });
      if (
        attemptRef.current !== attempt ||
        currentInputKeyRef.current !== inputKey
      ) {
        return null;
      }

      const nextState = getServiceabilityStateForResponse(
        response,
        inputKey
      );
      setServiceabilityState(nextState);
      return nextState.status === "verified" ? response : null;
    } catch (error: unknown) {
      if (
        attemptRef.current === attempt &&
        currentInputKeyRef.current === inputKey
      ) {
        setServiceabilityState(
          getServiceabilityErrorState(error, inputKey)
        );
      }
      return null;
    }
  }, [inputKey, request, required]);

  useEffect(() => {
    if (!required || !request || !inputKey) {
      attemptRef.current += 1;
      return;
    }

    let active = true;
    queueMicrotask(() => {
      if (active) {
        void verify();
      }
    });
    return () => {
      active = false;
      attemptRef.current += 1;
    };
  }, [inputKey, request, required, verify]);

  const currentState = useMemo(() => {
    if (!required || !request || !inputKey) {
      return createNotCheckedState(inputKey, required);
    }
    if (serviceabilityState.inputKey === inputKey) {
      return serviceabilityState;
    }
    return {
      inputKey,
      status: "checking" as const,
      response: null,
      message: "Checking delivery availability...",
    };
  }, [inputKey, request, required, serviceabilityState]);

  useEffect(() => {
    if (
      currentState.status !== "verified" ||
      !currentState.response?.serviceabilityEvidenceExpiresAt
    ) {
      return;
    }
    const evidenceId =
      currentState.response.serviceabilityEvidenceId;
    const evidenceExpiry = new Date(
      currentState.response.serviceabilityEvidenceExpiresAt
    ).getTime();
    const expire = () => {
      setServiceabilityState((previous) =>
        previous.inputKey === currentState.inputKey &&
        previous.response?.serviceabilityEvidenceId === evidenceId
          ? {
              ...previous,
              status: "expired",
              message:
                "Delivery verification expired. Check availability again to continue.",
            }
          : previous
      );
    };
    const timeout = window.setTimeout(
      expire,
      Number.isFinite(evidenceExpiry)
        ? Math.max(0, evidenceExpiry - Date.now())
        : 0
    );
    return () => window.clearTimeout(timeout);
  }, [currentState]);

  return {
    state: currentState,
    isChecking: currentState.status === "checking",
    isValid: isServiceabilityStateValid(
      currentState,
      inputKey,
      required
    ),
    verify,
  };
}
