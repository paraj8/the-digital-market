import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { BUSINESS_INFO } from "../../config/businessInfo";
import ContactPage from "./ContactPage";

afterEach(cleanup);

describe("ContactPage", () => {
  it("shows direct support actions and shared business contact details", () => {
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "How can we help you?" })
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start Chat" }).getAttribute("href"))
      .toBe(BUSINESS_INFO.whatsappUrl);
    expect(screen.getByRole("link", { name: "Send Email" }).getAttribute("href"))
      .toBe(`mailto:${BUSINESS_INFO.email}`);
    expect(screen.getByRole("link", { name: "Call Now" }).getAttribute("href"))
      .toBe(BUSINESS_INFO.phoneHref);
    expect(screen.getByText(BUSINESS_INFO.grievanceOfficer)).toBeTruthy();
    expect(screen.getAllByText(BUSINESS_INFO.address).length).toBeGreaterThan(0);
    expect(screen.getAllByText(BUSINESS_INFO.supportHours).length).toBeGreaterThan(0);
    expect(screen.queryByText(/20FAEPM9366Q1ZJ/)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("provides working support routes and accessible FAQ disclosures", () => {
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("link", { name: "Track my order" }).getAttribute("href"))
      .toBe("/orders");
    expect(screen.getByRole("link", { name: "Shipping and delivery" }).getAttribute("href"))
      .toBe("/shipping-policy");
    expect(screen.getByRole("link", { name: "Privacy requests" }).getAttribute("href"))
      .toBe("/privacy-policy#your-privacy-rights");
    expect(screen.getByRole("link", { name: "Grievance redressal" }).getAttribute("href"))
      .toBe("/contact#grievance");
    expect(screen.getByRole("link", { name: "GST invoice enquiries" }).getAttribute("href"))
      .toContain("mailto:");
    expect(screen.getByText("How do I track my order?").closest("details")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Razorpay Privacy Policy" })).toBeNull();
  });

  it("publishes metadata and uses the supplied contact details in grievance redressal", () => {
    render(
      <MemoryRouter>
        <ContactPage />
      </MemoryRouter>
    );

    expect(document.title).toBe("Contact Us | The Digital Market");
    expect(
      document.querySelector('link[rel="canonical"]')?.getAttribute("href")
    ).toBe("https://thedigitalmarket.online/contact");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content"))
      .toBe("https://thedigitalmarket.online/contact");

    const grievance = screen.getByRole("region", { name: "Grievance redressal" });
    expect(within(grievance).getByText(BUSINESS_INFO.grievanceOfficer))
      .toBeTruthy();
  });
});
