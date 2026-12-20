import axios, {
  type AxiosError,
  type InternalAxiosRequestConfig,
} from "axios";
import {
  clearSession,
  getSessionToken,
  type AuthContext,
} from "../auth/authStorage";

type SessionAwareRequestConfig = InternalAxiosRequestConfig & {
  sessionToken?: string | null;
};

const invalidSessionCodes = new Set([
  "AUTH_REQUIRED",
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
  "SESSION_REVOKED",
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_DELETED",
  "ACCOUNT_BLOCKED",
  "ACCOUNT_UNVERIFIED",
  "AUTH_CONTEXT_MISMATCH",
  "ADMIN_ACCESS_REVOKED",
]);

const createApiClient = (context: AuthContext) => {
  const client = axios.create({
    baseURL:
      import.meta.env.VITE_API_URL ||
      "http://localhost:5000/api/v1",
  });
  const contextInvalidCodes = new Set(
    context === "admin"
      ? [...invalidSessionCodes, "ADMIN_ACCESS_REVOKED"]
      : [...invalidSessionCodes].filter((code) => code !== "ADMIN_ACCESS_REVOKED")
  );

  client.interceptors.request.use(
    (config) => {
      const sessionToken = getSessionToken(context);
      const requestConfig = config as SessionAwareRequestConfig;
      requestConfig.sessionToken = sessionToken;

      if (sessionToken) {
        config.headers.Authorization = `Bearer ${sessionToken}`;
      } else {
        delete config.headers.Authorization;
      }

      if (typeof FormData !== "undefined" && config.data instanceof FormData) {
        delete config.headers["Content-Type"];
      } else {
        config.headers["Content-Type"] = "application/json";
      }

      return config;
    },
    (error) => Promise.reject(error)
  );

  client.interceptors.response.use(
    (response) => response,
    (error: AxiosError<{ code?: string }>) => {
      const requestConfig = error.config as SessionAwareRequestConfig | undefined;
      const status = error.response?.status;
      const code = error.response?.data?.code;
      const invalidAuthentication =
        (status === 401 || status === 403) &&
        typeof code === "string" &&
        contextInvalidCodes.has(code);
      const originalToken = requestConfig?.sessionToken;

      if (
        invalidAuthentication &&
        originalToken &&
        getSessionToken(context) === originalToken
      ) {
        clearSession(context, "expired", originalToken);
      }

      return Promise.reject(error);
    }
  );

  return client;
};

export const customerApi = createApiClient("customer");
export const adminApi = createApiClient("admin");

export default customerApi;
