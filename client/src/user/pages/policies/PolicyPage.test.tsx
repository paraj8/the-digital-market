import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import PolicyPage from "./PolicyPage";
import type { PolicySlug } from "./policyContent";

afterEach(cleanup);

const pageTitles: Array<[PolicySlug, string]> = [
  ["privacy-policy", "Privacy Policy"],
  ["terms", "Terms & Conditions"],
  ["shipping-policy", "Shipping Policy"],
  ["return-policy", "Return Policy"],
  ["refund-policy", "Refund & Cancellation Policy"],
];

describe("customer policy pages", () => {
  it.each(pageTitles)(
    "renders the %s page with a breadcrumb and section navigation",
    (slug, title) => {
      render(
        <MemoryRouter>
          <PolicyPage slug={slug} />
        </MemoryRouter>
      );

      expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
      expect(screen.getByLabelText("Breadcrumb")).toBeTruthy();
      expect(screen.getAllByLabelText("On this page").length).toBeGreaterThan(0);
      expect(screen.getByText("Last updated: 20 December 2026")).toBeTruthy();
      expect(
        document.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe(`https://thedigitalmarket.online/${slug}`);
      expect(document.title).toBe(`${title} | The Digital Market`);
    }
  );

  it("publishes privacy rights, verified grievance details, and no internal setup notes", () => {
    render(
      <MemoryRouter>
        <PolicyPage slug="privacy-policy" />
      </MemoryRouter>
    );

    expect(
      screen.getByText(/request access to information about your personal data/i)
    ).toBeTruthy();
    expect(screen.getByText(/Cart contents are processed by our cart service/i))
      .toBeTruthy();
    expect(screen.getByText(/grievances should be acknowledged within 48 hours/i)).toBeTruthy();
    expect(screen.getByText(/Bhaskar Mandal/)).toBeTruthy();
    expect(
      screen.getAllByText(
        /2\/69A Tanwar Colony, Dum Dum Road, Kolkata, West Bengal 700074, India/
      ).length
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText(/has not been supplied|must be confirmed|checkout currently does not/i)
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Razorpay Privacy Policy" }).getAttribute("href"))
      .toBe("https://razorpay.com/privacy-policy/");
  });

  it("numbers the 23 terms sections and keeps the legal policies linked", () => {
    render(
      <MemoryRouter>
        <PolicyPage slug="terms" />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /23\.\s*Business contact information/,
      })
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Shipping Policy" }).getAttribute("href"))
      .toBe("/shipping-policy");
  });
});
