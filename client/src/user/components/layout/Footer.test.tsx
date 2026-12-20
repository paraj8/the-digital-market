import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import Footer from "./Footer";

afterEach(cleanup);

describe("customer footer", () => {
  it("links to storefront, account, orders, and all support and legal pages", () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );

    const expectedLinks = [
      ["Home", "/"],
      ["Shop All Products", "/products"],
      ["My Account", "/profile"],
      ["My Orders", "/orders"],
      ["Track Order", "/orders"],
      ["Contact Us", "/contact"],
      ["Shipping Policy", "/shipping-policy"],
      ["Return Policy", "/return-policy"],
      ["Refund & Cancellation Policy", "/refund-policy"],
      ["Privacy Policy", "/privacy-policy"],
      ["Terms & Conditions", "/terms"],
      ["Grievance Redressal", "/contact#grievance"],
    ];

    for (const [label, href] of expectedLinks) {
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(
        href
      );
    }
  });

  it("shows working business contact links, supported payment methods, and the current year", () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("link", {
        name: "thedigitalmarket.in@gmail.com",
      }).getAttribute("href")
    ).toBe("mailto:thedigitalmarket.in@gmail.com");
    expect(
      screen.getByRole("link", { name: "+91 82713 24860" }).getAttribute("href")
    ).toBe("tel:+918271324860");
    expect(
      screen.getByRole("link", { name: "WhatsApp support" }).getAttribute("href")
    ).toBe("https://wa.me/918271324860");
    expect(screen.getByText("Secure payments powered by Razorpay")).toBeTruthy();
    expect(screen.queryByText(/cash on delivery|cod/i)).toBeNull();
    expect(
      screen.getByText(
        new RegExp(`© ${new Date().getFullYear()} The Digital Market`)
      )
    ).toBeTruthy();
    expect(
      screen.getByText("2/69A Tanwar Colony, Dum Dum Road, Kolkata, West Bengal 700074, India")
    ).toBeTruthy();
  });
});
