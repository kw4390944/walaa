"use client";

import React, { useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Choice, Label } from "@/components/admin/ui";
import { adminError, METHODS, PAY_STATUS, readAmount } from "@/lib/admin-text";
import type { PayMethod, PayStatus } from "@/lib/api/admin";
import { receiptFromFile } from "@/lib/receipt-file";

export interface PaymentDraft {
  status: PayStatus | null;
  amount: string;
  method: PayMethod | null;
  ref: string;
  receipt: string | null;
}

export const EMPTY_PAYMENT: PaymentDraft = { status: null, amount: "", method: null, ref: "", receipt: null };

/** What is still missing, or null when it can be saved */
export function paymentProblem(d: PaymentDraft): string | null {
  if (!d.status) return "STATUS_REQUIRED";
  if (d.status !== "free" && readAmount(d.amount) === null) return "AMOUNT_REQUIRED";
  if (d.status === "paid" && !d.method) return "METHOD_REQUIRED";
  return null;
}

/** Only what goes with the chosen answer is sent */
export function cleanPayment(d: PaymentDraft) {
  const paid = d.status === "paid";
  return {
    status: d.status as PayStatus,
    amount: d.status === "free" ? null : readAmount(d.amount),
    method: paid ? d.method : null,
    ref: paid ? d.ref.trim() : "",
    receipt: paid ? d.receipt : null,
  };
}

/** Paid, free or still owed; then how much and how. */
export function PaymentFields({ draft, onChange, ar, hasReceipt = false }: { draft: PaymentDraft; onChange: (d: PaymentDraft) => void; ar: boolean; hasReceipt?: boolean }) {
  const [reading, setReading] = useState(false);
  const [bad, setBad] = useState(false);
  const word = (p: { ar: string; en: string }) => (ar ? p.ar : p.en);
  const set = (p: Partial<PaymentDraft>) => onChange({ ...draft, ...p });

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setBad(false);
    const receipt = await receiptFromFile(file);
    setReading(false);
    if (receipt) set({ receipt });
    else setBad(true);
  };

  return (
    <div className="space-y-5">
      <div>
        <Label>{ar ? "دفع؟" : "Paid?"}</Label>
        <Choice
          label={ar ? "دفع؟" : "Paid?"}
          testId="pay-status"
          value={draft.status}
          options={(["paid", "owed", "free"] as const).map((v) => ({ value: v, label: word(PAY_STATUS[v]) }))}
          onPick={(status) => set({ status })}
        />
      </div>
      {draft.status && draft.status !== "free" && (
        <div>
          <Label htmlFor="pay-amount">{ar ? "المبلغ بالجنيه" : "Amount in EGP"}</Label>
          <input
            id="pay-amount"
            value={draft.amount}
            onChange={(e) => set({ amount: e.target.value })}
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            className="field-input tnum h-14 w-full px-4 text-2xl font-bold"
          />
        </div>
      )}
      {draft.status === "paid" && (
        <>
          <div>
            <Label>{ar ? "دفع إزاي؟" : "How?"}</Label>
            <Choice
              label={ar ? "دفع إزاي؟" : "How?"}
              testId="pay-method"
              columns={2}
              value={draft.method}
              options={(Object.keys(METHODS) as PayMethod[]).map((v) => ({ value: v, label: word(METHODS[v]) }))}
              onPick={(method) => set({ method })}
            />
          </div>
          {draft.method && draft.method !== "cash" && (
            <div>
              <Label htmlFor="pay-ref">{ar ? "رقم العملية (لو معاك)" : "Reference (if you have it)"}</Label>
              <input id="pay-ref" value={draft.ref} onChange={(e) => set({ ref: e.target.value })} dir="ltr" autoComplete="off" maxLength={60} className="field-input tnum h-12 w-full px-4 text-base font-bold rtl:text-right" />
            </div>
          )}
          {draft.receipt ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={draft.receipt} alt={ar ? "صورة التحويل" : "Transfer picture"} data-testid="receipt-preview" className="h-20 w-16 rounded-xl border border-[var(--border)] object-cover" />
              <button type="button" onClick={() => set({ receipt: null })} className="btn-secondary h-11 px-4 text-sm">
                <Trash2 className="h-4 w-4" />
                {ar ? "شيل الصورة" : "Remove picture"}
              </button>
            </div>
          ) : (
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-[var(--border-strong)] text-[15px] font-bold text-[var(--ink-secondary)]">
              <ImagePlus className="h-5 w-5" />
              {reading ? (ar ? "ثانية واحدة…" : "One second…") : hasReceipt ? (ar ? "غيّر صورة التحويل" : "Change the transfer picture") : ar ? "صورة التحويل" : "Transfer picture"}
              <input
                type="file"
                accept="image/*"
                data-testid="receipt-file"
                className="sr-only"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          )}
          {bad && (
            <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">
              {adminError("BAD_IMAGE", ar)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
