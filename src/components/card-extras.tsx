"use client";

import React, { useEffect, useState } from "react";
import { getShopInfo, setFirstStampGift, setReferral } from "@/lib/api/shop";
import { useAppState } from "@/lib/design-context";

/** What a shop can add to its cards: a free first stamp, and a stamp for bringing a friend. */
export function CardExtras() {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [now, setNow] = useState<{ firstStamp: boolean; referral: boolean } | null>(null);

  useEffect(() => {
    let gone = false;
    void getShopInfo().then((res) => {
      if (!gone && res.ok) setNow({ firstStamp: res.data.firstStampGift === true, referral: res.data.referralEnabled === true });
    });
    return () => {
      gone = true;
    };
  }, []);

  // Not known yet, or no answer: a switch that may show the wrong side is worse than none
  if (!now) return null;

  return (
    <>
      <ExtraSwitch
        testId="first-stamp-gift"
        title={ar ? "أول ختم هدية" : "First stamp is a gift"}
        text={ar ? "كل كارت جديد يبدأ بختم" : "Every new card starts with one stamp"}
        initial={now.firstStamp}
        save={setFirstStampGift}
        ar={ar}
      />
      <ExtraSwitch
        testId="referral"
        title={ar ? "هات صاحبك" : "Bring a friend"}
        text={ar ? "الزبون ياخد ختم لما صاحبه ياخد أول ختم" : "A customer gets a stamp when their friend gets a first one"}
        initial={now.referral}
        save={setReferral}
        ar={ar}
      />
    </>
  );
}

function ExtraSwitch({
  testId,
  title,
  text,
  initial,
  save,
  ar,
}: {
  testId: string;
  title: string;
  text: string;
  initial: boolean;
  save: (on: boolean) => Promise<{ ok: boolean }>;
  ar: boolean;
}) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    if (busy) return;
    const next = !on;
    setBusy(true);
    setFailed(false);
    setOn(next);
    const res = await save(next);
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
          <p className="text-base font-bold text-[var(--ink)]">{title}</p>
          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{text}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={title}
          data-testid={testId}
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
