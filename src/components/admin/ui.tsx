"use client";

import React from "react";
import { MessageCircle } from "lucide-react";
import { STATUS, waLink } from "@/lib/admin-text";
import type { ShopStatus } from "@/lib/api/admin";

export const TILE = "rounded-[var(--radius-tile)] bg-[var(--bg-subtle)]";
/** The quiet button has the tile's own colour, so on a tile it takes the page's */
export const TILE_BUTTON = "btn-secondary !bg-[var(--bg-sheet)]";

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex min-h-12 flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{children}</h1>
      {action}
    </div>
  );
}

/** Never zeros when nothing arrived: say so, and offer to try again. */
export function LoadFailed({ ar, onRetry }: { ar: boolean; onRetry: () => void }) {
  return (
    <div role="alert" data-testid="load-failed" className={`${TILE} flex flex-col items-center gap-4 px-5 py-12 text-center`}>
      <p className="text-lg font-bold text-[var(--ink)]">{ar ? "مش قادر أحمّل البيانات" : "Can't load the data"}</p>
      <button type="button" onClick={onRetry} className="btn-primary h-12 px-7 text-base">
        {ar ? "جرّب تاني" : "Try again"}
      </button>
    </div>
  );
}

export function Loading() {
  return (
    <div aria-hidden className="space-y-4">
      <div className={`${TILE} h-28 animate-pulse`} />
      <div className={`${TILE} h-64 animate-pulse`} />
    </div>
  );
}

export function StatusPill({ status, ar }: { status: ShopStatus; ar: boolean }) {
  const s = STATUS[status];
  return (
    <span data-testid="shop-status" style={{ color: s.ink, backgroundColor: s.soft }} className="inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] font-bold">
      {ar ? s.ar : s.en}
    </span>
  );
}

/** Pick one of a few: big buttons in a row */
export function Choice<T extends string | number>({
  value,
  options,
  onPick,
  label,
  testId,
  columns = options.length,
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onPick: (v: T) => void;
  label: string;
  testId: string;
  columns?: number;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-value={o.value}
            onClick={() => onPick(o.value)}
            style={on ? { backgroundColor: "#ffc629", color: "#2a1140", borderColor: "#ffc629" } : { borderColor: "var(--border-strong)", color: "var(--ink)" }}
            className="min-h-12 cursor-pointer rounded-2xl border-2 px-1.5 text-[15px] font-bold"
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  const cls = "mb-1.5 block text-[15px] font-bold text-[var(--ink)]";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {children}
    </label>
  ) : (
    <p className={cls}>{children}</p>
  );
}

export function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-[15px] font-bold text-[var(--danger)]">
      {children}
    </p>
  );
}

export function WhatsAppLink({ href, children, testId }: { href: string; children: React.ReactNode; testId?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-full bg-[#25D366] px-4 text-base font-bold text-[#0B2214]"
    >
      <MessageCircle className="h-5 w-5 shrink-0" />
      {children}
    </a>
  );
}

export function WhatsAppRound({ phone, text, name, ar }: { phone: string; text: string; name: string; ar: boolean }) {
  return (
    <a
      href={waLink(phone, text)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ar ? `واتساب ${name}` : `WhatsApp ${name}`}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[#0B2214]"
    >
      <MessageCircle className="h-5 w-5" />
    </a>
  );
}
