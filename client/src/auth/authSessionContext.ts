import { createContext, useContext } from "react";
import type { AuthContext, AuthUser } from "./authStorage";

export interface SessionNotice {
  context: AuthContext;
  returnTo: string | null;
}

export interface AuthSessionContextValue {
  customerUser: AuthUser | null;
  adminUser: AuthUser | null;
  customerToken: string | null;
  adminToken: string | null;
  customerValidating: boolean;
  adminValidating: boolean;
  sessionNotice: SessionNotice | null;
  dismissSessionNotice: () => void;
}

export const AuthSessionContext =
  createContext<AuthSessionContextValue | null>(null);

export const useAuthSession = () => {
  const value = useContext(AuthSessionContext);
  if (!value) {
    throw new Error("useAuthSession must be used within AuthSessionProvider");
  }
  return value;
};
