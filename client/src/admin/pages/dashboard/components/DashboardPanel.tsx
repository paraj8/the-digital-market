import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { FiArrowUpRight } from "react-icons/fi";

interface DashboardPanelProps {
  title: string;
  description?: string;
  href?: string;
  actionLabel?: string;
  children: ReactNode;
  className?: string;
}

function DashboardPanel({
  title,
  description,
  href,
  actionLabel,
  children,
  className = "",
}: DashboardPanelProps) {
  return (
    <section
      className={`rounded-2xl border border-white/10 bg-slate-900/70 p-5 sm:p-6 ${className}`}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          {description && (
            <p className="mt-1 text-sm text-gray-400">{description}</p>
          )}
        </div>
        {href && actionLabel && (
          <Link
            to={href}
            className="inline-flex items-center gap-1 text-sm font-medium text-violet-300 hover:text-violet-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            {actionLabel}
            <FiArrowUpRight aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export default DashboardPanel;
