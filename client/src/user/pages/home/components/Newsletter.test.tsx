import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BUSINESS_INFO } from "../../../config/businessInfo";
import Newsletter from "./desktop/Newsletter";
import MobileNewsletter from "./mobile/MobileNewsletter";

afterEach(cleanup);

describe("marketing preference links", () => {
  it.each([
    ["desktop newsletter", Newsletter],
    ["mobile newsletter", MobileNewsletter],
  ])("%s uses a real email action instead of a nonfunctional form", (_name, Component) => {
    render(<Component />);

    expect(
      screen.getByRole("link", { name: "Email support about marketing preferences" })
        .getAttribute("href")
    ).toBe(
      `mailto:${BUSINESS_INFO.email}?subject=Marketing%20preferences`
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/unsubscribe anytime/i)).toBeNull();
  });
});
