import { Link } from "react-router-dom";
import {
  FiChevronDown,
  FiClock,
  FiMail,
  FiMapPin,
  FiMessageCircle,
  FiPhone,
} from "react-icons/fi";

import { BUSINESS_INFO } from "../../config/businessInfo";
import Logo from "./navbar/Logo";

const linkClass =
  "text-sm text-[var(--customer-text-muted)] transition hover:text-[var(--customer-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500";

function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[var(--customer-border)] bg-[var(--customer-page)] text-[var(--customer-text)]">
      <div className="mx-auto grid max-w-[1600px] gap-8 px-4 py-10 sm:px-6 lg:grid-cols-2 lg:px-8 xl:grid-cols-4">
        <section aria-labelledby="footer-brand" className="min-w-0">
          <div className="flex items-center gap-3">
            <Logo />
            <h2 id="footer-brand" className="text-sm font-semibold sm:hidden">
              {BUSINESS_INFO.name}
            </h2>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-6 text-[var(--customer-text-muted)]">
            {BUSINESS_INFO.description}
          </p>
          <address className="mt-4 flex max-w-sm items-start gap-2 text-sm leading-6 not-italic text-[var(--customer-text-muted)]">
            <FiMapPin aria-hidden="true" className="mt-1 shrink-0" />
            <span>{BUSINESS_INFO.address}</span>
          </address>
        </section>

        <section aria-labelledby="footer-quick-links" className="min-w-0">
          <details className="group" open>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500">
              <h2
                id="footer-quick-links"
                className="text-sm font-semibold tracking-wide"
              >
                Quick Links
              </h2>
              <FiChevronDown
                aria-hidden="true"
                className="text-[var(--customer-text-muted)] transition group-open:rotate-180"
              />
            </summary>
            <nav aria-label="Quick links">
              <ul className="mt-4 space-y-3">
                <li><Link className={linkClass} to="/">Home</Link></li>
                <li><Link className={linkClass} to="/products">Shop All Products</Link></li>
                <li><Link className={linkClass} to="/profile">My Account</Link></li>
                <li><Link className={linkClass} to="/orders">My Orders</Link></li>
                <li><Link className={linkClass} to="/orders">Track Order</Link></li>
              </ul>
            </nav>
          </details>
        </section>

        <section aria-labelledby="footer-support" className="min-w-0">
          <details className="group" open>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500">
              <h2 id="footer-support" className="text-sm font-semibold tracking-wide">
                Customer Support
              </h2>
              <FiChevronDown
                aria-hidden="true"
                className="text-[var(--customer-text-muted)] transition group-open:rotate-180"
              />
            </summary>
            <nav aria-label="Customer support links">
              <ul className="mt-4 space-y-3">
                <li><Link className={linkClass} to="/contact">Contact Us</Link></li>
                <li><Link className={linkClass} to="/shipping-policy">Shipping Policy</Link></li>
                <li><Link className={linkClass} to="/return-policy">Return Policy</Link></li>
                <li><Link className={linkClass} to="/refund-policy">Refund &amp; Cancellation Policy</Link></li>
              </ul>
            </nav>
            <address className="mt-5 space-y-3 not-italic">
              <a className={`${linkClass} flex min-w-0 items-start gap-2 break-all`} href={`mailto:${BUSINESS_INFO.email}`}>
                <FiMail aria-hidden="true" className="mt-0.5 shrink-0" />
                {BUSINESS_INFO.email}
              </a>
              <a className={`${linkClass} flex items-start gap-2`} href={BUSINESS_INFO.phoneHref}>
                <FiPhone aria-hidden="true" className="mt-0.5 shrink-0" />
                {BUSINESS_INFO.phone}
              </a>
              <a
                className={`${linkClass} flex items-start gap-2`}
                href={BUSINESS_INFO.whatsappUrl}
                target="_blank"
                rel="noreferrer"
              >
                <FiMessageCircle aria-hidden="true" className="mt-0.5 shrink-0" />
                WhatsApp support
              </a>
              <p className="flex items-start gap-2 text-sm text-[var(--customer-text-muted)]">
                <FiClock aria-hidden="true" className="mt-0.5 shrink-0" />
                {BUSINESS_INFO.supportHours}
              </p>
            </address>
          </details>
        </section>

        <section aria-labelledby="footer-legal" className="min-w-0">
          <details className="group" open>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500">
              <h2 id="footer-legal" className="text-sm font-semibold tracking-wide">
                Legal
              </h2>
              <FiChevronDown
                aria-hidden="true"
                className="text-[var(--customer-text-muted)] transition group-open:rotate-180"
              />
            </summary>
            <nav aria-label="Legal policies">
              <ul className="mt-4 space-y-3">
                <li><Link className={linkClass} to="/privacy-policy">Privacy Policy</Link></li>
                <li><Link className={linkClass} to="/terms">Terms &amp; Conditions</Link></li>
                <li><Link className={linkClass} to="/contact#grievance">Grievance Redressal</Link></li>
              </ul>
            </nav>
          </details>
        </section>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-4 px-4 py-5 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <p className="text-sm text-[var(--customer-text-muted)]">
            &copy; {year} {BUSINESS_INFO.name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="mr-1 text-sm font-medium text-[var(--customer-text-secondary)]">
              Secure payments powered by Razorpay
            </span>
            {BUSINESS_INFO.supportedPaymentMethods.map((method) => (
              <span
                key={method}
                className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[var(--customer-text-muted)]"
              >
                {method}
              </span>
            ))}
          </div>
          <p className="text-xs text-[var(--customer-text-subtle)] md:text-right">
            Payment options depend on availability at Razorpay checkout.
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
