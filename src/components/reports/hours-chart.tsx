"use client";

import React, { useState } from "react";
import { busiestHour, hourBars } from "@/lib/report-hours";
import { formatHour, visitWord } from "@/lib/time-format";
import type { Locale } from "@/lib/types";

/** Visits by hour. The line above says the busiest hour, or the one being touched. */
export function HoursChart({ hours, locale }: { hours: Record<string, number>; locale: Locale }) {
  const ar = locale === "ar";
  const [picked, setPicked] = useState<number | null>(null);
  const bars = hourBars(hours);
  const top = busiestHour(bars);
  if (!top) return null;
  const shown = bars.find((b) => b.hour === picked) ?? top;
  // At most five names under the bars
  const every = Math.ceil(bars.length / 5);

  return (
    <div data-testid="hours-chart">
      <p aria-live="polite" data-testid="hours-line" className="text-lg font-bold text-[var(--ink)]">
        {shown === top && (ar ? "أكتر وقت زحمة: " : "Busiest: ")}
        {formatHour(shown.hour, locale)}
        <span className="tnum ms-2 text-base font-semibold text-[var(--ink-muted)]">{visitWord(shown.visits, locale)}</span>
      </p>
      <div className="mt-4 flex h-40 items-stretch gap-0.5 border-b border-[var(--border-strong)]" onPointerLeave={() => setPicked(null)}>
        {bars.map((b) => (
          <button
            key={b.hour}
            type="button"
            aria-label={`${formatHour(b.hour, locale)}: ${visitWord(b.visits, locale)}`}
            aria-pressed={shown.hour === b.hour}
            onPointerEnter={() => setPicked(b.hour)}
            onFocus={() => setPicked(b.hour)}
            onBlur={() => setPicked(null)}
            onClick={() => setPicked(b.hour)}
            className="flex min-w-0 flex-1 cursor-pointer items-end justify-center"
          >
            <span
              style={{
                height: b.visits ? `max(4px, ${(b.visits / top.visits) * 100}%)` : 0,
                backgroundColor: "var(--tile-lavender-ink)",
                opacity: b.hour === shown.hour ? 1 : 0.4,
              }}
              className="w-full max-w-6 rounded-t-[4px] transition-opacity"
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-0.5">
        {bars.map((b, i) => (
          <span key={b.hour} className="relative h-5 min-w-0 flex-1">
            {i % every === 0 && (
              <span className="tnum absolute start-1/2 top-0 whitespace-nowrap text-xs font-semibold text-[var(--ink-muted)] ltr:-translate-x-1/2 rtl:translate-x-1/2">
                {formatHour(b.hour, locale)}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
