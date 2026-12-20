import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import axios from "axios";

import { adminLogin } from "../api/adminAuthApi";
import { safeAdminReturnTo, saveSession } from "../../auth/authStorage";

export function useAdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const login = async (
    email: string,
    password: string
  ) => {
    try {
      setLoading(true);
      setError("");

      const response =
        await adminLogin({
          email,
          password,
        });

      const { token, user } =
        response.data;

      saveSession("admin", token, user);
      const returnTo =
        user.role === "admin"
          ? safeAdminReturnTo(
              (location.state as { from?: unknown } | null)?.from
            )
          : null;
      navigate(returnTo ?? "/admin");
    } catch (err) {
      if (axios.isAxiosError(err)) {
        setError(
          err.response?.data?.message ??
            "Login failed"
        );
      } else {
        setError("Something went wrong");
      }
    } finally {
      setLoading(false);
    }
  };

  return {
    login,

    loading,

    error,
  };
}