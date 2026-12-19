import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkPinCodeServiceability,
  checkPinCodeTransitEstimate,
} from "../../features/checkout/api/shippingApi";
import type {
  PinCodeServiceabilityResponse,
  PinCodeTransitEstimateContext,
  PinCodeTransitEstimateResponse,
} from "../../features/checkout/types/shipping";
import DeliveryPinCheck from "./DeliveryPinCheck";

vi.mock("../../features/checkout/api/shippingApi", () => ({
  checkPinCodeServiceability: vi.fn(),
  checkPinCodeTransitEstimate: vi.fn(),
}));

const checkPinCode = vi.mocked(checkPinCodeServiceability);
const checkTransit = vi.mocked(checkPinCodeTransitEstimate);
const productContext: PinCodeTransitEstimateContext = {
  mode: "product",
  productId: "product-1",
  variantId: "variant-1",
  quantity: 2,
};

const serviceabilityResponse = (
  pinCode = "700012",
  serviceable = true
): PinCodeServiceabilityResponse => ({
  providerId: "delhivery",
  serviceable,
  reason: serviceable ? null : "This PIN is marked out of the delivery area.",
  pinCode,
  city: "Kolkata",
  district: "Kolkata",
  state: "WB",
  prepaidSupported: serviceable,
  codSupported: true,
  pickupSupported: true,
  outOfDeliveryArea: !serviceable,
  provider: "delhivery",
  metadata: {},
});

const transitResponse = (
  pinCode = "700012",
  tatDays = 6,
  warehouseId = "warehouse-1",
  warehouseName = "North"
): PinCodeTransitEstimateResponse => ({
  providerId: "delhivery",
  pinCode,
  status: "available",
  reason: null,
  estimates: [
    {
      warehouseId,
      warehouseName,
      status: "available",
      transportMode: "S",
      shippingMethod: "Surface",
      tatDays,
    },
  ],
});

