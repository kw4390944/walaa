"use client";

import React, { useEffect, useState } from "react";
import { BellRing, Check } from "lucide-react";
import type { Locale } from "@/lib/types";
import { alertsNote, type CardAlerts } from "./use-alerts";

/** After the first stamp, once: shall we tell you when the gift is ready? */
export function AlertsAsk({ alerts, locale }: { alerts: CardAlerts; locale: Locale }) {
  const ar = locale === "ar";
  /** They said yes here, so how it went shows here too */
  const [tried, setTried] = useState(false);
  const { result, stopAsking } = alerts;

  useEffect(() => {
    // A failed try may be repeated; any other answer is final
    if (tried && result && result !== "error") stopAsking();
  }, [tried, result, stopAsking]);

  if (!alerts.shouldAsk && !(tried && result)) return null;
  const note = tried ? alertsNote(result, ar) : null;
  const answered = tried && result !== null && result !== "error";

  return (
    <section
      data-testid="alerts-ask"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5 text-center"
    >
      {!answered && (
        <>
          <p className="text-lg font-extrabold leading-relaxed text-[var(--ink)]">
            {ar ? "تحب نقولك لما هديتك تجهز؟" : "Want to know when your gift is ready?"}
          </p>
          <button
            type="button"
            data-testid="alerts-yes"
            disabled={alerts.busy}
            onClick={() => {
              setTried(true);
              void alerts.turnOn();
            }}
            className="btn-primary mt-4 h-13 w-full text-base"
          >
            <BellRing className="h-5 w-5" />
            <span>{ar ? "آه، قولولي" : "Yes, tell me"}</span>
          </button>
          <button
            type="button"
            data-testid="alerts-no"
            disabled={alerts.busy}
            onClick={stopAsking}
            className="mt-1 h-11 w-full cursor-pointer text-base font-medium text-[var(--ink-muted)]"
          >
            {ar ? "لأ، شكرًا" : "No, thanks"}
          </button>
        </>
      )}
      {note && (
        <p role="status" className="flex items-start justify-center gap-2 text-base font-bold leading-relaxed text-[var(--ink)]">
          {result === "ok" && <Check className="mt-1 h-5 w-5 shrink-0 text-[var(--positive)]" />}
          <span>{note}</span>
        </p>
      )}
    </section>
  );
}
