import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import CheckoutReview from "./CheckoutReview";

afterEach(cleanup);

describe("checkout legal links", () => {
  it("makes the purchase policies available beside the payment action", () => {
    render(
      <MemoryRouter>
        <CheckoutReview
          items={[]}
          address={null}
          summary={{
            subtotal: 0,
            shipping: 0,
            discount: 0,
            tax: 0,
            total: 0,
          }}
          additionalDiscount={0}
          couponCode={null}
          couponDiscount={0}
          discountQueryError={null}
          paymentMethod="Razorpay"
          onConfirm={() => undefined}
        />
      </MemoryRouter>
    );

    const policyLinks = [
      ["Terms & Conditions", "/terms"],
      ["Privacy Policy", "/privacy-policy"],
      ["Shipping Policy", "/shipping-policy"],
      ["Refund & Cancellation Policy", "/refund-policy"],
    ];
    const paymentButton = screen.getByRole("button", { name: "Confirm & Pay" });

    for (const [label, href] of policyLinks) {
      const link = screen.getByRole("link", { name: label });
      expect(link.getAttribute("href")).toBe(href);
      expect(
        paymentButton.compareDocumentPosition(link) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });
});
