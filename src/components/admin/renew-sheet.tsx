"use client";

import React, { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { cleanPayment, EMPTY_PAYMENT, PaymentFields, paymentProblem } from "@/components/admin/payment-fields";
import { Choice, Label, Problem, WhatsAppLink } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { NumberField } from "@/components/number-field";
import { adminError, day, dayCount, methodLabel, monthCount, newEnd, pounds, receiptText, waLink } from "@/lib/admin-text";
import { renewShop, type AdminShop, type Payment } from "@/lib/api/admin";

const LENGTHS = [1, 2, 3, 6, 12];

/** Renewing in two steps: how long and what was paid, then one look before it is saved. */
export function RenewSheet({ shop, onClose }: { shop: AdminShop; onClose: () => void }) {
  const { ar, changed } = useAdmin();
  // 0 = a number of days
  const [months, setMonths] = useState<number | null>(null);
  const [days, setDays] = useState(7);
  const [draft, setDraft] = useState(EMPTY_PAYMENT);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Payment | null>(null);
  // One id for this sheet: a tap that was sent twice adds the time once
  const [requestId] = useState(() => crypto.randomUUID());

  const payment = cleanPayment(draft);
  const length = months ? monthCount(months, ar) : dayCount(days, ar);
  const end = newEnd(shop, months ?? 0, months === 0 ? days : 0);

  const next = () => {
    const problem = months === null ? (ar ? "اختار المدة" : "Choose how long") : paymentProblem(draft);
    setError(problem ? (months === null ? problem : adminError(problem, ar)) : null);
    if (!problem) setChecking(true);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await renewShop({ ownerId: shop.ownerId, months: months ?? 0, days: months === 0 ? days : 0, ...payment, requestId });
    setBusy(false);
    if (!res.ok) {
      setError(adminError(res.code, ar));
      return;
    }
    setDone(res.data.payment);
    changed();
  };

  const line = (label: string, value: string, testId?: string) => (
    <div className="flex min-h-13 items-center justify-between gap-4 py-2">
      <dt className="text-base font-semibold text-[var(--ink-secondary)]">{label}</dt>
      <dd data-testid={testId} className="text-end text-lg font-bold text-[var(--ink)]">
        {value}
      </dd>
    </div>
  );
  const facts = (until: string, p: { status: Payment["status"]; amount: number | null; method: Payment["method"]; ref: string | null }) => (
    <dl className="divide-y divide-[var(--border)] rounded-[var(--radius-tile)] bg-[var(--bg-subtle)] px-4 py-1">
      {line(ar ? "المدة" : "Length", length)}
      {line(ar ? "لحد يوم" : "Until", until, "renew-until")}
      {p.status !== "free" && line(p.status === "paid" ? (ar ? "دفع" : "Paid") : ar ? "لسه عليه" : "Owes", pounds(p.amount ?? 0, ar), "renew-amount")}
      {p.status !== "owed" && line(ar ? "الطريقة" : "How", methodLabel(p, ar))}
      {p.ref && line(ar ? "رقم العملية" : "Reference", p.ref)}
    </dl>
  );

  return (
    <Sheet title={shop.shopName} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="renew-sheet">
      {done ? (
        <div className="space-y-5" data-testid="renew-done">
          <p className="flex items-center justify-center gap-2.5 text-xl font-bold text-[var(--positive)]">
            <CheckCircle2 className="h-7 w-7" />
            {ar ? "اتجدد" : "Renewed"}
          </p>
          {facts(day(done.expiresAt, ar), done)}
          {shop.phoneWa ? (
            <WhatsAppLink href={waLink(shop.phoneWa, receiptText(done, ar))} testId="receipt-whatsapp">
              {done.status === "paid" ? (ar ? "ابعتله الإيصال" : "Send the receipt") : ar ? "ابعتله إنه اتجدد" : "Tell them it's renewed"}
            </WhatsAppLink>
          ) : (
            <p className="text-center text-[15px] font-semibold text-[var(--ink-muted)]">{ar ? "المحل ده مالوش رقم واتساب" : "This shop has no WhatsApp number"}</p>
          )}
          <button type="button" onClick={onClose} className="btn-secondary h-12 w-full text-base">
            {ar ? "تمام" : "Done"}
          </button>
        </div>
      ) : checking ? (
        <div className="space-y-5" data-testid="renew-check">
          {facts(day(end.toISOString(), ar), payment)}
          {error && <Problem>{error}</Problem>}
          <button type="button" onClick={() => void save()} disabled={busy} data-testid="renew-save" className="btn-primary min-h-[60px] w-full text-lg">
            {busy ? (ar ? "بيتحفظ…" : "Saving…") : ar ? "أكّد التجديد" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setChecking(false);
              setError(null);
            }}
            className="btn-secondary h-12 w-full text-base"
          >
            {ar ? "رجوع" : "Back"}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <Label>{ar ? "هيجدد قد إيه؟" : "How long?"}</Label>
            <Choice
              label={ar ? "هيجدد قد إيه؟" : "How long?"}
              testId="renew-length"
              columns={3}
              value={months}
              options={[...LENGTHS.map((m) => ({ value: m, label: monthCount(m, ar) })), { value: 0, label: ar ? "أيام" : "Days" }]}
              onPick={setMonths}
            />
            {months === 0 && (
              <label className="mt-3 flex items-center gap-3 text-base font-bold text-[var(--ink)]">
                <NumberField id="renew-days" value={days} min={1} max={999} live onCommit={setDays} className="field-input tnum h-12 w-24 px-3 text-center text-xl font-bold" />
                {ar ? "كام يوم" : "days"}
              </label>
            )}
          </div>
          <PaymentFields draft={draft} onChange={setDraft} ar={ar} />
          {error && <Problem>{error}</Problem>}
          <button type="button" onClick={next} data-testid="renew-next" className="btn-primary min-h-[60px] w-full text-lg">
            {ar ? "كمّل" : "Next"}
          </button>
        </div>
      )}
    </Sheet>
  );
}
