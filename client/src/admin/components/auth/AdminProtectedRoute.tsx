import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthSession } from "../../../auth/authSessionContext";
import { safeAdminReturnTo } from "../../../auth/authStorage";

function AdminProtectedRoute() {
  const { adminToken, adminUser, adminValidating } = useAuthSession();
  const location = useLocation();

  if (adminToken && adminValidating) {
    return (
      <div
        aria-label="Checking administrator session"
        className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300"
        role="status"
      >
        Checking administrator session...
      </div>
    );
  }

  if (!adminToken || !adminUser) {
    const from = safeAdminReturnTo(
      `${location.pathname}${location.search}${location.hash}`
    );
    return (
      <Navigate
        replace
        state={from ? { from } : undefined}
        to="/admin/login"
      />
    );
  }

  if (adminUser.role !== "admin" && adminUser.role !== "staff") {
    return <Navigate replace to="/" />;
  }

  return <Outlet />;
}

export default AdminProtectedRoute;
