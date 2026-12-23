"use client";

import React, { useState } from "react";
import { Bars } from "@/components/reports/bars";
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

  return (
    <div data-testid="hours-chart">
      <p aria-live="polite" data-testid="hours-line" className="text-lg font-bold text-[var(--ink)]">
        {shown === top && (ar ? "أكتر وقت زحمة: " : "Busiest: ")}
        {formatHour(shown.hour, locale)}
        <span className="tnum ms-2 text-base font-semibold text-[var(--ink-muted)]">{visitWord(shown.visits, locale)}</span>
      </p>
      <Bars
        bars={bars.map((b) => ({ key: String(b.hour), value: b.visits, name: formatHour(b.hour, locale), say: visitWord(b.visits, locale) }))}
        shown={String(shown.hour)}
        onPick={(key) => setPicked(key === null ? null : Number(key))}
      />
    </div>
  );
}
