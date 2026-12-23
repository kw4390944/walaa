"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Gift, Search } from "lucide-react";
import { searchCounter, type CounterCard } from "@/lib/api/staff";
import { stampWord } from "@/lib/counter-text";
import { formatPhoneLocal } from "@/lib/domain";
import type { Business, Locale } from "@/lib/types";
import { personName, readyGifts } from "./customer-panel";

/** Type 4 digits (the end of the number), the whole number, or a name. Nobody is listed before that. */
export function FindCustomer({
  business,
  locale,
  onPick,
}: {
  business: Business;
  locale: Locale;
  onPick: (card: CounterCard) => void;
}) {
  const ar = locale === "ar";
  const [query, setQuery] = useState("");
  const [letters, setLetters] = useState(false);
  const [found, setFound] = useState<CounterCard[] | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const [again, setAgain] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = query.trim();
  const isNumber = /^[\d٠-٩۰-۹+() .-]+$/.test(q);
  const enough = isNumber ? q.replace(/[^\d٠-٩۰-۹]/g, "").length >= 4 : q.length >= 2;

  useEffect(() => {
    inputRef.current?.focus();
  }, [letters]);

  useEffect(() => {
    if (!enough) {
      setFound(null);
      setState("idle");
      return;
    }
    let old = false;
    setState("busy");
    const timer = window.setTimeout(() => {
      void searchCounter(q).then((cards) => {
        if (old) return;
        setFound(cards);
        setState(cards ? "idle" : "failed");
      });
    }, 250);
    return () => {
      old = true;
      window.clearTimeout(timer);
    };
  }, [q, enough, again]);

  const Chevron = ar ? ChevronLeft : ChevronRight;
  return (
    <div className="min-h-[300px]">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            inputMode={letters ? "text" : "tel"}
            autoComplete="off"
            data-testid="find-input"
            aria-label={ar ? "رقم الزبون أو اسمه" : "Phone number or name"}
            placeholder={letters ? (ar ? "اسم الزبون" : "Customer's name") : ar ? "آخر 4 أرقام" : "Last 4 digits"}
            className="field-input h-14 w-full pe-3 ps-12 text-lg font-bold"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setLetters((v) => !v);
            setQuery("");
          }}
          className="btn-secondary h-14 shrink-0 px-4 text-[15px]"
        >
          {letters ? (ar ? "بالرقم" : "Number") : ar ? "بالاسم" : "Name"}
        </button>
      </div>

      <div className="mt-4" aria-live="polite">
        {state === "failed" ? (
          <div className="py-10 text-center">
            <p style={{ color: "var(--danger)" }} className="text-base font-bold">
              {ar ? "النت مش واصل" : "No connection"}
            </p>
            <button type="button" onClick={() => setAgain((n) => n + 1)} className="btn-secondary mt-3 h-11 px-5 text-[15px]">
              {ar ? "جرّب تاني" : "Try again"}
            </button>
          </div>
        ) : !enough ? (
          <p data-testid="find-hint" className="py-12 text-center text-base font-semibold text-[var(--ink-muted)]">
            {letters
              ? ar
                ? "اكتب حرفين من الاسم"
                : "Type 2 letters of the name"
              : ar
                ? "اكتب رقم الزبون أو امسح كارته"
                : "Type the number or scan the card"}
          </p>
        ) : found === null ? (
          <div className="flex justify-center py-12">
            <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-[var(--border-strong)] border-t-[var(--ink)]" />
          </div>
        ) : found.length === 0 ? (
          <p data-testid="find-none" className="py-12 text-center text-base font-semibold text-[var(--ink-muted)]">
            {isNumber
              ? ar
                ? "الرقم ده مش متسجل"
                : "This number isn't registered"
              : ar
                ? "مالقيناش الاسم. جرّب بالرقم"
                : "Name not found. Try the number"}
          </p>
        ) : (
          <ul className={`space-y-2 ${state === "busy" ? "opacity-60" : ""}`}>
            {found.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onPick(c)}
                  data-testid="find-row"
                  className="flex min-h-[68px] w-full cursor-pointer items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-4 py-2.5 text-start transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[17px] font-extrabold text-[var(--ink)]">
                      <bdi>{personName(c)}</bdi>
                    </span>
                    {c.name && (
                      <span dir="ltr" className="tnum block truncate text-sm font-semibold text-[var(--ink-muted)] rtl:text-right">
                        {formatPhoneLocal(c.phone)}
                      </span>
                    )}
                  </span>
                  {readyGifts(c, business, locale).length > 0 && (
                    <span style={{ backgroundColor: "var(--brand-yellow)", color: "#2a1140" }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
                      <Gift className="h-4 w-4" aria-label={ar ? "الهدية جاهزة" : "Gift ready"} />
                    </span>
                  )}
                  <span className="tnum shrink-0 text-[15px] font-bold text-[var(--ink-secondary)]">
                    {business.stampMode === "service"
                      ? stampWord(c.stamps, locale)
                      : ar
                        ? `${c.stamps} من ${c.required}`
                        : `${c.stamps} of ${c.required}`}
                  </span>
                  <Chevron className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
