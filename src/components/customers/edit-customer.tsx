"use client";

import React, { useState } from "react";
import Link from "next/link";
import { updateCustomer } from "@/lib/api/customers";
import { counterError } from "@/lib/counter-text";
import { formatPhoneLocal, normalizeEgyptPhone } from "@/lib/domain";
import type { Locale } from "@/lib/types";

/** Fixes a name or a number. A number that already belongs to another customer is pointed out. */
export function EditCustomer({ cardId, name, phone, locale, onSaved }: { cardId: string; name: string; phone: string; locale: Locale; onSaved: () => void }) {
  const ar = locale === "ar";
  const [newName, setNewName] = useState(name);
  const [newPhone, setNewPhone] = useState(formatPhoneLocal(phone));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<{ name: string; cardId: string | null } | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setTaken(null);
    // Untouched numbers are not checked again: older ones may be from abroad
    const changed = newPhone.trim() !== formatPhoneLocal(phone);
    const clean = changed ? normalizeEgyptPhone(newPhone) : phone;
    if (!clean) {
      setError(counterError("INVALID_PHONE", locale));
      return;
    }
    setBusy(true);
    const res = await updateCustomer(cardId, { name: newName.trim(), ...(clean !== phone ? { phoneE164: clean } : {}) });
    setBusy(false);
    if (res.ok) onSaved();
    else if (res.code === "PHONE_TAKEN") setTaken({ name: String(res.data?.name ?? ""), cardId: res.data?.cardId ? String(res.data.cardId) : null });
    else setError(counterError(res.code, locale));
  };

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="space-y-3">
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">{ar ? "الاسم" : "Name"}</span>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} autoComplete="off" data-testid="edit-name" className="field-input h-14 w-full px-4 text-lg font-bold" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">{ar ? "رقم الموبايل" : "Phone number"}</span>
        <input
          value={newPhone}
          onChange={(e) => {
            setNewPhone(e.target.value);
            setTaken(null);
          }}
          type="tel"
          inputMode="tel"
          dir="ltr"
          autoComplete="off"
          data-testid="edit-phone"
          aria-invalid={error !== null || taken !== null}
          className="field-input tnum h-14 w-full px-4 text-lg font-bold rtl:text-right"
        />
      </label>
      {error && (
        <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">
          {error}
        </p>
      )}
      {taken && (
        <p role="alert" data-testid="phone-taken" className="rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-[15px] font-bold text-[var(--ink)]">
          {ar ? "الرقم ده متسجّل عندك قبل كده" : "You already have this number"}
          {taken.name && <> {ar ? "باسم" : "under"} <bdi>{taken.name}</bdi></>}
          {taken.cardId && (
            <Link href={`/dashboard/customers/${taken.cardId}`} className="mt-1 flex min-h-11 items-center underline">
              {ar ? "افتح صفحته" : "Open their page"}
            </Link>
          )}
        </p>
      )}
      <button type="submit" disabled={busy || !newPhone.trim()} data-testid="edit-save" className="btn-primary !mt-5 min-h-[60px] w-full text-lg">
        {busy ? (ar ? "بيتحفظ…" : "Saving…") : ar ? "احفظ" : "Save"}
      </button>
    </form>
  );
}
