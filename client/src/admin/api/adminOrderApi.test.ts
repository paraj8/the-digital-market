import { beforeEach, describe, expect, it, vi } from "vitest";

import { adminApi } from "../../api/axios";
import {
  confirmShipmentRejection,
  type AdminShipmentRejectionEvidenceInput,
} from "./adminOrderApi";

vi.mock("../../api/axios", () => ({
  adminApi: {
    post: vi.fn(),
  },
}));

describe("confirmShipmentRejection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("posts the exact confirmed evidence to the authenticated endpoint", async () => {
    const response = {
      success: true,
      data: { _id: "shipment-1" },
    };
    vi.mocked(adminApi.post).mockResolvedValue({ data: response });
    const evidence: AdminShipmentRejectionEvidenceInput = {
      uploadId: "UPL15318878819825959106",
      providerOrderReference: "provider-order-reference-1",
      bookingAttemptRequestedAt: "2026-03-14T11:24:00.000Z",
      successCount: 0,
      failedCount: 1,
      providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND",
      failedUploadReportVerified: true,
      noShipmentCreatedConfirmed: true,
    };

    await expect(
      confirmShipmentRejection("order-1", "shipment-1", evidence)
    ).resolves.toEqual(response);
    expect(adminApi.post).toHaveBeenCalledWith(
      "/admin/orders/order-1/shipments/shipment-1/reconcile-rejection",
      evidence
    );
  });
});
