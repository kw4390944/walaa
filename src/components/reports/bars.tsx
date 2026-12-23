"use client";

import React from "react";

export interface Bar {
  key: string;
  value: number;
  /** Under the bar */
  name: string;
  /** The value in words */
  say: string;
}

/** Bars side by side. Touching one tells the parent, which says its value above the chart. */
export function Bars({ bars, shown, onPick }: { bars: Bar[]; shown: string; onPick: (key: string | null) => void }) {
  const top = Math.max(1, ...bars.map((b) => b.value));
  // At most five names under the bars
  const every = Math.ceil(bars.length / 5);

  return (
    <>
      <div className="mt-4 flex h-40 items-stretch gap-0.5 border-b border-[var(--border-strong)]" onPointerLeave={() => onPick(null)}>
        {bars.map((b) => (
          <button
            key={b.key}
            type="button"
            aria-label={`${b.name}: ${b.say}`}
            aria-pressed={shown === b.key}
            onPointerEnter={() => onPick(b.key)}
            onFocus={() => onPick(b.key)}
            onBlur={() => onPick(null)}
            onClick={() => onPick(b.key)}
            className="flex min-w-0 flex-1 cursor-pointer items-end justify-center"
          >
            <span
              style={{
                height: b.value ? `max(4px, ${(b.value / top) * 100}%)` : 0,
                backgroundColor: "var(--tile-lavender-ink)",
                opacity: b.key === shown ? 1 : 0.4,
              }}
              className="w-full max-w-6 rounded-t-[4px] transition-opacity"
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-0.5">
        {bars.map((b, i) => (
          <span key={b.key} className="relative h-5 min-w-0 flex-1">
            {i % every === 0 && (
              <span className="tnum absolute start-1/2 top-0 whitespace-nowrap text-xs font-semibold text-[var(--ink-muted)] ltr:-translate-x-1/2 rtl:translate-x-1/2">
                {b.name}
              </span>
            )}
          </span>
        ))}
      </div>
    </>
  );
}
