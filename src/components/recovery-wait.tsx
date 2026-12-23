"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, UserCheck } from "lucide-react";
import { checkAsk } from "@/lib/api/join";
import type { Locale } from "@/lib/types";

const ASK_EVERY_MS = 2500;
/** Long enough to read "your card is back" before the card opens */
const SHOW_DONE_MS = 1400;

/** The customer's side of getting an old card on a new phone: waits for the cashier's yes. */
export function RecoveryWait({
  request,
  locale,
  onCard,
  onEnd,
}: {
  request: string;
  locale: Locale;
  onCard: (qrToken: string) => void;
  onEnd: (why: "denied" | "expired" | "cancelled") => void;
}) {
  const ar = locale === "ar";
  const [done, setDone] = useState(false);
  const callbacks = useRef({ onCard, onEnd });
  callbacks.current = { onCard, onEnd };

  useEffect(() => {
    let stopped = false;
    let busy = false;
    let leave = 0;
    const check = async () => {
      if (busy || stopped || document.visibilityState !== "visible") return;
      busy = true;
      const res = await checkAsk(request);
      busy = false;
      if (stopped) return;
      if (!res.ok) {
        // No connection: keep waiting, the next check may get through
        if (res.code !== "NETWORK") finish(() => callbacks.current.onEnd("expired"));
        return;
      }
      const { status, qrToken } = res.data;
      if (status === "approved" && qrToken) {
        setDone(true);
        finish(() => {
          leave = window.setTimeout(() => callbacks.current.onCard(qrToken), SHOW_DONE_MS);
        });
      } else if (status === "denied" || status === "expired") {
        finish(() => callbacks.current.onEnd(status));
      }
    };
    const finish = (then: () => void) => {
      stopped = true;
      window.clearInterval(timer);
      then();
    };
    const timer = window.setInterval(() => void check(), ASK_EVERY_MS);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    void check();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(leave);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [request]);

  return (
    <div role="status" data-testid={done ? "recovery-done" : "recovery-wait"} className="mt-8 flex flex-col items-center text-center">
      <span className="relative flex h-24 w-24 items-center justify-center">
        {!done && (
          <span
            aria-hidden
            style={{ borderColor: "var(--border-strong)", borderTopColor: "var(--brand-yellow)" }}
            className="absolute inset-0 animate-spin rounded-full border-4"
          />
        )}
        <span
          style={{
            backgroundColor: done ? "var(--positive)" : "var(--bg-subtle)",
            color: done ? "#fff" : "var(--ink)",
          }}
          className="flex h-[76px] w-[76px] items-center justify-center rounded-full"
        >
          {done ? <Check className="h-10 w-10" strokeWidth={3} /> : <UserCheck className="h-8 w-8" />}
        </span>
      </span>
      <h2 className="mt-5 text-2xl font-extrabold text-[var(--ink)]">
        {done ? (ar ? "كارتك رجع" : "Your card is back") : ar ? "أهلاً بيك تاني" : "Welcome back"}
      </h2>
      <p className="mt-2 text-base font-semibold leading-relaxed text-[var(--ink-secondary)]">
        {done
          ? ar
            ? "بكل أختامك"
            : "With all your stamps"
          : ar
            ? "الكاشير يوافق من شاشته، وكارتك يفتح هنا"
            : "The cashier says yes on their screen, and your card opens here"}
      </p>
      {!done && (
        <button
          type="button"
          onClick={() => onEnd("cancelled")}
          data-testid="recovery-cancel"
          className="mt-6 h-11 cursor-pointer px-4 text-[15px] font-bold text-[var(--ink-secondary)] underline underline-offset-4"
        >
          {ar ? "مش رقمي" : "Not my number"}
        </button>
      )}
    </div>
  );
}
