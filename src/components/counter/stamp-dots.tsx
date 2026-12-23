import React from "react";
import { Check, Gift } from "lucide-react";

/** The card at a glance: filled and empty places, the last one is the gift. */
export function StampDots({ filled, total, tone }: { filled: number; total: number; tone: "light" | "ink" }) {
  if (total < 1 || total > 15) return null;
  const on = tone === "light" ? { backgroundColor: "#fff", color: "#14723c" } : { backgroundColor: "var(--brand-yellow)", color: "#2a1140" };
  const off =
    tone === "light"
      ? { boxShadow: "inset 0 0 0 2px rgba(255,255,255,.55)", color: "rgba(255,255,255,.85)" }
      : { boxShadow: "inset 0 0 0 2px var(--border-strong)", color: "var(--ink-muted)" };
  return (
    <div aria-hidden className="flex flex-wrap justify-center gap-2">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={i < filled ? on : off} className="flex h-9 w-9 items-center justify-center rounded-full">
          {i === total - 1 ? <Gift className="h-4 w-4" /> : i < filled ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
        </span>
      ))}
    </div>
  );
}
