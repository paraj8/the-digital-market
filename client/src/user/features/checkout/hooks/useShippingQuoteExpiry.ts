import { useEffect, useState } from "react";

export function useShippingQuoteExpiry(
  quoteId?: string | null,
  expiresAt?: string | null
) {
  const [expiredQuoteId, setExpiredQuoteId] =
    useState<string | null>(null);

  useEffect(() => {
    if (!quoteId || !expiresAt) {
      return;
    }
    const expiresInMs =
      new Date(expiresAt).getTime() - Date.now();
    const timer = window.setTimeout(
      () => setExpiredQuoteId(quoteId),
      Math.max(0, expiresInMs)
    );
    return () => window.clearTimeout(timer);
  }, [quoteId, expiresAt]);

  return Boolean(quoteId && expiredQuoteId === quoteId);
}
