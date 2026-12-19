import type {
  CheckoutAddress,
  CheckoutItem,
} from "./types/checkout";
import type {
  ShippingCheckoutRequest,
  ShippingQuoteResponse,
  ShippingServiceabilityResponse,
} from "./types/shipping";

export const formatShippingAmount = (amount: number) =>
  `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const getShippingChargeLabel = (
  quote: Pick<
    ShippingQuoteResponse,
    "shippingMethod" | "customerShippingCharge"
  > | null,
  quoteIsCurrent: boolean,
  loading = false
) => {
  if (loading) {
    return "Calculating...";
  }
  if (!quoteIsCurrent || !quote) {
    return "Quote required";
  }
  if (quote.shippingMethod === "none") {
    return "Not required";
  }
  if (quote.shippingMethod === "free") {
    return "Free (configured for this product)";
  }
  return formatShippingAmount(quote.customerShippingCharge);
};

export const hasPhysicalItems = (
  items: Pick<CheckoutItem, "shippingRequired">[]
) =>
  items.length > 0 &&
  items.some((item) => item.shippingRequired !== false);

export type ServiceabilityStatus =
  | "not_checked"
  | "checking"
  | "verified"
  | "unserviceable"
  | "error"
  | "expired";

export interface CheckoutServiceabilityState {
  inputKey: string | null;
  status: ServiceabilityStatus;
  response: ShippingServiceabilityResponse | null;
  message: string | null;
}

export const getServiceabilityStateForResponse = (
  response: ShippingServiceabilityResponse,
  inputKey: string,
  now = Date.now()
): CheckoutServiceabilityState => {
  if (!response.shippingRequired) {
    return {
      inputKey,
      status: "error",
      response,
      message: "We couldn't verify delivery availability. Please try again.",
    };
  }
  if (!response.serviceable) {
    return {
      inputKey,
      status: "unserviceable",
      response,
      message: getServiceabilityResultMessage(response),
    };
  }
  if (
    !response.serviceabilityEvidenceId ||
    !response.serviceabilityEvidenceExpiresAt
  ) {
    return {
      inputKey,
      status: "error",
      response,
      message: "We couldn't verify delivery availability. Please try again.",
    };
  }
  const expiresAt = new Date(
    response.serviceabilityEvidenceExpiresAt
  ).getTime();
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    return {
      inputKey,
      status: "expired",
      response,
      message: "Delivery verification expired. Check availability again to continue.",
    };
  }
  return {
    inputKey,
    status: "verified",
    response,
    message: getServiceabilityResultMessage(response),
  };
};

export const getServiceabilityErrorState = (
  error: unknown,
  inputKey: string
): CheckoutServiceabilityState => {
  const code = getShippingQuoteErrorCode(error);
  const unavailable =
    code === "SHIPPING_DESTINATION_UNSERVICEABLE" ||
    code === "SHIPPING_DESTINATION_ODA";
  return {
    inputKey,
    status: unavailable ? "unserviceable" : "error",
    response: null,
    message: getServiceabilityErrorMessage(error),
  };
};

export const isServiceabilityStateValid = (
  state: CheckoutServiceabilityState | null,
  inputKey: string | null,
  required: boolean,
  now?: number
) => {
  if (!required) {
    return true;
  }
  const response = state?.response;
  return Boolean(
    state &&
      state.inputKey === inputKey &&
      state.status === "verified" &&
      response?.shippingRequired &&
      response.serviceable &&
      response.serviceabilityEvidenceId &&
      response.serviceabilityEvidenceExpiresAt &&
      (now === undefined ||
        new Date(response.serviceabilityEvidenceExpiresAt).getTime() > now)
  );
};

export const getShippingCheckoutKey = (
  request: ShippingCheckoutRequest,
  items: CheckoutItem[],
  address?: CheckoutAddress | null
) =>
  JSON.stringify({
    request,
    address: address
      ? {
          fullName: address.fullName,
          phone: address.phone,
          addressLine1: address.addressLine1,
          addressLine2: address.addressLine2 ?? "",
          landmark: address.landmark ?? "",
          city: address.city,
          state: address.state,
          country: address.country,
          postalCode: address.postalCode,
          addressType: address.addressType ?? "home",
        }
      : null,
    items: items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId ?? null,
      quantity: item.quantity,
      shippingRequired: item.shippingRequired ?? null,
    })),
  });

export const buildShippingCheckoutRequest = (
  addressId: string | null,
  mode: "cart" | "buyNow",
  items: CheckoutItem[]
): ShippingCheckoutRequest | null => {
  if (!addressId || items.length === 0) {
    return null;
  }
  if (mode === "buyNow") {
    const item = items[0];
    if (!item.productId) {
      return null;
    }
    return {
      addressId,
      mode,
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
    };
  }
  return { addressId, mode };
};

export const getShippingQuoteErrorCode = (
  error: unknown
): string | null => {
  if (!error || typeof error !== "object" || !("response" in error)) {
    return null;
  }
  const response = error.response;
  if (
    !response ||
    typeof response !== "object" ||
    !("data" in response) ||
    !response.data ||
    typeof response.data !== "object" ||
    !("code" in response.data)
  ) {
    return null;
  }
  return typeof response.data.code === "string"
    ? response.data.code
    : null;
};

export const getShippingErrorMessage = (error: unknown) => {
  const code = getShippingQuoteErrorCode(error);
  if (
    code?.startsWith("SHIPPING_PROVIDER_") ||
    code?.startsWith("DELHIVERY_") ||
    code?.startsWith("SHIPPING_SERVICEABILITY_")
  ) {
    return "We couldn't verify delivery availability right now. Please try again shortly.";
  }
  if (code?.startsWith("SHIPPING_")) {
    return "Unable to update delivery details. Please try again.";
  }
  if (
    error &&
    typeof error === "object" &&
    "response" in error &&
    error.response &&
    typeof error.response === "object" &&
    "data" in error.response &&
    error.response.data &&
    typeof error.response.data === "object" &&
    "message" in error.response.data &&
    typeof error.response.data.message === "string"
  ) {
    return error.response.data.message;
  }
  return "Unable to update delivery details. Please try again.";
};

export const getServiceabilityErrorMessage = (error: unknown) => {
  const code = getShippingQuoteErrorCode(error);
  if (code === "SHIPPING_PIN_INVALID") {
    return "Please enter a valid six-digit PIN code.";
  }
  if (
    code === "SHIPPING_DESTINATION_UNSERVICEABLE" ||
    code === "SHIPPING_DESTINATION_ODA"
  ) {
    return "Delivery is unavailable at this PIN code. Please choose another address.";
  }
  return "We couldn't verify delivery right now. Please try again.";
};

export const getServiceabilityResultMessage = (
  response: {
    shippingRequired: boolean;
    serviceable: boolean;
    providers?: {
      checks?: {
        outOfDeliveryArea?: boolean | null;
      }[];
    }[];
  }
) => {
  if (!response.shippingRequired) {
    return null;
  }
  if (response.serviceable) {
    return "Delivery is available to this address.";
  }
  const isOutOfDeliveryArea = response.providers?.some((provider) =>
    provider.checks?.some((check) => check.outOfDeliveryArea === true)
  );
  return isOutOfDeliveryArea
    ? "Delivery is unavailable at this address."
    : "Delivery is unavailable at this PIN code. Please choose another address.";
};
