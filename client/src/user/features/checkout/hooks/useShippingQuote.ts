import { useMutation } from "@tanstack/react-query";

import {
  checkShippingServiceability,
  createShippingQuote,
} from "../api/shippingApi";
import type { ShippingCheckoutRequest } from "../types/shipping";

interface ShippingServiceabilityCheck {
  request: ShippingCheckoutRequest;
  inputKey: string;
}

export function useShippingServiceability() {
  return useMutation({
    mutationFn: ({
      request,
      inputKey,
    }: ShippingServiceabilityCheck) =>
      checkShippingServiceability(request, inputKey),
  });
}

export function useShippingQuote() {
  return useMutation({
    mutationFn: (request: ShippingCheckoutRequest) =>
      createShippingQuote(request),
  });
}
