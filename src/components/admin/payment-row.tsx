"use client";

import React from "react";
import { Paperclip } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { day, lengthOf, methodLabel, pounds } from "@/lib/admin-text";
import type { Payment } from "@/lib/api/admin";

/** One line of the payments list; opens the payment. */
export function PaymentRow({ p, showShop }: { p: Payment; showShop: boolean }) {
  const { ar, openPayment } = useAdmin();
  const when = day(p.paidAt ?? p.grantedAt, ar);
  const gone = Boolean(p.undoneAt);
  const colour = gone ? "var(--ink-muted)" : !p.verified ? "var(--warning)" : p.status === "owed" ? "var(--danger)" : "var(--ink)";
  return (
    <li>
      <button type="button" data-testid="payment-row" onClick={() => openPayment(p)} className="flex min-h-[68px] w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-start">
        <span className="min-w-0">
          <span className="block truncate text-base font-bold text-[var(--ink)]">{showShop ? p.shopName : when}</span>
          <span className="block text-[15px] font-semibold text-[var(--ink-muted)]">{showShop ? `${when} · ${lengthOf(p.days, ar)}` : lengthOf(p.days, ar)}</span>
        </span>
        <span className="shrink-0 text-end">
          <span style={{ color: colour }} className={`tnum flex items-center justify-end gap-1.5 text-lg font-bold ${gone ? "line-through" : ""}`}>
            {p.hasReceipt && <Paperclip aria-label={ar ? "معاها صورة" : "Has a picture"} className="h-4 w-4 text-[var(--ink-muted)]" />}
            {!p.verified ? (ar ? "اكتب المبلغ" : "Add the amount") : p.status === "free" ? methodLabel(p, ar) : pounds(p.amount ?? 0, ar)}
          </span>
          {(gone || (p.verified && p.status !== "free")) && (
            <span className="block text-[15px] font-semibold text-[var(--ink-muted)]">{gone ? (ar ? "اترجّع" : "Taken back") : methodLabel(p, ar)}</span>
          )}
        </span>
      </button>
    </li>
  );
}
