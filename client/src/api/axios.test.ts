import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
} from "axios";
import { adminApi, customerApi } from "./axios";
import {
  AUTH_SESSION_CHANGE_EVENT,
  getSessionToken,
  saveSession,
  type AuthSessionChange,
} from "../auth/authStorage";

const originalCustomerAdapter = customerApi.defaults.adapter;
const originalAdminAdapter = adminApi.defaults.adapter;

const statusAdapter = (status: number, code: string): AxiosAdapter =>
  async (config) => {
    throw new AxiosError(
      "Request failed",
      "ERR_BAD_REQUEST",
      config,
      undefined,
      {
        data: { code },
        status,
        statusText: "Request failed",
        headers: AxiosHeaders.from({}),
        config,
      }
    );
  };

afterEach(() => {
  customerApi.defaults.adapter = originalCustomerAdapter;
  adminApi.defaults.adapter = originalAdminAdapter;
  localStorage.clear();
});

describe("API authentication failure handling", () => {
  it("clears an invalid customer session once without retrying the request", async () => {
    saveSession("customer", "expired-customer-token", {
      id: "customer-1",
      role: "customer",
    });
    const changes: AuthSessionChange[] = [];
    const listener = (event: Event) => {
      changes.push((event as CustomEvent<AuthSessionChange>).detail);
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, listener);
    const adapter = statusAdapter(401, "TOKEN_EXPIRED");
    const adapterSpy = vi.fn(adapter);
    customerApi.defaults.adapter = adapterSpy;

    await expect(customerApi.post("/orders", { id: "order-1" })).rejects.toBeInstanceOf(
      AxiosError
    );

    window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, listener);
    expect(getSessionToken("customer")).toBeNull();
    expect(adapterSpy).toHaveBeenCalledTimes(1);
    expect(changes.filter((change) => change.reason === "expired")).toHaveLength(1);
  });

  it("deduplicates concurrent 401 session-expiration transitions", async () => {
    saveSession("customer", "expired-customer-token", {
      id: "customer-1",
      role: "customer",
    });
    const changes: AuthSessionChange[] = [];
    const listener = (event: Event) => {
      changes.push((event as CustomEvent<AuthSessionChange>).detail);
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, listener);
    const adapterSpy = vi.fn(statusAdapter(401, "TOKEN_EXPIRED"));
    customerApi.defaults.adapter = adapterSpy;

    await Promise.allSettled([
      customerApi.get("/account/me"),
      customerApi.get("/orders"),
    ]);

    window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, listener);
    expect(adapterSpy).toHaveBeenCalledTimes(2);
    expect(changes.filter((change) => change.reason === "expired")).toHaveLength(1);
    expect(getSessionToken("customer")).toBeNull();
  });

  it("does not end a session for permissions, outages or network errors", async () => {
    saveSession("customer", "valid-customer-token", {
      id: "customer-1",
      role: "customer",
    });
    customerApi.defaults.adapter = statusAdapter(403, "FORBIDDEN");
    await expect(customerApi.get("/protected")).rejects.toBeInstanceOf(AxiosError);
    expect(getSessionToken("customer")).toBe("valid-customer-token");

    customerApi.defaults.adapter = statusAdapter(401, "INVALID_CREDENTIALS");
    await expect(customerApi.post("/auth/login", {})).rejects.toBeInstanceOf(
      AxiosError
    );
    expect(getSessionToken("customer")).toBe("valid-customer-token");

    customerApi.defaults.adapter = statusAdapter(503, "SERVICE_UNAVAILABLE");
    await expect(customerApi.get("/protected")).rejects.toBeInstanceOf(AxiosError);
    expect(getSessionToken("customer")).toBe("valid-customer-token");

    customerApi.defaults.adapter = async (config) => {
      throw new AxiosError("Network Error", "ERR_NETWORK", config);
    };
    await expect(customerApi.get("/protected")).rejects.toBeInstanceOf(AxiosError);
    expect(getSessionToken("customer")).toBe("valid-customer-token");
  });

  it("invalidates only the matching admin session", async () => {
    saveSession("customer", "customer-token", {
      id: "customer-1",
      role: "customer",
    });
    saveSession("admin", "admin-token", {
      id: "admin-1",
      role: "admin",
    });
    adminApi.defaults.adapter = statusAdapter(401, "TOKEN_INVALID");

    await expect(adminApi.get("/admin/orders")).rejects.toBeInstanceOf(AxiosError);

    expect(getSessionToken("admin")).toBeNull();
    expect(getSessionToken("customer")).toBe("customer-token");
  });

  it("does not let an old request clear a newly authenticated session", async () => {
    saveSession("customer", "old-token", {
      id: "old-user",
      role: "customer",
    });
    let rejectOldRequest: (() => void) | undefined;
    customerApi.defaults.adapter = (config) =>
      new Promise((_resolve, reject) => {
        rejectOldRequest = () => {
          reject(
            new AxiosError(
              "Request failed",
              "ERR_BAD_REQUEST",
              config,
              undefined,
              {
                data: { code: "TOKEN_EXPIRED" },
                status: 401,
                statusText: "Unauthorized",
                headers: AxiosHeaders.from({}),
                config,
              }
            )
          );
        };
      });

    const oldRequest = customerApi.get("/account/me");
    await vi.waitFor(() => expect(rejectOldRequest).toBeDefined());
    saveSession("customer", "new-token", {
      id: "new-user",
      role: "customer",
    });
    rejectOldRequest?.();
    await expect(oldRequest).rejects.toBeInstanceOf(AxiosError);

    expect(getSessionToken("customer")).toBe("new-token");
  });
});
