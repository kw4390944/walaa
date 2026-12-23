"use client";

import React, { useState } from "react";
import { normalizeEgyptPhone } from "@/lib/domain";
import { counterError } from "@/lib/counter-text";
import type { Locale } from "@/lib/types";

/** Phone, a name if there is one, and the first stamp straight away. */
export function NewCustomer({
  locale,
  stamps,
  askStamp = false,
  onAdd,
}: {
  locale: Locale;
  /** The button also stamps */
  stamps: boolean;
  /** Lets the person leave the first stamp out, for customers written down later */
  askStamp?: boolean;
  /** Answers an error code, or null when it went through */
  onAdd: (phone: string, name: string, stamp: boolean) => Promise<string | null>;
}) {
  const ar = locale === "ar";
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [first, setFirst] = useState(true);
  const stamping = stamps && first;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const clean = normalizeEgyptPhone(phone);
    if (!clean) {
      setError(counterError("INVALID_PHONE", locale));
      return;
    }
    setBusy(true);
    setError(null);
    const code = await onAdd(clean, name, stamping);
    setBusy(false);
    if (code) setError(counterError(code, locale));
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">{ar ? "رقم الموبايل" : "Phone number"}</span>
        <input
          autoFocus
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          type="tel"
          inputMode="tel"
          dir="ltr"
          autoComplete="off"
          placeholder="010 1234 5678"
          data-testid="new-phone"
          aria-invalid={error !== null}
          className="field-input tnum h-14 w-full px-4 text-lg font-bold rtl:text-right"
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">
          {ar ? "الاسم" : "Name"} <span className="font-semibold text-[var(--ink-muted)]">{ar ? "(لو تحب)" : "(optional)"}</span>
        </span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoComplete="off"
          data-testid="new-name"
          className="field-input h-14 w-full px-4 text-lg font-bold"
        />
      </label>
      {stamps && askStamp && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-bold text-[var(--ink)]">
          <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} data-testid="new-first" className="h-5 w-5 shrink-0 accent-[var(--bg-dock)]" />
          {ar ? "هو هنا دلوقتي، اختمله أول زيارة" : "They're here now, stamp the first visit"}
        </label>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--danger)" }} className="text-[15px] font-bold">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !phone.trim()} data-testid="new-submit" className="btn-primary !mt-5 min-h-[60px] w-full text-lg">
        {busy ? (ar ? "بيتسجّل…" : "Saving…") : stamping ? (ar ? "سجّل واختم" : "Add and stamp") : ar ? "سجّل" : "Add"}
      </button>
    </form>
  );
}
