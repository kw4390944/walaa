"use client";

import React, { useEffect, useState } from "react";
import { Check, Gift, UserPlus } from "lucide-react";
import { getCardHistory, type CardEvent } from "@/lib/api/card";
import { stampWord } from "@/lib/counter-text";
import { formatDayLabel } from "@/lib/time-format";
import type { LoyaltyCardRecord, Locale } from "@/lib/types";

const FIRST = 4;

function eventText(e: CardEvent, ar: boolean): string {
  if (e.kind === "gift") return (ar ? e.titleAr : e.title) || (ar ? "هدية" : "Gift");
  if (e.kind === "friend") return ar ? "ختم عشان صاحبك جه" : "A stamp for bringing a friend";
  if (e.kind === "welcome") return ar ? "أول ختم هدية" : "Free first stamp";
  return ar ? "زيارة" : "Visit";
}

/** When they came and what they took. */
export function CardHistory({ card, locale }: { card: LoyaltyCardRecord; locale: Locale }) {
  const ar = locale === "ar";
  const [events, setEvents] = useState<CardEvent[] | null>(null);
  const [all, setAll] = useState(false);

  // A new stamp, a gift taken, or either of them undone
  const state = `${card.qrToken}|${card.currentStamps}|${card.totalRewardsRedeemed}|${card.totalVisits}`;
  useEffect(() => {
    let gone = false;
    void getCardHistory(card.qrToken).then((res) => {
      if (!gone && res.ok && Array.isArray(res.data)) setEvents(res.data);
    });
    return () => {
      gone = true;
    };
  }, [card.qrToken, state]);

  // Nothing yet, or no connection: the card above says enough
  if (!events?.length) return null;
  const shown = all ? events : events.slice(0, FIRST);

  return (
    <section
      data-testid="card-history"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "زياراتي وهداياي" : "My visits and gifts"}</h2>
      <ul className="mt-2 divide-y divide-[var(--border)]">
        {shown.map((e) => {
          const gift = e.kind === "gift";
          const Icon = gift ? Gift : e.kind === "friend" ? UserPlus : Check;
          return (
            <li key={e.id} data-kind={e.kind} className="flex min-h-13 items-center gap-3 py-2">
              <span
                style={gift ? { backgroundColor: "#ffc629", color: "#2a1140" } : { backgroundColor: "var(--bg-subtle)", color: "var(--ink)" }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              >
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0 flex-1 text-base font-bold text-[var(--ink)] [overflow-wrap:anywhere]">
                {eventText(e, ar)}
                {e.kind === "visit" && e.stamps > 1 && (
                  <span className="ms-2 text-sm font-medium text-[var(--ink-muted)]">{stampWord(e.stamps, locale)}</span>
                )}
              </span>
              <time dateTime={e.at} className="shrink-0 text-sm font-medium text-[var(--ink-muted)]">
                {formatDayLabel(e.at, locale)}
              </time>
            </li>
          );
        })}
      </ul>
      {!all && events.length > FIRST && (
        <button type="button" data-testid="history-all" onClick={() => setAll(true)} className="btn-secondary mt-2 h-12 w-full text-base">
          {ar ? "شوف الباقي" : "Show the rest"}
        </button>
      )}
    </section>
  );
}
