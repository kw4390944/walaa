"use client";

import React, { useEffect, useState } from "react";
import { Star } from "lucide-react";
import type { Business, LoyaltyCardRecord, Locale } from "@/lib/types";

const KEY = (slug: string) => `walaa_reviewed_${slug}`;
const FRESH_MS = 60 * 60 * 1000;

/** After a gift is taken: a thank-you, and the shop's Google page for everyone alike. */
export function GiftThanks({ business, card, locale }: { business: Business; card: LoyaltyCardRecord; locale: Locale }) {
  const ar = locale === "ar";
  const [asked, setAsked] = useState(true);
  useEffect(() => {
    try {
      setAsked(window.localStorage.getItem(KEY(business.slug)) === "1");
    } catch {
      setAsked(false);
    }
  }, [business.slug]);

  const gift = card.lastGift;
  if (!gift) return null;
  const review = asked ? null : business.googleReviewUrl;
  if (!review && Date.now() - new Date(gift.at).getTime() > FRESH_MS) return null;
  const title = ar ? gift.titleAr : gift.title;

  return (
    <section
      data-testid="gift-thanks"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mb-4 p-5 text-center"
    >
      <p className="text-xl font-extrabold text-[var(--ink)]">{ar ? "بالهنا والشفا" : "Enjoy your gift"}</p>
      {title && <p className="mt-0.5 text-base font-medium text-[var(--ink-secondary)] [overflow-wrap:anywhere]">{title}</p>}
      {review && (
        <a
          href={review}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="google-review"
          onClick={() => {
            // Leave time for the link to open before the button goes
            window.setTimeout(() => setAsked(true), 800);
            try {
              window.localStorage.setItem(KEY(business.slug), "1");
            } catch {
              // Private mode: it may be offered again
            }
          }}
          className="btn-primary mt-4 h-12 w-full text-base"
        >
          <Star className="h-5 w-5" />
          <span>{ar ? "قيّمنا على جوجل" : "Rate us on Google"}</span>
        </a>
      )}
    </section>
  );
}
