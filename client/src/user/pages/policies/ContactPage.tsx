import {
  FiArrowUp,
  FiClock,
  FiMail,
  FiMapPin,
  FiMessageCircle,
  FiPhone,
} from "react-icons/fi";
import { Link } from "react-router-dom";

import { BUSINESS_INFO, supportEmailLink } from "../../config/businessInfo";
import CustomerPageMetadata from "./CustomerPageMetadata";
import { POLICY_LAST_UPDATED, relatedPolicyLinks } from "./policyContent";

const cardClass =
  "flex h-full flex-col rounded-2xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-5 sm:p-6";
const actionClass =
  "mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500";
const textLinkClass =
  "rounded text-violet-300 underline decoration-violet-300/40 underline-offset-4 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500";

const helpOptions = [
  { title: "Track my order", to: "/orders" },
  { title: "Order cancellation", href: supportEmailLink("Order cancellation request") },
  { title: "Shipping and delivery", to: "/shipping-policy" },
  { title: "Returns and replacements", to: "/return-policy" },
  { title: "Refund enquiries", to: "/refund-policy" },
  { title: "Bulk purchase enquiries", href: supportEmailLink("Bulk purchase enquiry") },
  { title: "GST invoice enquiries", href: supportEmailLink("GST invoice enquiry") },
  { title: "Privacy requests", to: "/privacy-policy#your-privacy-rights" },
  { title: "Grievance redressal", to: "/contact#grievance" },
];

const faqs = [
  {
    question: "How do I track my order?",
    answer: (
      <>
        Sign in and open <Link className={textLinkClass} to="/orders">My Orders</Link>.
        Open an order to view tracking information when it is available.
      </>
    ),
  },
  {
    question: "Is Cash on Delivery available?",
    answer: "No. Orders are prepaid through Razorpay using the options shown at checkout.",
  },
  {
    question: "How long does delivery take?",
    answer:
      "Orders are normally dispatched within 1-2 business days after payment confirmation. Courier transit is usually estimated at 2-7 business days after dispatch. These are estimates, not guaranteed dates.",
  },
  {
    question: "How do I cancel my order?",
    answer: (
      <>
        Contact us as soon as possible before dispatch using the{" "}
        <a className={textLinkClass} href={supportEmailLink("Order cancellation request")}>
          order cancellation email
        </a>
        . Include your order number. See the{" "}
        <Link className={textLinkClass} to="/refund-policy">
          Refund &amp; Cancellation Policy
        </Link>
        .
      </>
    ),
  },
  {
    question: "What if I receive a damaged product?",
    answer: (
      <>
        Contact support within 24 hours of delivery with your order number and
        available evidence. A continuous unboxing video is helpful, but
        reasonable alternative evidence will also be considered. Read the{" "}
        <Link className={textLinkClass} to="/return-policy">Return Policy</Link>.
      </>
    ),
  },
  {
    question: "When will I receive my refund?",
    answer:
      "After approval, refunds are normally initiated through the original payment method within 5-7 working days. Banks and payment providers may take additional time to credit the account.",
  },
  {
    question: "Can I place a bulk order?",
    answer: (
      <>
        Contact us by{" "}
        <a className={textLinkClass} href={supportEmailLink("Bulk purchase enquiry")}>
          email
        </a>{" "}
        with the products and quantities you are interested in. Our team will
        confirm availability and any applicable terms.
      </>
    ),
  },
  {
    question: "How do I request a GST invoice?",
    answer: (
      <>
        Contact us before placing your order with your business name and
        invoicing requirements. We will confirm the documentation available for
        your purchase. Do not send payment credentials or passwords.
      </>
    ),
  },
];