const submitCheck = () => {
  fireEvent.change(screen.getByLabelText("Delivery PIN code"), {
    target: { value: "700012" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
};

describe("DeliveryPinCheck", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    checkPinCode.mockReset();
    checkTransit.mockReset();
    checkPinCode.mockResolvedValue(serviceabilityResponse());
    checkTransit.mockResolvedValue(transitResponse());
  });

  it("shows serviceability, verified Surface method and the handover-based duration", async () => {
    render(
      <DeliveryPinCheck context={productContext} contextKey="product-variant-1" />
    );
    submitCheck();

    await screen.findByText("Supported shipping method: Surface");
    expect(
      screen.getByText("Estimated transit: 6 days after handover")
    ).toBeTruthy();
    expect(
      screen.getByText("Prepaid delivery is available for 700012.")
    ).toBeTruthy();
    expect(checkPinCode).toHaveBeenCalledWith(
      "700012",
      expect.any(AbortSignal)
    );
    expect(checkTransit).toHaveBeenCalledWith(
      "700012",
      productContext,
      expect.any(AbortSignal)
    );
  });

  it("keeps successful serviceability visible when the TAT request fails", async () => {
    checkTransit.mockRejectedValue(new Error("provider timeout"));
    render(<DeliveryPinCheck context={productContext} />);
    submitCheck();

    expect(
      await screen.findByText(
        "Prepaid delivery is available for 700012."
      )
    ).toBeTruthy();
    expect(
      await screen.findByText(
        "A transit estimate is unavailable right now."
      )
    ).toBeTruthy();
  });

  it("reports serviceability errors without attempting a TAT request", async () => {
    checkPinCode.mockRejectedValue(new Error("service unavailable"));
    render(<DeliveryPinCheck context={productContext} />);
    submitCheck();

    expect(
      (await screen.findByRole("alert")).textContent
    ).toContain("service unavailable");
    expect(checkTransit).not.toHaveBeenCalled();
  });

  it("shows unavailable states for unresolved warehouse origins and unsupported modes", async () => {
    const { rerender } = render(
      <DeliveryPinCheck context={productContext} contextKey="missing-origin" />
    );
    checkTransit.mockResolvedValueOnce({
      providerId: "delhivery",
      pinCode: "700012",
      status: "unavailable",
      reason: "warehouse_origin_unavailable",
      estimates: [],
    });
    submitCheck();
    expect(
      await screen.findByText(
        "A fulfilment warehouse origin could not be resolved."
      )
    ).toBeTruthy();

    checkTransit.mockResolvedValueOnce({
      providerId: "delhivery",
      pinCode: "700012",
      status: "unavailable",
      reason: "shipping_mode_unavailable",
      estimates: [],
    });
    rerender(
      <DeliveryPinCheck context={productContext} contextKey="unsupported-mode" />
    );
    expect(
      await screen.findByText(
        "No verified shipping method is available for this route."
      )
    ).toBeTruthy();
  });

  it("does not display malformed or zero-day TAT payloads", async () => {
    checkTransit.mockResolvedValue({
      ...transitResponse(),
      estimates: [
        {
          ...transitResponse().estimates[0],
          tatDays: 0,
        },
      ],
    });
    render(<DeliveryPinCheck context={productContext} />);
    submitCheck();

    expect(
      await screen.findByText(
        "A transit estimate is unavailable right now."
      )
    ).toBeTruthy();
    expect(screen.queryByText(/0 days/)).toBeNull();
  });

  it("shows independent loading feedback and responsive mobile/desktop layout", async () => {
    let resolveTransit:
      | ((value: PinCodeTransitEstimateResponse) => void)
      | undefined;
    checkTransit.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTransit = resolve;
        })
    );
    render(<DeliveryPinCheck context={productContext} />);
    submitCheck();

    expect(
      await screen.findByText("Checking transit estimate...")
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check" }).parentElement?.className)
      .toContain("sm:flex-row");
    resolveTransit?.(transitResponse());
    expect(
      await screen.findByText("Estimated transit: 6 days after handover")
    ).toBeTruthy();
  });

  it("ignores stale TAT responses after the selected variant changes", async () => {
    let resolveFirst:
      | ((value: PinCodeTransitEstimateResponse) => void)
      | undefined;
    let resolveSecond:
      | ((value: PinCodeTransitEstimateResponse) => void)
      | undefined;
    checkTransit
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          })
      );
    const { rerender } = render(
      <DeliveryPinCheck context={productContext} contextKey="variant-1" />
    );
    submitCheck();
    await waitFor(() => expect(checkTransit).toHaveBeenCalledTimes(1));

    const nextContext: PinCodeTransitEstimateContext = {
      mode: "product",
      productId: "product-1",
      variantId: "variant-2",
      quantity: 3,
    };
    rerender(
      <DeliveryPinCheck context={nextContext} contextKey="variant-2-qty-3" />
    );
    await waitFor(() => expect(checkTransit).toHaveBeenCalledTimes(2));
    resolveFirst?.(transitResponse("700012", 4));
    resolveSecond?.(transitResponse("700012", 8));

    expect(
      await screen.findByText("Estimated transit: 8 days after handover")
    ).toBeTruthy();
    expect(screen.queryByText("Estimated transit: 4 days after handover"))
      .toBeNull();
    expect(checkPinCode).toHaveBeenCalledTimes(1);
    expect(checkTransit).toHaveBeenLastCalledWith(
      "700012",
      nextContext,
      expect.any(AbortSignal)
    );
  });

  it("rechecks a changed destination PIN and shows separate cart warehouse estimates", async () => {
    checkPinCode.mockImplementation(async (pinCode) =>
      serviceabilityResponse(pinCode)
    );
    checkTransit.mockImplementation(async (pinCode, context) =>
      context.mode === "cart"
        ? {
            providerId: "delhivery",
            pinCode,
            status: "available",
            reason: null,
            estimates: [
              {
                warehouseId: "warehouse-1",
                warehouseName: "North",
                status: "available",
                transportMode: "S",
                shippingMethod: "Surface",
                tatDays: 3,
              },
              {
                warehouseId: "warehouse-2",
                warehouseName: "South",
                status: "available",
                transportMode: "S",
                shippingMethod: "Surface",
                tatDays: 7,
              },
            ],
          }
        : transitResponse(pinCode)
    );
    const { rerender } = render(
      <DeliveryPinCheck context={productContext} />
    );
    submitCheck();
    await screen.findByText("Estimated transit: 6 days after handover");

    fireEvent.change(screen.getByLabelText("Delivery PIN code"), {
      target: { value: "110001" },
    });
    await waitFor(() => expect(checkPinCode).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(checkTransit).toHaveBeenLastCalledWith(
        "110001",
        productContext,
        expect.any(AbortSignal)
      )
    );

    rerender(
      <DeliveryPinCheck
        context={{ mode: "cart" }}
        contextKey="cart-lines-and-warehouses"
      />
    );
    expect(
      await screen.findByText(
        "Estimated transit: 3 days after handover"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Estimated transit: 7 days after handover")
    ).toBeTruthy();
    expect(screen.getAllByTestId("transit-estimate")).toHaveLength(2);
    expect(checkTransit).toHaveBeenLastCalledWith(
      "110001",
      { mode: "cart" },
      expect.any(AbortSignal)
    );
  });
});
