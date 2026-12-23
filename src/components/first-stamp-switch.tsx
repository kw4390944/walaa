"use client";

import React, { useEffect, useState } from "react";
import { getShopInfo, setFirstStampGift } from "@/lib/api/shop";
import { useAppState } from "@/lib/design-context";

/** "First stamp is a gift": every new card starts with one stamp on it. */
export function FirstStampSwitch() {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    void getShopInfo().then((res) => {
      if (!gone && res.ok) setOn(res.data.firstStampGift === true);
    });
    return () => {
      gone = true;
    };
  }, []);

  // Not known yet, or no answer: a switch that may show the wrong side is worse than none
  if (on === null) return null;

  const toggle = async () => {
    if (busy) return;
    const next = !on;
    setBusy(true);
    setFailed(false);
    setOn(next);
    const res = await setFirstStampGift(next);
    if (!res.ok) {
      setOn(!next);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-bold text-[var(--ink)]">{ar ? "أول ختم هدية" : "First stamp is a gift"}</p>
          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{ar ? "كل كارت جديد يبدأ بختم" : "Every new card starts with one stamp"}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={ar ? "أول ختم هدية" : "First stamp is a gift"}
          data-testid="first-stamp-gift"
          disabled={busy}
          onClick={() => void toggle()}
          style={{ backgroundColor: on ? "var(--positive)" : "var(--border-strong)" }}
          className="relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition-colors"
        >
          <span
            className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
            style={{ insetInlineStart: on ? "calc(100% - 1.75rem)" : "0.25rem" }}
          />
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm font-bold text-[var(--danger)]">
          {ar ? "ماتحفظش. جرّب تاني." : "Not saved. Try again."}
        </p>
      )}
    </div>
  );
}
