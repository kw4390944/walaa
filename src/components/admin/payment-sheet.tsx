"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAdmin } from "@/components/admin/admin-context";
import { cleanPayment, PaymentFields, paymentProblem, type PaymentDraft } from "@/components/admin/payment-fields";
import { Label, Problem, WhatsAppLink } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { adminError, day, lengthOf, methodLabel, pounds, receiptText, waLink } from "@/lib/admin-text";
import { fixPayment, getReceipt, type Payment } from "@/lib/api/admin";
import { cairoDay } from "@/lib/time-format";

/** One payment: what it was, its picture, and correcting it. An old row opens ready to correct. */
export function PaymentSheet({ payment: first, onClose }: { payment: Payment; onClose: () => void }) {
  const { ar, changed, say } = useAdmin();
  const [p, setP] = useState(first);
  const [editing, setEditing] = useState(!first.verified && !first.undoneAt);
  // Nothing from an old row is filled in: its amount was written by the button, not by a person
  const [draft, setDraft] = useState<PaymentDraft>({
    status: first.verified ? first.status : null,
    amount: first.verified && first.amount ? String(first.amount) : "",
    method: first.verified && first.method !== "free" ? first.method : null,
    ref: first.verified ? (first.ref ?? "") : "",
    receipt: null,
  });
  const [paidOn, setPaidOn] = useState(cairoDay(first.paidAt ?? (first.verified ? new Date() : first.grantedAt)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picture, setPicture] = useState<string | null>(null);

  useEffect(() => {
    if (!p.hasReceipt) return;
    let gone = false;
    void getReceipt(p.id).then((res) => {
      if (!gone && res.ok && res.data) setPicture(res.data.image);
    });
    return () => {
      gone = true;
    };
  }, [p]);

  const save = async () => {
    const problem = paymentProblem(draft) ?? (draft.status === "paid" && !paidOn ? "INVALID_DATE" : null);
    if (problem) {
      setError(adminError(problem, ar));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fixPayment({ id: p.id, ...cleanPayment(draft), paidOn: draft.status === "paid" ? paidOn : null });
    setBusy(false);
    if (!res.ok) {
      setError(adminError(res.code, ar));
      return;
    }
    setP(res.data.payment);
    setEditing(false);
    say(ar ? "اتحفظ" : "Saved");
    changed();
  };

  const owed = p.verified && p.status === "owed" && !p.undoneAt;
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex min-h-12 items-center justify-between gap-4 py-2">
      <dt className="text-[15px] font-semibold text-[var(--ink-secondary)]">{label}</dt>
      <dd className="text-end text-base font-bold text-[var(--ink)]">{value}</dd>
    </div>
  );

  return (
    <Sheet title={p.shopName} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="payment-sheet">
      <div className="space-y-5">
        {editing ? (
          <>
            <p className="text-[15px] font-semibold text-[var(--ink-secondary)]">
              {ar ? `تجديد ${lengthOf(p.days, ar)} يوم ${day(p.grantedAt, ar)}` : `Renewed ${lengthOf(p.days, ar)} on ${day(p.grantedAt, ar)}`}
            </p>
            <PaymentFields draft={draft} onChange={setDraft} ar={ar} hasReceipt={p.hasReceipt} />
            {draft.status === "paid" && (
              <div>
                <Label htmlFor="paid-on">{ar ? "دفع يوم" : "Paid on"}</Label>
                <input id="paid-on" type="date" value={paidOn} max={cairoDay(new Date())} onChange={(e) => setPaidOn(e.target.value)} className="field-input tnum h-12 w-full px-4 text-base font-bold" />
              </div>
            )}
            {error && <Problem>{error}</Problem>}
            <button type="button" onClick={() => void save()} disabled={busy} data-testid="payment-save" className="btn-primary min-h-[60px] w-full text-lg">
              {busy ? (ar ? "بيتحفظ…" : "Saving…") : ar ? "احفظ" : "Save"}
            </button>
          </>
        ) : (
          <>
            <dl className="divide-y divide-[var(--border)] rounded-[var(--radius-tile)] bg-[var(--bg-subtle)] px-4 py-1">
              {p.undoneAt && row(ar ? "اترجّع يوم" : "Taken back", day(p.undoneAt, ar))}
              {p.verified && p.status !== "free" && row(ar ? "المبلغ" : "Amount", pounds(p.amount ?? 0, ar))}
              {row(ar ? "الطريقة" : "How", p.verified ? methodLabel(p, ar) : ar ? "مش متراجع" : "Not checked")}
              {p.ref && row(ar ? "رقم العملية" : "Reference", <bdi>{p.ref}</bdi>)}
              {p.paidAt && row(ar ? "دفع يوم" : "Paid on", day(p.paidAt, ar))}
              {row(ar ? "المدة" : "Length", lengthOf(p.days, ar))}
              {row(ar ? "لحد يوم" : "Until", day(p.expiresAt, ar))}
            </dl>
            {picture && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={picture} alt={ar ? "صورة التحويل" : "Transfer picture"} data-testid="receipt-picture" className="max-h-[60dvh] w-full rounded-2xl border border-[var(--border)] object-contain" />
            )}
            {owed && (
              <button
                type="button"
                data-testid="owed-paid"
                onClick={() => {
                  setDraft((d) => ({ ...d, status: "paid" }));
                  setPaidOn(cairoDay(new Date()));
                  setEditing(true);
                }}
                className="btn-primary min-h-14 w-full text-lg"
              >
                {ar ? "دفع خلاص" : "They paid"}
              </button>
            )}
            {!p.undoneAt && p.verified && p.status === "paid" && p.phoneWa && (
              <WhatsAppLink href={waLink(p.phoneWa, receiptText(p, ar))}>{ar ? "ابعتله الإيصال" : "Send the receipt"}</WhatsAppLink>
            )}
            {!p.undoneAt && (
              <button type="button" onClick={() => setEditing(true)} data-testid="payment-edit" className="btn-secondary h-12 w-full text-base">
                {ar ? "صلّح الدفعة" : "Correct it"}
              </button>
            )}
          </>
        )}
        {p.ownerId && (
          <Link href={`/admin/shops/${p.ownerId}`} onClick={onClose} className="flex min-h-11 items-center justify-center text-[15px] font-bold text-[var(--ink-secondary)] underline underline-offset-4">
            {ar ? "افتح صفحة المحل" : "Open the shop"}
          </Link>
        )}
      </div>
    </Sheet>
  );
}
