import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useNavigate, useLocation, Link, MemoryRouter, Route, Routes } from "react-router-dom";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import CustomerScrollRestoration from "./CustomerScrollRestoration";

function TestPage() {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <main>
      <p data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</p>
      <Link to="/shipping-policy">Shipping policy</Link>
      <Link to="/products?category=toys">Filter products</Link>
      <Link to="/privacy-policy#grievance">Grievance section</Link>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
      {location.pathname === "/privacy-policy" && (
        <section id="grievance">Grievance details</section>
      )}
    </main>
  );
}

function renderWithRouter(initialEntry = "/products") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CustomerScrollRestoration />
      <Routes>
        <Route path="*" element={<TestPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("CustomerScrollRestoration", () => {
  let scrollTo: Mock<(position: ScrollToOptions | number, y?: number) => void>;
  let scrollIntoView: Mock<
    (options?: boolean | ScrollIntoViewOptions) => void
  >;

  beforeEach(() => {
    let scrollY = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });
    scrollTo = vi.fn((position: ScrollToOptions | number, y?: number) => {
      scrollY =
        typeof position === "number" ? y ?? 0 : position.top ?? scrollY;
    });
    Object.defineProperty(window, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
    scrollIntoView = vi.fn<
      (options?: boolean | ScrollIntoViewOptions) => void
    >();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("resets on a new page and restores positions on browser history navigation", () => {
    renderWithRouter();

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 420,
    });
    fireEvent.scroll(window);
    fireEvent.click(screen.getByRole("link", { name: "Shipping policy" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "auto" });

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 80,
    });
    fireEvent.scroll(window);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("location").textContent).toBe("/products");
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 420, behavior: "auto" });

    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    expect(screen.getByTestId("location").textContent).toBe("/shipping-policy");
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 80, behavior: "auto" });
  });

  it("does not reset for query-only changes", () => {
    renderWithRouter();
    scrollTo.mockClear();

    fireEvent.click(screen.getByRole("link", { name: "Filter products" }));

    expect(screen.getByTestId("location").textContent).toBe(
      "/products?category=toys"
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("preserves hash navigation to a section", () => {
    renderWithRouter();

    fireEvent.click(screen.getByRole("link", { name: "Grievance section" }));

    expect(screen.getByTestId("location").textContent).toBe(
      "/privacy-policy#grievance"
    );
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "auto",
    });
  });

  it("scrolls to the top when the current page is selected again", () => {
    renderWithRouter("/shipping-policy");
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 300,
    });
    scrollTo.mockClear();

    fireEvent.click(screen.getByRole("link", { name: "Shipping policy" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });
});
