import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthSession } from "../../../auth/authSessionContext";
import { safeCustomerReturnTo } from "../../../auth/authStorage";

function CustomerProtectedRoute() {
  const { customerToken, customerUser, customerValidating } = useAuthSession();
  const location = useLocation();

  if (customerToken && customerValidating) {
    return (
      <div
        aria-label="Checking your session"
        className="flex min-h-[50vh] items-center justify-center text-sm text-slate-400"
        role="status"
      >
        Checking your session...
      </div>
    );
  }

  if (!customerToken || !customerUser) {
    const from = safeCustomerReturnTo(
      `${location.pathname}${location.search}${location.hash}`
    );
    return (
      <Navigate
        replace
        state={from ? { from } : undefined}
        to="/login"
      />
    );
  }

  return <Outlet />;
}

export default CustomerProtectedRoute;
