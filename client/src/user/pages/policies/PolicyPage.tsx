import { FiArrowUp, FiClock, FiMail, FiMapPin, FiMessageCircle, FiPhone } from "react-icons/fi";
import { Link } from "react-router-dom";

import { BUSINESS_INFO } from "../../config/businessInfo";
import CustomerPageMetadata from "./CustomerPageMetadata";
import {
  policyPages,
  relatedPolicyLinks,
  type PolicySlug,
} from "./policyContent";

interface PolicyPageProps {
  slug: PolicySlug;
}

const linkClass =
  "rounded text-violet-300 underline decoration-violet-300/40 underline-offset-4 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500";

function PolicyPage({ slug }: PolicyPageProps) {
  const page = policyPages[slug];
  const canonicalUrl = `${BUSINESS_INFO.website}/${slug}`;

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 px-4 py-8 text-[var(--customer-text)] sm:px-6 sm:py-12 lg:px-8">
      <CustomerPageMetadata
        title={page.title}
        description={page.description}
        canonicalUrl={canonicalUrl}
      />

      <nav aria-label="Breadcrumb" className="mb-6 text-sm">
        <ol className="flex flex-wrap items-center gap-2 text-[var(--customer-text-muted)]">
          <li>
            <Link
              className="rounded hover:text-[var(--customer-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500"
              to="/"
            >
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>Customer information</li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-[var(--customer-text-secondary)]">
            {page.title}
          </li>
        </ol>
      </nav>

      <header className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-violet-300">
          {BUSINESS_INFO.name}
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          {page.title}
        </h1>
        <p className="mt-3 text-sm text-[var(--customer-text-muted)]">
          Last updated: {BUSINESS_INFO.policyLastUpdated}
        </p>
        <p className="mt-5 text-base leading-7 text-[var(--customer-text-secondary)]">
          {page.intro}
        </p>
      </header>

      <div className="mt-8 grid min-w-0 gap-6 lg:grid-cols-[13rem_minmax(0,1fr)_17rem]">
        <aside className="min-w-0">
          <nav
            aria-label="On this page"
            className="sticky top-24 hidden max-h-[calc(100vh-7rem)] overflow-y-auto rounded-xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-4 lg:block"
          >
            <h2 className="text-sm font-semibold">On this page</h2>
            <ul className="mt-3 space-y-2">
              {page.sections.map((section, index) => (
                <li key={section.id}>
                  <a className="block rounded px-2 py-1.5 text-sm leading-5 text-[var(--customer-text-secondary)] hover:bg-[var(--customer-hover)] hover:text-[var(--customer-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href={`#${section.id}`}>
                    {page.numberSections ? `${index + 1}. ` : ""}
                    {section.title}
                  </a>
                </li>
              ))}
              <li>
                <a className="block rounded px-2 py-1.5 text-sm leading-5 text-[var(--customer-text-secondary)] hover:bg-[var(--customer-hover)] hover:text-[var(--customer-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href="#related-policies">
                  Related policies
                </a>
              </li>
            </ul>
          </nav>

          <details className="rounded-xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-4 lg:hidden">
            <summary className="cursor-pointer rounded text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500">
              On this page
            </summary>
            <nav aria-label="On this page">
              <ul className="mt-3 space-y-2">
                {page.sections.map((section, index) => (
                  <li key={section.id}>
                    <a className="block rounded py-1.5 text-sm text-violet-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href={`#${section.id}`}>
                      {page.numberSections ? `${index + 1}. ` : ""}
                      {section.title}
                    </a>
                  </li>
                ))}
                <li>
                  <a className="block rounded py-1.5 text-sm text-violet-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href="#related-policies">
                    Related policies
                  </a>
                </li>
              </ul>
            </nav>
          </details>
        </aside>

        <article className="min-w-0">
          <div className="space-y-8">
            {page.sections.map((section, index) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-24 border-b border-[var(--customer-border)] pb-7"
              >
                <h2 className="text-xl font-semibold leading-7 sm:text-2xl">
                  {page.numberSections && (
                    <span className="mr-2 text-violet-300">{index + 1}.</span>
                  )}
                  {section.title}
                </h2>
                {section.paragraphs?.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="mt-4 break-words text-sm leading-7 text-[var(--customer-text-secondary)] sm:text-base"
                  >
                    {paragraph}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-7 text-[var(--customer-text-secondary)] sm:text-base">
                    {section.bullets.map((bullet) => (
                      <li key={bullet} className="break-words">{bullet}</li>
                    ))}
                  </ul>
                )}
                {section.links?.map((item) => (
                  <p key={item.href} className="mt-4 text-sm sm:text-base">
                    <a className={linkClass} href={item.href} target="_blank" rel="noreferrer">
                      {item.label}
                    </a>
                  </p>
                ))}
              </section>
            ))}

            <section id="related-policies" className="scroll-mt-24 pt-1">
              <h2 className="text-xl font-semibold sm:text-2xl">Related policies and support</h2>
              <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-3">
                {relatedPolicyLinks.map((item) => (
                  <li key={item.to}>
                    <Link className={linkClass} to={item.to}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>

            <div className="flex justify-end">
              <button
                type="button"
                aria-label="Back to top"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--customer-border)] px-3 text-sm font-medium hover:bg-[var(--customer-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
              >
                <FiArrowUp aria-hidden="true" />
                Back to top
              </button>
            </div>
          </div>
        </article>

        <aside className="h-fit min-w-0 rounded-xl border border-[var(--customer-border)] bg-[var(--customer-surface)] p-5 lg:sticky lg:top-24">
          <h2 className="text-base font-semibold">Need help?</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--customer-text-muted)]">
            Include your order number for order-related enquiries. Never send
            payment PINs or passwords.
          </p>
          <address className="mt-5 space-y-4 not-italic">
            <a className="flex min-w-0 items-start gap-2 break-all text-sm text-violet-300 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href={`mailto:${BUSINESS_INFO.email}`}>
              <FiMail aria-hidden="true" className="mt-0.5 shrink-0" />
              {BUSINESS_INFO.email}
            </a>
            <a className="flex items-start gap-2 text-sm text-violet-300 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href={BUSINESS_INFO.phoneHref}>
              <FiPhone aria-hidden="true" className="mt-0.5 shrink-0" />
              {BUSINESS_INFO.phone}
            </a>
            <a className="flex items-start gap-2 text-sm text-violet-300 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500" href={BUSINESS_INFO.whatsappUrl} target="_blank" rel="noreferrer">
              <FiMessageCircle aria-hidden="true" className="mt-0.5 shrink-0" />
              WhatsApp support
            </a>
            <p className="flex items-start gap-2 text-sm leading-6 text-[var(--customer-text-muted)]">
              <FiMapPin aria-hidden="true" className="mt-0.5 shrink-0" />
              {BUSINESS_INFO.address}
            </p>
            <p className="flex items-start gap-2 text-sm text-[var(--customer-text-muted)]">
              <FiClock aria-hidden="true" className="mt-0.5 shrink-0" />
              {BUSINESS_INFO.supportHours}
            </p>
          </address>
          <Link className={`${linkClass} mt-5 inline-block text-sm`} to="/contact#grievance">
            Grievance redressal
          </Link>
        </aside>
      </div>
    </div>
  );
}

export default PolicyPage;