function ContactPage() {
  const canonicalUrl = `${BUSINESS_INFO.website}/contact`;

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 px-4 py-8 text-[var(--customer-text)] sm:px-6 sm:py-12 lg:px-8">
      <CustomerPageMetadata
        title="Contact Us"
        description="Get help with orders, products, delivery, returns, refunds, and business enquiries from The Digital Market support team."
        canonicalUrl={canonicalUrl}
      />

      <nav aria-label="Breadcrumb" className="mb-8 text-sm">
        <ol className="flex flex-wrap items-center gap-2 text-[var(--customer-text-muted)]">
          <li>
            <Link className="rounded hover:text-[var(--customer-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" to="/">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-[var(--customer-text-secondary)]">
            Contact Us
          </li>
        </ol>
      </nav>

      <header className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-violet-600">
          Customer support
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          How can we help you?
        </h1>
        <p className="mt-4 text-base leading-7 text-[var(--customer-text-secondary)]">
          Our team is here to help with your orders, products, delivery
          questions, and other enquiries.
        </p>
        <p className="mt-3 text-sm text-[var(--customer-text-muted)]">
          Last updated: {POLICY_LAST_UPDATED}
        </p>
        <p className="mt-3 text-sm leading-6 text-[var(--customer-text-secondary)]">
          For order-related enquiries, include your order number. Never send
          payment details, PINs, or passwords in a support message.
        </p>
      </header>

      <section aria-label="Contact methods" className="mt-9 grid gap-4 md:grid-cols-3">
        <article aria-labelledby="whatsapp-support-title" className={cardClass}>
          <FiMessageCircle aria-hidden="true" className="text-2xl text-violet-300" />
          <h2 id="whatsapp-support-title" className="mt-4 text-lg font-semibold">
            WhatsApp Support
          </h2>
          <p className="mt-2 text-sm text-[var(--customer-text-secondary)]">
            {BUSINESS_INFO.phone}
          </p>
          <a
            className={`${actionClass} mt-auto`}
            href={BUSINESS_INFO.whatsappUrl}
            target="_blank"
            rel="noreferrer"
          >
            Start Chat
          </a>
        </article>
        <article aria-labelledby="email-support-title" className={cardClass}>
          <FiMail aria-hidden="true" className="text-2xl text-violet-300" />
          <h2 id="email-support-title" className="mt-4 text-lg font-semibold">
            Email Support
          </h2>
          <p className="mt-2 break-all text-sm text-[var(--customer-text-secondary)]">
            {BUSINESS_INFO.email}
          </p>
          <a className={`${actionClass} mt-auto`} href={`mailto:${BUSINESS_INFO.email}`}>
            Send Email
          </a>
        </article>
        <article aria-labelledby="phone-support-title" className={cardClass}>
          <FiPhone aria-hidden="true" className="text-2xl text-violet-300" />
          <h2 id="phone-support-title" className="mt-4 text-lg font-semibold">
            Phone Support
          </h2>
          <p className="mt-2 text-sm text-[var(--customer-text-secondary)]">
            {BUSINESS_INFO.phone}
          </p>
          <a className={`${actionClass} mt-auto`} href={BUSINESS_INFO.phoneHref}>
            Call Now
          </a>
        </article>
      </section>

      <section aria-labelledby="help-options-title" className="mt-12">
        <h2 id="help-options-title" className="text-2xl font-semibold">
          How can we help?
        </h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {helpOptions.map((option) => (
            <li key={option.title}>
              {option.to ? (
                <Link
                  className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--customer-border)] bg-[var(--customer-surface)] px-4 py-3 text-sm font-medium hover:border-violet-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
                  to={option.to}
                >
                  {option.title}
                  <span aria-hidden="true">→</span>
                </Link>
              ) : (
                <a
                  className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--customer-border)] bg-[var(--customer-surface)] px-4 py-3 text-sm font-medium hover:border-violet-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
                  href={option.href}
                >
                  {option.title}
                  <span aria-hidden="true">→</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="contact-faq-title" className="mt-12">
        <h2 id="contact-faq-title" className="text-2xl font-semibold">
          Frequently asked questions
        </h2>
        <div className="mt-5 divide-y divide-[var(--customer-border)] border-y border-[var(--customer-border)]">
          {faqs.map((faq) => (
            <details key={faq.question} className="group py-4">
              <summary className="cursor-pointer rounded text-base font-medium marker:text-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500">
                {faq.question}
              </summary>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-[var(--customer-text-secondary)]">
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </section>

      <div className="mt-12 grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="business-information-title"
          className="rounded-2xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-5 sm:p-7"
        >
          <h2 id="business-information-title" className="text-xl font-semibold">
            Business information
          </h2>
          <p className="mt-4 font-medium">{BUSINESS_INFO.name}</p>
          <address className="mt-4 flex items-start gap-3 not-italic text-sm leading-6 text-[var(--customer-text-secondary)]">
            <FiMapPin aria-hidden="true" className="mt-1 shrink-0 text-violet-300" />
            <span>
              <span className="font-medium text-[var(--customer-text)]">
                Business contact address
              </span>
              <br />
              {BUSINESS_INFO.address}
            </span>
          </address>
          <p className="mt-4 flex items-start gap-3 text-sm text-[var(--customer-text-secondary)]">
            <FiClock aria-hidden="true" className="mt-0.5 shrink-0 text-violet-300" />
            <span>{BUSINESS_INFO.supportHours}</span>
          </p>
        </section>

        <section
          id="grievance"
          aria-labelledby="grievance-title"
          className="scroll-mt-24 rounded-2xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-5 sm:p-7"
        >
          <h2 id="grievance-title" className="text-xl font-semibold">
            Grievance redressal
          </h2>
          <p className="mt-4 text-sm leading-6 text-[var(--customer-text-secondary)]">
            Grievances are acknowledged within 48 hours and addressed within 30
            days, subject to applicable legal requirements.
          </p>
          <dl className="mt-5 space-y-3 text-sm">
            <div>
              <dt className="font-medium">Grievance Officer</dt>
              <dd className="mt-1 text-[var(--customer-text-secondary)]">
                {BUSINESS_INFO.grievanceOfficer}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Business contact address</dt>
              <dd className="mt-1 text-[var(--customer-text-secondary)]">
                {BUSINESS_INFO.address}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Email</dt>
              <dd className="mt-1">
                <a className={textLinkClass} href={`mailto:${BUSINESS_INFO.email}`}>
                  {BUSINESS_INFO.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-medium">Phone</dt>
              <dd className="mt-1">
                <a className={textLinkClass} href={BUSINESS_INFO.phoneHref}>
                  {BUSINESS_INFO.phone}
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-medium">Support hours</dt>
              <dd className="mt-1 text-[var(--customer-text-secondary)]">
                {BUSINESS_INFO.supportHours}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <nav aria-label="Related policies" className="mt-12 border-t border-[var(--customer-border)] pt-6">
        <h2 className="text-sm font-semibold">Related policies</h2>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-3">
          {relatedPolicyLinks
            .filter((link) => link.to !== "/contact")
            .map((link) => (
              <li key={link.to}>
                <Link className={textLinkClass} to={link.to}>
                  {link.label}
                </Link>
              </li>
            ))}
        </ul>
      </nav>

      <button
        type="button"
        aria-label="Back to top"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="fixed bottom-5 right-5 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--customer-border)] bg-[var(--customer-surface)] text-lg shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
      >
        <FiArrowUp aria-hidden="true" />
      </button>
    </div>
  );
}

export default ContactPage;
