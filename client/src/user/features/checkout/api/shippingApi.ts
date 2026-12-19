import API from "../../../../api/axios";

import type {
  ShippingApiResponse,
  ShippingCheckoutRequest,
  PinCodeServiceabilityResponse,
  PinCodeTransitEstimateContext,
  PinCodeTransitEstimateResponse,
  ShippingCheckoutStatusResponse,
  ShippingQuoteResponse,
  ShippingServiceabilityResponse,
} from "../types/shipping";

const inFlightServiceabilityRequests = new Map<
  string,
  Promise<ShippingServiceabilityResponse>
>();

export const getShippingCheckoutStatus =
  async (): Promise<ShippingCheckoutStatusResponse> => {
    const response = await API.get<
      ShippingApiResponse<ShippingCheckoutStatusResponse>
    >("/shipping/checkout-status");
    if (
      response.data?.success !== true ||
      typeof response.data.data?.enabled !== "boolean"
    ) {
      throw new Error(
        "Shipping checkout configuration response is invalid."
      );
    }
    return response.data.data;
  };

export const checkPinCodeServiceability = async (
  pinCode: string,
  signal?: AbortSignal
): Promise<PinCodeServiceabilityResponse> => {
  const response = signal
    ? await API.post<ShippingApiResponse<PinCodeServiceabilityResponse>>(
        "/shipping/pincode-serviceability",
        { pinCode },
        { signal }
      )
    : await API.post<ShippingApiResponse<PinCodeServiceabilityResponse>>(
        "/shipping/pincode-serviceability",
        { pinCode }
      );
  return response.data.data;
};

export const checkPinCodeTransitEstimate = async (
  pinCode: string,
  context: PinCodeTransitEstimateContext,
  signal?: AbortSignal
): Promise<PinCodeTransitEstimateResponse> => {
  const isCart = context.mode === "cart";
  const endpoint = isCart
    ? "/shipping/pincode-transit-estimate/cart"
    : "/shipping/pincode-transit-estimate";
  const body = isCart
    ? { pinCode }
    : {
        pinCode,
        productId: context.productId,
        variantId: context.variantId,
        quantity: context.quantity,
      };
  const response = signal
    ? await API.post<ShippingApiResponse<PinCodeTransitEstimateResponse>>(
        endpoint,
        body,
        { signal }
      )
    : await API.post<ShippingApiResponse<PinCodeTransitEstimateResponse>>(
        endpoint,
        body
      );
  return response.data.data;
};

export const checkShippingServiceability = async (
  request: ShippingCheckoutRequest,
  inputKey = JSON.stringify(request)
): Promise<ShippingServiceabilityResponse> => {
  const requestKey = JSON.stringify([inputKey, request]);
  const existingRequest =
    inFlightServiceabilityRequests.get(requestKey);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = API.post<
    ShippingApiResponse<ShippingServiceabilityResponse>
  >("/shipping/serviceability", request).then(
    (response) => response.data.data
  );
  inFlightServiceabilityRequests.set(requestKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (
      inFlightServiceabilityRequests.get(requestKey) ===
      requestPromise
    ) {
      inFlightServiceabilityRequests.delete(requestKey);
    }
  }
};

export const createShippingQuote = async (
  request: ShippingCheckoutRequest
): Promise<ShippingQuoteResponse> => {
  const response = await API.post<
    ShippingApiResponse<ShippingQuoteResponse>
  >("/shipping/quotes", request);
  return response.data.data;
};
