import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import axios from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { adminApi, customerApi } from "../api/axios";
import SessionExpiredDialog from "./SessionExpiredDialog";
import {
  AuthSessionContext,
  type SessionNotice,
} from "./authSessionContext";
import {
  AUTH_SESSION_CHANGE_EVENT,
  getSessionStorageKey,
  getSessionToken,
  getSessionUser,
  migrateLegacySession,
  safeAdminReturnTo,
  safeCustomerReturnTo,
  subscribeToCrossTabSessionChanges,
  type AuthContext,
  type AuthSessionChange,
  type AuthUser,
} from "./authStorage";

const isCustomerProtectedPath = (pathname: string) =>
  [
    "/profile",
    "/orders",
    "/wishlist",
    "/messages",
    "/ai",
    "/addresses",
    "/settings",
    "/cart",
    "/checkout",
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));

const getReturnTo = (context: AuthContext, pathname: string, search: string, hash: string) =>
  context === "admin"
    ? safeAdminReturnTo(`${pathname}${search}${hash}`)
    : safeCustomerReturnTo(`${pathname}${search}${hash}`);

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const [initialSession] = useState(() => {
    migrateLegacySession();
    return {
      customerToken: getSessionToken("customer"),
      customerUser: getSessionUser("customer"),
      adminToken: getSessionToken("admin"),
      adminUser: getSessionUser("admin"),
    };
  });
  const [customerToken, setCustomerToken] = useState(initialSession.customerToken);
  const [customerUser, setCustomerUser] = useState(initialSession.customerUser);
  const [adminToken, setAdminToken] = useState(initialSession.adminToken);
  const [adminUser, setAdminUser] = useState(initialSession.adminUser);
  const [customerValidating, setCustomerValidating] = useState(Boolean(initialSession.customerToken));
  const [adminValidating, setAdminValidating] = useState(Boolean(initialSession.adminToken));
  const [sessionNotice, setSessionNotice] = useState<SessionNotice | null>(null);

  const locationRef = useRef(location);
  const sessionTokensRef = useRef<Record<AuthContext, string | null>>({
    customer: initialSession.customerToken,
    admin: initialSession.adminToken,
  });
  const inFlightRef = useRef(new Map<AuthContext, Promise<void>>());
  const lastCheckedRef = useRef(new Map<AuthContext, number>());
  const lastValidationNoticeRef = useRef(new Map<AuthContext, number>());

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  const dismissSessionNotice = useCallback(() => setSessionNotice(null), []);

  const updateContext = useCallback((context: AuthContext, user: AuthUser | null, token: string | null) => {
    sessionTokensRef.current[context] = token;
    if (context === "customer") {
      setCustomerToken(token);
      setCustomerUser(user);
      setCustomerValidating(false);
    } else {
      setAdminToken(token);
      setAdminUser(user);
      setAdminValidating(false);
    }
  }, []);

  const handleSessionChange = useCallback(
    (change: AuthSessionChange) => {
      const { context, reason } = change;
      const previousToken = sessionTokensRef.current[context];
      const currentToken = getSessionToken(context);

      if (reason === "login" || reason === "update") {
        if (
          reason === "login" &&
          previousToken &&
          currentToken &&
          previousToken !== currentToken
        ) {
          queryClient.clear();
        }
        updateContext(context, getSessionUser(context), currentToken);
        if (reason === "login") {
          lastCheckedRef.current.set(context, Date.now());
        }
        setSessionNotice((current) =>
          current?.context === context ? null : current
        );
        return;
      }

      if (currentToken && currentToken !== previousToken) {
        queryClient.clear();
        updateContext(context, getSessionUser(context), currentToken);
        return;
      }

      if (!previousToken && !currentToken) {
        if (reason === "logout") {
          setSessionNotice((current) =>
            current?.context === context ? null : current
          );
        }
        return;
      }

      const sessionUserKey = getSessionStorageKey(context).user;
      if (localStorage.getItem(sessionUserKey)) {
        localStorage.removeItem(sessionUserKey);
      }
      updateContext(context, null, null);
      lastCheckedRef.current.delete(context);
      queryClient.clear();

      const currentLocation = locationRef.current;
      const currentPath = currentLocation.pathname;
      const contextMatchesRoute =
        context === "admin"
          ? currentPath.startsWith("/admin")
          : !currentPath.startsWith("/admin");
      const isExpiration = reason === "expired" || reason === "external";
      const returnTo = getReturnTo(
        context,
        currentPath,
        currentLocation.search,
        currentLocation.hash
      );

      if (isExpiration && contextMatchesRoute) {
        setSessionNotice({ context, returnTo });
      } else {
        setSessionNotice((current) =>
          current?.context === context ? null : current
        );
      }

      if (
        context === "admin" &&
        (currentPath === "/admin" || currentPath.startsWith("/admin/")) &&
        currentPath !== "/admin/login"
      ) {
        navigate("/admin/login", {
          replace: true,
          state: returnTo ? { from: returnTo } : undefined,
        });
      } else if (
        context === "customer" &&
        isCustomerProtectedPath(currentPath)
      ) {
        navigate("/login", {
          replace: true,
          state: returnTo ? { from: returnTo } : undefined,
        });
      }
    },
    [navigate, queryClient, updateContext]
  );

  useEffect(() => {
    const validate = (context: AuthContext, force = false): Promise<void> => {
      const token = getSessionToken(context);
      if (!token) {
        updateContext(context, null, null);
        return Promise.resolve();
      }

      const existingRequest = inFlightRef.current.get(context);
      if (existingRequest) return existingRequest;

      const lastChecked = lastCheckedRef.current.get(context) ?? 0;
      const elapsed = Date.now() - lastChecked;
      if ((!force && elapsed < 60_000) || (force && elapsed < 10_000)) {
        return Promise.resolve();
      }

      if (!lastCheckedRef.current.has(context)) {
        if (context === "customer") {
          setCustomerValidating(true);
        } else {
          setAdminValidating(true);
        }
      }
      lastCheckedRef.current.set(context, Date.now());

      const client = context === "customer" ? customerApi : adminApi;
      const endpoint = context === "customer" ? "/users/me" : "/auth/admin/session";
      const request = client
        .get<{ data: AuthUser }>(endpoint)
        .then((response) => {
          if (getSessionToken(context) !== token) return;
          updateContext(context, response.data.data, token);
        })
        .catch((error: unknown) => {
          if (getSessionToken(context) !== token) return;
          if (context === "customer") {
            setCustomerValidating(false);
          } else {
            setAdminValidating(false);
          }

          const lastNotice = lastValidationNoticeRef.current.get(context) ?? 0;
          if (Date.now() - lastNotice < 30_000) return;

          const status = axios.isAxiosError(error)
            ? error.response?.status
            : undefined;
          const message =
            status === 403
              ? "You do not have permission to access this account."
              : status === 429
                ? "Session verification is temporarily rate-limited. Please try again shortly."
                : status && status >= 500
                  ? "The service is temporarily unavailable. Your session has not been signed out."
                  : "We could not verify your session. Check your connection and try again.";
          lastValidationNoticeRef.current.set(context, Date.now());
          toast.error(message, { id: `session-validation-${context}` });
        })
        .finally(() => {
          inFlightRef.current.delete(context);
        });

      inFlightRef.current.set(context, request);
      return request;
    };

    void validate("customer");
    void validate("admin");

    const onFocus = () => {
      void validate("customer");
      void validate("admin");
    };
    const onOnline = () => {
      void validate("customer", true);
      void validate("admin", true);
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, [updateContext]);

  useEffect(() => {
    const onSessionChange = (event: Event) => {
      const change = (event as CustomEvent<AuthSessionChange>).detail;
      if (change) handleSessionChange(change);
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key) return;

      for (const context of ["customer", "admin"] as const) {
        const keys = getSessionStorageKey(context);
        if (event.key === keys.token && event.newValue === null) {
          handleSessionChange({ context, reason: "external" });
          return;
        }
        if (event.key === keys.token || event.key === keys.user) {
          const nextToken = getSessionToken(context);
          const previousToken = sessionTokensRef.current[context];
          if (previousToken && nextToken && previousToken !== nextToken) {
            queryClient.clear();
          }
          updateContext(context, getSessionUser(context), nextToken);
          return;
        }
      }
    };

    const unsubscribeFromCrossTabChanges =
      subscribeToCrossTabSessionChanges(handleSessionChange);
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, onSessionChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, onSessionChange);
      window.removeEventListener("storage", onStorage);
      unsubscribeFromCrossTabChanges();
    };
  }, [handleSessionChange, queryClient, updateContext]);

  const contextValue = useMemo(
    () => ({
      customerUser,
      adminUser,
      customerToken,
      adminToken,
      customerValidating,
      adminValidating,
      sessionNotice,
      dismissSessionNotice,
    }),
    [
      customerUser,
      adminUser,
      customerToken,
      adminToken,
      customerValidating,
      adminValidating,
      sessionNotice,
      dismissSessionNotice,
    ]
  );

  return (
    <AuthSessionContext.Provider value={contextValue}>
      {children}
      {sessionNotice && (
        <SessionExpiredDialog
          context={sessionNotice.context}
          returnTo={sessionNotice.returnTo}
          onDismiss={dismissSessionNotice}
        />
      )}
    </AuthSessionContext.Provider>
  );
}

