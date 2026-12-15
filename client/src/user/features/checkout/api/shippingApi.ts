import API from "../../../../api/axios";

import type {
  ShippingApiResponse,
  ShippingCheckoutRequest,
  ShippingQuoteResponse,
  ShippingServiceabilityResponse,
} from "../types/shipping";

const inFlightServiceabilityRequests = new Map<
  string,
  Promise<ShippingServiceabilityResponse>
>();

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
