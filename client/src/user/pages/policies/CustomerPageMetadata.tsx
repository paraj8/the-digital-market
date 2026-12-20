import { useEffect } from "react";

import { BUSINESS_INFO } from "../../config/businessInfo";

interface CustomerPageMetadataProps {
  title: string;
  description: string;
  canonicalUrl: string;
}

function CustomerPageMetadata({
  title,
  description,
  canonicalUrl,
}: CustomerPageMetadataProps) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} | ${BUSINESS_INFO.name}`;

    const restoreMeta: Array<() => void> = [];
    const metaValues = [
      { attribute: "name", key: "description", content: description },
      { attribute: "property", key: "og:title", content: `${title} | ${BUSINESS_INFO.name}` },
      { attribute: "property", key: "og:description", content: description },
      { attribute: "property", key: "og:url", content: canonicalUrl },
      { attribute: "property", key: "og:type", content: "website" },
      { attribute: "property", key: "og:site_name", content: BUSINESS_INFO.name },
    ] as const;

    for (const meta of metaValues) {
      const selector = `meta[${meta.attribute}="${meta.key}"]`;
      let element = document.head.querySelector<HTMLMetaElement>(selector);
      const created = !element;

      if (!element) {
        element = document.createElement("meta");
        element.setAttribute(meta.attribute, meta.key);
        document.head.append(element);
      }

      const previousContent = element.getAttribute("content");
      element.setAttribute("content", meta.content);
      restoreMeta.push(() => {
        if (created) {
          element?.remove();
        } else if (previousContent === null) {
          element?.removeAttribute("content");
        } else {
          element?.setAttribute("content", previousContent);
        }
      });
    }

    const canonicalSelector = 'link[rel="canonical"]';
    let canonical = document.head.querySelector<HTMLLinkElement>(canonicalSelector);
    const createdCanonical = !canonical;

    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.append(canonical);
    }

    const previousCanonical = canonical.getAttribute("href");
    canonical.href = canonicalUrl;

    return () => {
      document.title = previousTitle;
      for (const restore of restoreMeta) restore();
      if (createdCanonical) {
        canonical?.remove();
      } else if (previousCanonical === null) {
        canonical?.removeAttribute("href");
      } else {
        canonical?.setAttribute("href", previousCanonical);
      }
    };
  }, [canonicalUrl, description, title]);

  return null;
}

export default CustomerPageMetadata;
