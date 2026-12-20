import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { AuthContext } from "./authStorage";

interface Props {
  context: AuthContext;
  returnTo: string | null;
  onDismiss: () => void;
}

function SessionExpiredDialog({ context, returnTo, onDismiss }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const dialog = useRef<HTMLElement>(null);
  const signInButton = useRef<HTMLButtonElement>(null);
  const customerTheme =
    context === "customer"
      ? document
          .querySelector<HTMLElement>(".customer-theme-root[data-customer-theme]")
          ?.dataset.customerTheme ?? "dark"
      : "dark";

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    signInButton.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && context === "customer") {
        onDismiss();
        return;
      }

      if (event.key !== "Tab") return;
      const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>(
        "button:not([disabled])"
      );
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [context, onDismiss]);

  const signInPath = context === "admin" ? "/admin/login" : "/login";
  const title = context === "admin" ? "Admin session expired" : "Your session has expired";
  const description =
    context === "admin"
      ? "Your administrative session is no longer valid. Please sign in again to continue securely."
      : "For your security, please sign in again to continue using your account.";

  const handleSignIn = () => {
    onDismiss();
    navigate(signInPath, {
      replace: location.pathname === signInPath,
      state: returnTo ? { from: returnTo } : undefined,
    });
  };

  return (
    <div
      className="customer-theme-root customer-theme-portal fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 px-4 py-6 backdrop-blur-sm"
      data-customer-theme={customerTheme}
      role="presentation"
    >
      <section
        aria-labelledby="session-expired-title"
        aria-describedby="session-expired-description"
        aria-modal="true"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121826] p-6 text-white shadow-2xl"
        ref={dialog}
        role="alertdialog"
      >
        <h2 id="session-expired-title" className="text-xl font-semibold">
          {title}
        </h2>
        <p id="session-expired-description" className="mt-3 text-sm leading-6 text-slate-300">
          {description}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          {context === "customer" && (
            <button
              className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/5 focus:outline-none focus:ring-2 focus:ring-violet-400"
              onClick={onDismiss}
              type="button"
            >
              Continue browsing
            </button>
          )}
          <button
            className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-300"
            onClick={handleSignIn}
            ref={signInButton}
            type="button"
          >
            Sign in again
          </button>
        </div>
      </section>
    </div>
  );
}

export default SessionExpiredDialog;
