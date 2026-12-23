"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, X } from "lucide-react";
import { liveCodeStatus, newLiveCode } from "@/lib/api/staff";
import { counterError, stampWord } from "@/lib/counter-text";
import type { Business, Locale } from "@/lib/types";
import { QrCodeSvg } from "../qr-code";
import { ServicePicker, picksStamps, picksToList, type PickMap } from "../service-picker";

const LIFE_SECONDS = 45;
const ASK_EVERY_MS = 5000;
const REST_AFTER_MS = 3 * 60_000;
/** Full screen is for leaving the phone on the counter, so it waits longer */
const REST_AFTER_FULL_MS = 15 * 60_000;

/**
 * The code customers scan themselves. Each one works once and is replaced every 45 seconds.
 * It asks the server every 5 seconds who used it, only while the screen is on and in use:
 * after 3 quiet minutes (15 in full screen) the code dims until someone taps it.
 */
export function ShopCode({
  business,
  locale,
  onClaim,
}: {
  business: Business;
  locale: Locale;
  /** A customer used the code; the answer of owner_get_stamp_token_status */
  onClaim: (answer: Record<string, unknown>) => void;
}) {
  const ar = locale === "ar";
  const service = business.stampMode === "service";
  const [picks, setPicks] = useState<PickMap>({});
  const worth = picksStamps(business.menu, picks);
  const picksKey = JSON.stringify(picksToList(picks));
  const ready = !service || worth > 0;

  const [code, setCode] = useState<{ token: string; until: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(LIFE_SECONDS);
  const [resting, setResting] = useState(false);
  const [visible, setVisible] = useState(true);
  const [big, setBig] = useState(false);

  const codeRef = useRef(code);
  codeRef.current = code;
  /** The code before this one: a customer may have opened it just before it was replaced */
  const beforeRef = useRef<string | null>(null);
  const lastTouchRef = useRef(Date.now());
  const claimedRef = useRef(new Set<string>());
  const onClaimRef = useRef(onClaim);
  onClaimRef.current = onClaim;

  const active = visible && !resting && ready;
  const restAfter = big ? REST_AFTER_FULL_MS : REST_AFTER_MS;

  // Services were used up or changed: back to picking
  useEffect(() => {
    if (!ready) setBig(false);
  }, [ready]);

  // Full screen keeps the phone awake. The lock is lost when the page is hidden, so it is asked for again.
  const awake = big && active;
  useEffect(() => {
    if (!awake || !("wakeLock" in navigator)) return;
    let stopped = false;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      .request("screen")
      .then((l) => {
        if (stopped) void l.release().catch(() => {});
        else lock = l;
      })
      .catch(() => {});
    return () => {
      stopped = true;
      void lock?.release().catch(() => {});
    };
  }, [awake]);

  const mint = useCallback(async () => {
    const res = await newLiveCode(service ? JSON.parse(picksKey) : undefined);
    if (res.ok && res.data.token) {
      beforeRef.current = codeRef.current?.token ?? null;
      setCode({ token: String(res.data.token), until: Date.now() + LIFE_SECONDS * 1000 });
      setLeft(LIFE_SECONDS);
      setError(null);
    } else {
      setCode(null);
      setError(res.ok ? "FAILED" : res.code);
    }
  }, [service, picksKey]);

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    const onTouch = () => {
      lastTouchRef.current = Date.now();
    };
    onVis();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pointerdown", onTouch);
    window.addEventListener("keydown", onTouch);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointerdown", onTouch);
      window.removeEventListener("keydown", onTouch);
    };
  }, []);

  // Another choice of services is another code
  useEffect(() => {
    setCode(null);
    setError(null);
  }, [picksKey]);

  // A new code when there is none or it ran out, plus the countdown. Nothing runs while not active.
  useEffect(() => {
    if (!active || error) return;
    let minting = false;
    const tick = () => {
      if (Date.now() - lastTouchRef.current > restAfter) {
        setResting(true);
        return;
      }
      const c = codeRef.current;
      const seconds = c ? Math.ceil((c.until - Date.now()) / 1000) : 0;
      if (seconds > 0) {
        setLeft(seconds);
        return;
      }
      if (minting) return;
      minting = true;
      void mint().finally(() => {
        minting = false;
      });
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [active, error, mint, restAfter]);

  // Who used it?
  const token = code?.token ?? null;
  useEffect(() => {
    if (!active || !token) return;
    let stopped = false;
    let busy = false;
    const ask = async (which: string) => {
      const res = await liveCodeStatus(which);
      if (!res.ok || res.data.used !== true || claimedRef.current.has(which)) return false;
      claimedRef.current.add(which);
      lastTouchRef.current = Date.now();
      onClaimRef.current(res.data);
      return true;
    };
    const check = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const before = beforeRef.current;
        beforeRef.current = null;
        if (before && !claimedRef.current.has(before)) await ask(before);
        if (!stopped && (await ask(token))) {
          setCode(null);
          if (service) setPicks({});
        }
      } finally {
        busy = false;
      }
    };
    // Right away only when coming back to a code that was already on the screen
    if (codeRef.current && codeRef.current.until - Date.now() < (LIFE_SECONDS - 2) * 1000) void check();
    const timer = window.setInterval(() => void check(), ASK_EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [active, token, service]);

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const wake = () => {
    lastTouchRef.current = Date.now();
    setResting(false);
  };

  const face = !ready ? (
    <p className="px-4 text-base font-bold leading-relaxed text-[#533d68]">{ar ? "اختار، والكود يظهر هنا" : "Pick, and the code appears here"}</p>
  ) : error ? (
    <div role="alert" className="flex flex-col items-center gap-3">
      <p className="text-base font-bold leading-relaxed text-[#b91c1c]">
        {error === "NETWORK" ? (ar ? "النت مش واصل" : "No connection") : counterError(error, locale)}
      </p>
      <button type="button" onClick={() => setError(null)} className="h-11 cursor-pointer rounded-full bg-[#2a1140] px-6 text-[15px] font-bold text-white">
        {ar ? "جرّب تاني" : "Try again"}
      </button>
    </div>
  ) : token ? (
    <QrCodeSvg
      value={`${origin}/card/${business.slug}?claim=${token}`}
      size={264}
      className={big ? "!h-full !w-full [&_svg]:h-full [&_svg]:w-full" : undefined}
      label={ar ? "كود الختم" : "Stamp code"}
    />
  ) : (
    <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-[#d8cce5] border-t-[#2a1140]" />
  );
  const resume = resting && (
    <button type="button" onClick={wake} data-testid="code-resume" className="absolute inset-0 flex cursor-pointer items-center justify-center">
      <span style={{ backgroundColor: "#2a1140", color: "#fff" }} className="flex h-14 items-center rounded-full px-7 text-lg font-extrabold shadow-lg">
        {ar ? "دوس تكمّل" : "Tap to resume"}
      </span>
    </button>
  );

  return (
    <div className="text-center" data-testid="shop-code" data-resting={resting}>
      {service && (
        <div className="mb-5 text-start">
          <p className="mb-2.5 text-[15px] font-extrabold text-[var(--ink)]">{ar ? "الزبون خد إيه؟" : "What did they have?"}</p>
          <ServicePicker services={business.menu ?? []} picks={picks} onChange={setPicks} locale={locale} />
        </div>
      )}

      <div className="relative mx-auto w-full max-w-[300px]">
        <div className={`flex aspect-square w-full items-center justify-center rounded-[28px] bg-white p-4 ring-1 ring-black/10 transition-opacity ${resting ? "opacity-15" : ""}`}>
          {big ? null : face}
        </div>
        {!big && resume}
      </div>

      {ready && !error && !resting && (
        <div className="mx-auto mt-4 max-w-[300px]">
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bar-track)]">
            <div
              style={{ width: `${(left / LIFE_SECONDS) * 100}%`, backgroundColor: "var(--brand-yellow)" }}
              className="h-full rounded-full transition-all duration-1000 ease-linear"
            />
          </div>
          <p className="mt-3 text-[15px] font-semibold text-[var(--ink-secondary)]">
            {service
              ? ar
                ? `الكود ده بـ ${stampWord(worth, locale)}. الزبون يصوّره.`
                : `Worth ${stampWord(worth, locale)}. The customer scans it.`
              : ar
                ? "الزبون يصوّره بموبايله ويتختم"
                : "The customer scans it and gets a stamp"}
          </p>
          <button type="button" onClick={() => setBig(true)} data-testid="code-enlarge" className="btn-secondary mt-4 min-h-[52px] w-full text-base">
            <Maximize2 className="h-5 w-5" />
            {ar ? "كبّر" : "Enlarge"}
          </button>
        </div>
      )}

      {big && (
        <FullScreen onClose={() => setBig(false)} label={ar ? "كود المحل" : "Shop code"} closeLabel={ar ? "إقفال" : "Close"}>
          <div className={`flex h-full w-full items-center justify-center transition-opacity ${resting ? "opacity-15" : ""}`}>{face}</div>
          {resume}
        </FullScreen>
      )}
    </div>
  );
}

/** Only the code, on white whatever the theme, as large as the phone allows. */
function FullScreen({ onClose, label, closeLabel, children }: { onClose: () => void; label: string; closeLabel: string; children: React.ReactNode }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    buttonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-counter-sheet
      data-testid="code-full"
      style={{ backgroundColor: "#fff", color: "#2a1140", paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
      className="fixed inset-0 z-[60] flex flex-col"
    >
      <div className="flex shrink-0 justify-end p-3">
        <button
          ref={buttonRef}
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          data-testid="code-full-close"
          className="flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-[#f1ecf6]"
        >
          <X className="h-7 w-7" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center pb-20">
        <div
          style={{ width: "min(100vw - 2rem, 100dvh - 11rem - var(--safe-top) - var(--safe-bottom))" }}
          className="relative aspect-square"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
