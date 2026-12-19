import { describe, expect, it } from "vitest";

import {
  getFulfilmentNotice,
  getOrderProgress,
  ORDER_PROGRESS_STAGES,
} from "./orderWorkflow";

describe("order progress", () => {
  it("uses the current order status without adding unrecorded stages", () => {
    expect(ORDER_PROGRESS_STAGES).toEqual([
      "pending",
      "confirmed",
      "processing",
      "shipped",
      "delivered",
    ]);
    expect(getOrderProgress("processing")).toEqual({
      currentIndex: 2,
      cancelled: false,
    });
  });

  it("treats cancellation as a separate terminal state", () => {
    expect(getOrderProgress("cancelled")).toEqual({
      currentIndex: -1,
      cancelled: true,
    });
  });

  it("surfaces partial shipments and fulfilment exceptions", () => {
    expect(getFulfilmentNotice("partially_shipped")).toBe("Partially shipped");
    expect(getFulfilmentNotice("tracking_exception")).toBe(
      "Shipment exception"
    );
    expect(getFulfilmentNotice("ready")).toBeNull();
  });
});
