import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSession,
  getSessionToken,
  getSessionUser,
  migrateLegacySession,
  saveSession,
  safeAdminReturnTo,
  safeCustomerReturnTo,
} from "./authStorage";

describe("authStorage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("migrates the legacy shared token into the matching admin context", () => {
    localStorage.setItem("token", "legacy-admin-token");
    localStorage.setItem(
      "user",
      JSON.stringify({ id: "staff-1", role: "staff" })
    );

    migrateLegacySession();

    expect(getSessionToken("admin")).toBe("legacy-admin-token");
    expect(getSessionToken("customer")).toBeNull();
    expect(getSessionUser("admin")?.id).toBe("staff-1");
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
  });

  it("keeps customer and admin credentials isolated", () => {
    localStorage.setItem("guest-cart", JSON.stringify(["guest-item"]));
    saveSession("customer", "customer-token", {
      id: "customer-1",
      role: "customer",
    });
    saveSession("admin", "admin-token", {
      id: "admin-1",
      role: "admin",
    });

    clearSession("admin", "logout");

    expect(getSessionToken("customer")).toBe("customer-token");
    expect(getSessionToken("admin")).toBeNull();
    expect(getSessionUser("customer")?.id).toBe("customer-1");
    expect(localStorage.getItem("guest-cart")).toBe(
      JSON.stringify(["guest-item"])
    );
  });

  it("does not let a late invalid-session response clear newer credentials", () => {
    saveSession("customer", "old-token", { id: "old", role: "customer" });
    saveSession("customer", "new-token", { id: "new", role: "customer" });

    expect(clearSession("customer", "expired", "old-token")).toBe(false);
    expect(getSessionToken("customer")).toBe("new-token");
  });

  it("only restores safe internal routes", () => {
    expect(safeCustomerReturnTo("/orders?tab=recent")).toBe("/orders?tab=recent");
    expect(safeCustomerReturnTo("//outside.example")).toBeNull();
    expect(safeCustomerReturnTo("/admin/orders")).toBeNull();
    expect(safeCustomerReturnTo("/checkout/review")).toBeNull();
    expect(safeAdminReturnTo("/admin/orders")).toBe("/admin/orders");
    expect(safeAdminReturnTo("/admin/login")).toBeNull();
    expect(safeAdminReturnTo("/login")).toBeNull();
  });
});
