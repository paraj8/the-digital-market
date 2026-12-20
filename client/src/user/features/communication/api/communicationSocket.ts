import { io, type Socket } from "socket.io-client";
import {
  AUTH_SESSION_CHANGE_EVENT,
  clearSession,
  getSessionStorageKey,
  getSessionToken,
  type AuthContext,
  type AuthSessionChange,
} from "../../../../auth/authStorage";

let socket: Socket | null = null;
let activeToken: string | null = null;
let activeContext: AuthContext | null = null;

export const disconnectCommunicationSocket = () => {
  socket?.disconnect();
  socket = null;
  activeToken = null;
  activeContext = null;
};

const isSessionChange = (event: Event): event is CustomEvent<AuthSessionChange> =>
  "detail" in event &&
  Boolean((event as CustomEvent<AuthSessionChange>).detail?.context);

if (typeof window !== "undefined") {
  window.addEventListener(AUTH_SESSION_CHANGE_EVENT, (event) => {
    if (
      isSessionChange(event) &&
      event.detail.context === activeContext &&
      event.detail.reason !== "login" &&
      event.detail.reason !== "update"
    ) {
      disconnectCommunicationSocket();
    }
  });

  window.addEventListener("storage", (event) => {
    if (!event.key) return;
    for (const context of ["customer", "admin"] as const) {
      if (
        event.key === getSessionStorageKey(context).token &&
        event.newValue === null &&
        context === activeContext
      ) {
        disconnectCommunicationSocket();
      }
    }
  });
}

export const getCommunicationSocket = (isAdmin = false) => {
  const context: AuthContext = isAdmin ? "admin" : "customer";
  const token = getSessionToken(context);
  if (!token) {
    if (activeContext === context) disconnectCommunicationSocket();
    return null;
  }

  if (socket && (activeToken !== token || activeContext !== context)) {
    disconnectCommunicationSocket();
  }

  if (!socket) {
    activeToken = token;
    activeContext = context;
    const apiUrl = new URL(
      import.meta.env.VITE_API_URL || "http://localhost:5000/api/v1",
      window.location.origin
    );
    socket = io(apiUrl.origin, {
      auth: { token },
      autoConnect: true,
      transports: ["websocket", "polling"],
    });
    socket.on("connect_error", (error: Error & { data?: { code?: string } }) => {
      const invalidSessionCodes = new Set([
        "AUTH_REQUIRED",
        "TOKEN_EXPIRED",
        "TOKEN_INVALID",
        "SESSION_REVOKED",
        "ACCOUNT_NOT_FOUND",
        "ACCOUNT_DELETED",
        "ACCOUNT_BLOCKED",
        "ACCOUNT_UNVERIFIED",
      ]);
      if (error.data?.code && invalidSessionCodes.has(error.data.code)) {
        clearSession(context, "expired", token);
      }
    });
  }

  return socket;
};
