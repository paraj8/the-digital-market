export type AuthContext = "customer" | "admin";
export type SessionChangeReason =
  | "login"
  | "update"
  | "logout"
  | "expired"
  | "external";

export interface AuthUser {
  id?: string;
  _id?: string;
  fullName?: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  [key: string]: unknown;
}

export interface AuthSessionChange {
  context: AuthContext;
  reason: SessionChangeReason;
}

const STORAGE_KEYS: Record<AuthContext, { token: string; user: string }> = {
  customer: {
    token: "tdm.customer.token",
    user: "tdm.customer.user",
  },
  admin: {
    token: "tdm.admin.token",
    user: "tdm.admin.user",
  },
};

export const AUTH_SESSION_CHANGE_EVENT = "tdm:auth-session-change";

const dispatchSessionChange = (change: AuthSessionChange) => {
  window.dispatchEvent(
    new CustomEvent<AuthSessionChange>(AUTH_SESSION_CHANGE_EVENT, { detail: change })
  );
};

export const getSessionToken = (context: AuthContext) =>
  localStorage.getItem(STORAGE_KEYS[context].token);

export const getSessionUser = (context: AuthContext): AuthUser | null => {
  const storedUser = localStorage.getItem(STORAGE_KEYS[context].user);
  if (!storedUser) return null;

  try {
    const user: unknown = JSON.parse(storedUser);
    return user && typeof user === "object" && !Array.isArray(user)
      ? (user as AuthUser)
      : null;
  } catch {
    return null;
  }
};

export const saveSession = (
  context: AuthContext,
  token: string,
  user: AuthUser
) => {
  const keys = STORAGE_KEYS[context];
  localStorage.setItem(keys.token, token);
  localStorage.setItem(keys.user, JSON.stringify(user));
  dispatchSessionChange({ context, reason: "login" });
};

export const saveSessionUser = (context: AuthContext, user: AuthUser) => {
  localStorage.setItem(STORAGE_KEYS[context].user, JSON.stringify(user));
  dispatchSessionChange({ context, reason: "update" });
};

export const clearSession = (
  context: AuthContext,
  reason: SessionChangeReason = "logout",
  expectedToken?: string
) => {
  const keys = STORAGE_KEYS[context];
  const currentToken = localStorage.getItem(keys.token);
  if (expectedToken && currentToken !== expectedToken) return false;

  const change = { context, reason };
  localStorage.removeItem(keys.token);
  localStorage.removeItem(keys.user);
  dispatchSessionChange(change);
  broadcastSessionChange(change);
  return true;
};

export const migrateLegacySession = () => {
  const legacyToken = localStorage.getItem("token");
  const legacyUser = localStorage.getItem("user");
  if (!legacyToken && !legacyUser) return;

  let user: AuthUser | null = null;
  if (legacyUser) {
    try {
      const parsed: unknown = JSON.parse(legacyUser);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        user = parsed as AuthUser;
      }
    } catch {
      user = null;
    }
  }

  const context: AuthContext =
    user?.role === "admin" || user?.role === "staff" ? "admin" : "customer";
  const keys = STORAGE_KEYS[context];
  if (legacyToken && !localStorage.getItem(keys.token)) {
    localStorage.setItem(keys.token, legacyToken);
  }
  if (legacyUser && !localStorage.getItem(keys.user)) {
    localStorage.setItem(keys.user, JSON.stringify(user ?? {}));
  }

  localStorage.removeItem("token");
  localStorage.removeItem("user");
};

export const subscribeToCrossTabSessionChanges = (
  listener: (change: AuthSessionChange) => void
) => {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel("tdm-auth-session");

  const onMessage = (event: MessageEvent<unknown>) => {
    const change = event.data as Partial<AuthSessionChange> | null;
    if (
      change &&
      (change.context === "customer" || change.context === "admin") &&
      ["login", "update", "logout", "expired", "external"].includes(
        String(change.reason)
      )
    ) {
      listener(change as AuthSessionChange);
    }
  };

  channel.addEventListener("message", onMessage);
  return () => channel.close();
};

const broadcastSessionChange = (change: AuthSessionChange) => {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("tdm-auth-session");
  channel.postMessage(change);
  setTimeout(() => channel.close(), 0);
};

export const getSessionStorageKey = (context: AuthContext) =>
  STORAGE_KEYS[context];

export const safeCustomerReturnTo = (value: unknown) => {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return null;
  }

  const pathname = value.split(/[?#]/, 1)[0];
  if (
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/verify-") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/checkout" ||
    pathname.startsWith("/checkout/")
  ) {
    return null;
  }

  return value;
};

export const safeAdminReturnTo = (value: unknown) => {
  if (
    typeof value !== "string" ||
    !(value === "/admin" || value.startsWith("/admin/")) ||
    value.includes("\\") ||
    value.startsWith("/admin/login")
  ) {
    return null;
  }

  return value;
};
