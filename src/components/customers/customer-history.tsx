"use client";

import React, { useState } from "react";
import { Check, Gift, UserPlus } from "lucide-react";
import type { CustomerEvent } from "@/lib/api/customers";
import { cn } from "@/lib/cn";
import { stampWord } from "@/lib/counter-text";
import { formatDayTime } from "@/lib/time-format";
import type { Locale } from "@/lib/types";
import { UndoButton, useMayUndo } from "./undo-button";

const FIRST = 6;

function title(e: CustomerEvent, ar: boolean): string {
  if (e.kind === "redeem") {
    const gift = (ar ? e.giftTitleAr : e.giftTitle) || e.details?.gift?.title;
    return ar ? `خد ${gift || "هديته"}` : `Got ${gift || "their gift"}`;
  }
  if (e.source === "welcome") return ar ? "أول ختم هدية" : "Free first stamp";
  if (e.source === "referral") return ar ? "ختم عشان جاب صاحبه" : "Stamp for bringing a friend";
  return stampWord(e.delta, ar ? "ar" : "en");
}

/** Visits and gifts, newest first, each with who did it and a way back. */
export function CustomerHistory({ events, locale, onUndone }: { events: CustomerEvent[]; locale: Locale; onUndone: () => void }) {
  const ar = locale === "ar";
  const [all, setAll] = useState(false);
  const mayUndo = useMayUndo();
  const latest = events.find((e) => !e.reversedAt)?.id;

  return (
    <section data-testid="customer-history">
      <h2 className="text-xl font-bold text-[var(--ink)]">{ar ? "زياراته وهداياه" : "Visits and gifts"}</h2>
      {events.length === 0 && <p className="py-6 text-center text-[15px] font-semibold text-[var(--ink-muted)]">{ar ? "لسه مفيش" : "Nothing yet"}</p>}
      <ul className="mt-1 divide-y divide-[var(--border)]">
        {(all ? events : events.slice(0, FIRST)).map((e) => {
          const gift = e.kind === "redeem";
          const Icon = gift ? Gift : e.source === "referral" ? UserPlus : Check;
          const services = e.details?.services?.map((s) => (s.qty > 1 ? `${s.name} ×${s.qty}` : s.name)).join(ar ? "، " : ", ");
          return (
            <li key={e.id} data-testid="history-event" data-undone={Boolean(e.reversedAt)} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span
                style={gift ? { backgroundColor: "#ffc629", color: "#2a1140" } : { backgroundColor: "var(--bg-subtle)", color: "var(--ink)" }}
                className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", e.reversedAt && "opacity-50")}
              >
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-base font-bold text-[var(--ink)] [overflow-wrap:anywhere]", e.reversedAt && "text-[var(--ink-muted)] line-through")}>
                  {title(e, ar)}
                </span>
                {services && <span className="block text-sm font-semibold text-[var(--ink-secondary)]">{services}</span>}
                <span className="block text-sm font-medium text-[var(--ink-muted)]">
                  {formatDayTime(e.at, locale)}
                  {e.memberName && <> · <bdi>{e.memberName}</bdi></>}
                </span>
                {e.reversedAt && (
                  <span className="block text-sm font-bold text-[var(--danger)]">
                    {ar ? "رجع" : "Taken back"}
                    {e.reversedByName && <> · <bdi>{e.reversedByName}</bdi></>} · {formatDayTime(e.reversedAt, locale)}
                  </span>
                )}
              </span>
              {mayUndo(e) && <UndoButton id={e.id} kind={e.kind} small={e.id !== latest} onDone={onUndone} />}
            </li>
          );
        })}
      </ul>
      {!all && events.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} data-testid="history-more" className="btn-secondary mt-2 h-12 w-full text-base">
          {ar ? "شوف الباقي" : "Show the rest"}
        </button>
      )}
    </section>
  );
}
