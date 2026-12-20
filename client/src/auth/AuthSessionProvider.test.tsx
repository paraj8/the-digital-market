import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  customerGet: vi.fn(),
  adminGet: vi.fn(),
}));

vi.mock("../api/axios", () => ({
  customerApi: { get: apiMocks.customerGet },
  adminApi: { get: apiMocks.adminGet },
}));

import AdminProtectedRoute from "../admin/components/auth/AdminProtectedRoute";
import CustomerProtectedRoute from "../user/components/auth/CustomerProtectedRoute";
import { AuthSessionProvider } from "./AuthSessionProvider";
import { getSessionStorageKey } from "./authStorage";

const customer = { id: "customer-1", role: "customer", fullName: "Customer" };
const admin = { id: "admin-1", role: "admin", fullName: "Admin" };

function TestRoutes() {
  return (
    <Routes>
      <Route element={<CustomerProtectedRoute />}>
        <Route path="/profile" element={<p>Customer private page</p>} />
      </Route>
      <Route element={<AdminProtectedRoute />}>
        <Route path="/admin/orders" element={<p>Administrator private page</p>} />
      </Route>
      <Route path="/login" element={<p>Customer login route</p>} />
      <Route path="/admin/login" element={<p>Admin login route</p>} />
      <Route path="/" element={<p>Public storefront</p>} />
    </Routes>
  );
}

function renderApp(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AuthSessionProvider>
          <TestRoutes />
        </AuthSessionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("AuthSessionProvider", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    localStorage.clear();
    apiMocks.customerGet.mockReset();
    apiMocks.adminGet.mockReset();
  });

  it("validates a persisted customer token before rendering a protected page", async () => {
    localStorage.setItem("tdm.customer.token", "customer-token");
    localStorage.setItem("tdm.customer.user", JSON.stringify(customer));
    apiMocks.customerGet.mockResolvedValue({ data: { data: customer } });

    renderApp("/profile");

    expect(await screen.findByText("Customer private page")).toBeTruthy();
    expect(apiMocks.customerGet).toHaveBeenCalledWith("/users/me");
  });

  it("revalidates after returning to a tab and restoring connectivity with throttling", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    localStorage.setItem("tdm.customer.token", "customer-token");
    localStorage.setItem("tdm.customer.user", JSON.stringify(customer));
    apiMocks.customerGet.mockResolvedValue({ data: { data: customer } });

    renderApp("/profile");
    expect(await screen.findByText("Customer private page")).toBeTruthy();
    expect(apiMocks.customerGet).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_061_001);
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(apiMocks.customerGet).toHaveBeenCalledTimes(2));

    now.mockReturnValue(1_072_002);
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(apiMocks.customerGet).toHaveBeenCalledTimes(3));
  });

  it("validates persisted administrator sessions independently", async () => {
    localStorage.setItem("tdm.admin.token", "admin-token");
    localStorage.setItem("tdm.admin.user", JSON.stringify(admin));
    apiMocks.adminGet.mockResolvedValue({ data: { data: admin } });

    renderApp("/admin/orders");

    expect(await screen.findByText("Administrator private page")).toBeTruthy();
    expect(apiMocks.adminGet).toHaveBeenCalledWith("/auth/admin/session");
    expect(apiMocks.customerGet).not.toHaveBeenCalled();
  });

  it("keeps a session on network failure instead of treating it as invalid", async () => {
    localStorage.setItem("tdm.customer.token", "customer-token");
    localStorage.setItem("tdm.customer.user", JSON.stringify(customer));
    apiMocks.customerGet.mockRejectedValue(new Error("offline"));

    renderApp("/profile");

    expect(await screen.findByText("Customer private page")).toBeTruthy();
    expect(localStorage.getItem("tdm.customer.token")).toBe("customer-token");
  });

  it("synchronizes invalidation from another tab and redirects safely", async () => {
    localStorage.setItem("tdm.customer.token", "customer-token");
    localStorage.setItem("tdm.customer.user", JSON.stringify(customer));
    apiMocks.customerGet.mockResolvedValue({ data: { data: customer } });

    renderApp("/profile");
    expect(await screen.findByText("Customer private page")).toBeTruthy();

    localStorage.removeItem(getSessionStorageKey("customer").token);
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: getSessionStorageKey("customer").token,
        oldValue: "customer-token",
        newValue: null,
      })
    );

    expect(await screen.findByText("Customer login route")).toBeTruthy();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await waitFor(() => {
      expect(localStorage.getItem("tdm.customer.user")).toBeNull();
    });
  });

  it("does not end the customer session when the admin context is removed", async () => {
    localStorage.setItem("tdm.customer.token", "customer-token");
    localStorage.setItem("tdm.customer.user", JSON.stringify(customer));
    localStorage.setItem("tdm.admin.token", "admin-token");
    localStorage.setItem("tdm.admin.user", JSON.stringify(admin));
    apiMocks.customerGet.mockResolvedValue({ data: { data: customer } });
    apiMocks.adminGet.mockResolvedValue({ data: { data: admin } });

    renderApp("/");
    expect(await screen.findByText("Public storefront")).toBeTruthy();
    await waitFor(() => expect(apiMocks.adminGet).toHaveBeenCalled());

    localStorage.removeItem(getSessionStorageKey("admin").token);
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: getSessionStorageKey("admin").token,
        oldValue: "admin-token",
        newValue: null,
      })
    );

    expect(screen.getByText("Public storefront")).toBeTruthy();
    expect(localStorage.getItem("tdm.customer.token")).toBe("customer-token");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
