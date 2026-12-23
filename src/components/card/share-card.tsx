"use client";

import React, { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { getShareCode } from "@/lib/api/card";
import type { Business, LoyaltyCardRecord, Locale } from "@/lib/types";

/** "Send to a friend": when the friend gets a first stamp, this customer gets one too. */
export function ShareCard({ business, card, locale }: { business: Business; card: LoyaltyCardRecord; locale: Locale }) {
  const ar = locale === "ar";
  const allowed = business.referralEnabled === true && !card.pending;
  const [code, setCode] = useState<string | null>(null);

  // Ready before the tap: phones open their share list only straight after one
  useEffect(() => {
    if (!allowed) return;
    let gone = false;
    void getShareCode(card.qrToken).then((res) => {
      if (!gone && res.ok) setCode(res.data.code);
    });
    return () => {
      gone = true;
    };
  }, [allowed, card.qrToken]);

  if (!allowed || !code) return null;

  const share = async () => {
    const url = `${window.location.origin}/join/${business.slug}?ref=${code}`;
    const text = ar ? `خد كارت ${business.nameAr} على موبايلك` : `Get your ${business.name} card on your phone`;
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
        return;
      } catch (err) {
        // Closed without choosing anyone
        if ((err as Error).name === "AbortError") return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, "_blank", "noopener");
  };

  return (
    <section
      data-testid="share-card"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5 text-center"
    >
      <p className="text-base font-bold leading-relaxed text-[var(--ink)] [text-wrap:balance]">
        {ar ? "صاحبك ياخد أول ختم، وإنت كمان تاخد ختم" : "Your friend gets a first stamp, and you get one too"}
      </p>
      <button type="button" data-testid="share-button" onClick={() => void share()} className="btn-secondary mt-3 h-13 w-full text-base">
        <Send className="h-5 w-5 rtl:-scale-x-100" />
        <span>{ar ? "ابعت لصاحبك" : "Send to a friend"}</span>
      </button>
    </section>
  );
}
