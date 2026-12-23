"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Gift, X } from "lucide-react";
import type { Locale } from "@/lib/types";
import { QrCodeSvg } from "../qr-code";

/** The customer's code on a full white screen that stays awake: easy to scan, even in the dark. */
export function ShowCode({
  code,
  gift,
  locale,
  onClose,
}: {
  code: string | undefined;
  /** A gift is waiting: the cashier sees its name too */
  gift: string | null;
  locale: Locale;
  onClose: () => void;
}) {
  const ar = locale === "ar";
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [size, setSize] = useState(260);

  useEffect(() => {
    const fit = () => setSize(Math.max(180, Math.min(window.innerWidth - 72, window.innerHeight - 340, 340)));
    fit();
    window.addEventListener("resize", fit);
    const before = document.activeElement as HTMLElement | null;
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // A web page can't raise the brightness; it can keep the screen from dimming.
  // The lock is lost when the page is hidden, so it is asked for again.
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let stopped = false;
    let lock: WakeLockSentinel | null = null;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((l) => {
          if (stopped) void l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, []);

  return createPortal(
    <motion.div
      ref={boxRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={ar ? "كودك للكاشير" : "Your code for the cashier"}
      data-testid="show-code"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      style={{
        color: "#2a1140",
        paddingTop: "calc(var(--safe-top) + 1rem)",
        paddingBottom: "calc(var(--safe-bottom) + 1rem)",
      }}
      className="fixed inset-0 z-[65] flex flex-col overflow-y-auto bg-white px-5 outline-none"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={ar ? "إغلاق" : "Close"}
        style={{ backgroundColor: "#f1ecf7" }}
        className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full"
      >
        <X className="h-6 w-6" />
      </button>

      <div className="m-auto flex w-full max-w-sm flex-col items-center py-3 text-center">
        {gift && (
          <p
            data-testid="show-code-gift"
            style={{ backgroundColor: "#ffc629" }}
            className="mb-4 flex max-w-full items-center gap-2 rounded-2xl px-5 py-2.5 text-lg font-extrabold leading-snug"
          >
            <Gift className="h-5 w-5 shrink-0" />
            <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{gift}</span>
          </p>
        )}
        {code ? (
          <>
            <div data-testid="customer-stamp-qr">
              <QrCodeSvg
                value={`walaa:card:${code}`}
                size={size}
                darkColor="#000000"
                lightColor="#FFFFFF"
                label={ar ? "كود الختم بتاعك" : "Your stamp code"}
              />
            </div>
            <p
              dir="ltr"
              data-testid="customer-stamp-code"
              className="bidi-ltr mt-3 font-mono text-4xl font-extrabold tracking-[0.15em]"
            >
              {code.slice(0, 3)}-{code.slice(3)}
            </p>
            <p className="mt-3 text-lg font-bold">{ar ? "خلّي الكاشير يصوّر الكود" : "Let the cashier scan this code"}</p>
          </>
        ) : (
          <p className="text-xl font-bold leading-relaxed">
            {ar ? "قول رقم موبايلك للكاشير" : "Tell the cashier your phone number"}
          </p>
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
