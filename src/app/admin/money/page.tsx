"use client";

import React, { useEffect, useState } from "react";
import { FileDown } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { PaymentRow } from "@/components/admin/payment-row";
import { Loading, LoadFailed, PageTitle, TILE } from "@/components/admin/ui";
import { METHODS, monthName, PAY_STATUS, pounds, standing } from "@/lib/admin-text";
import { getAdminMoney, type AdminMoney, type Payment } from "@/lib/api/admin";
import { cairoDay } from "@/lib/time-format";
import { downloadXlsx } from "@/lib/xlsx";

const monthOf = (p: Payment) => cairoDay(p.paidAt ?? p.grantedAt).slice(0, 7);
const counts = (p: Payment) => p.verified && !p.undoneAt;

/** What came in, who owes, who renews soon, and every payment. */
export default function AdminMoneyPage() {
  const { ar, version, renew } = useAdmin();
  const [data, setData] = useState<AdminMoney | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // null = this month, "all" = everything
  const [month, setMonth] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void getAdminMoney().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setData(res.data);
    });
    return () => {
      gone = true;
    };
  }, [version, attempt]);

  const ready = data !== null;
  useEffect(() => {
    if (ready && window.location.hash === "#old") document.getElementById("old")?.scrollIntoView();
  }, [ready]);

  const retry = () => setAttempt((n) => n + 1);
  if (!data) return failed ? <LoadFailed ar={ar} onRetry={retry} /> : <Loading />;

  const now = data.months[data.months.length - 1].month;
  const picked = month ?? now;
  const old = data.payments.filter((p) => !p.verified && !p.undoneAt);
  const owed = data.payments.filter((p) => counts(p) && p.status === "owed");
  const list = data.payments.filter((p) => (p.verified || p.undoneAt) && !(counts(p) && p.status === "owed") && (picked === "all" || monthOf(p) === picked));
  const months = [...new Set([now, ...data.months.map((m) => m.month), ...data.payments.filter((p) => p.verified).map(monthOf)])].sort().reverse();
  const total = data.months.find((m) => m.month === picked)?.total ?? list.filter((p) => counts(p) && p.status === "paid").reduce((n, p) => n + Number(p.amount ?? 0), 0);
  const highest = Math.max(1, ...data.months.map((m) => Number(m.total)));
  const label = (m: string) => `${monthName(m, ar)}${m.slice(0, 4) === now.slice(0, 4) ? "" : ` ${m.slice(0, 4)}`}`;

  const toExcel = () =>
    downloadXlsx(
      `tany-money-${cairoDay(new Date())}`,
      ar ? "الفلوس" : "Money",
      [
        ar
          ? ["المحل", "صاحبه", "الحالة", "المبلغ", "الطريقة", "رقم العملية", "دفع يوم", "اتجدد يوم", "المدة بالأيام", "لحد يوم", "ملاحظة"]
          : ["Shop", "Owner", "Status", "Amount", "How", "Reference", "Paid on", "Renewed on", "Days", "Until", "Note"],
        ...data.payments.map((p) => [
          p.shopName,
          p.ownerName,
          p.verified ? PAY_STATUS[p.status][ar ? "ar" : "en"] : ar ? "مش متراجع" : "Not checked",
          // The amount of an old row was never typed by anyone
          p.verified ? Number(p.amount ?? 0) : null,
          p.verified && p.status === "paid" && p.method && p.method !== "free" ? METHODS[p.method][ar ? "ar" : "en"] : null,
          p.ref,
          p.paidAt && cairoDay(p.paidAt),
          cairoDay(p.grantedAt),
          p.days,
          cairoDay(p.expiresAt),
          p.undoneAt ? (ar ? "اترجّع" : "Taken back") : null,
        ]),
      ],
      ar,
    );

  const section = (title: string, children: React.ReactNode, id?: string) => (
    <section id={id} style={{ scrollMarginTop: "calc(var(--safe-top) + 1rem)" }}>
      <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">{title}</h2>
      {children}
    </section>
  );

  return (
    <div className="space-y-8" data-testid="admin-money">
      <PageTitle
        action={
          <button type="button" onClick={toExcel} disabled={!data.payments.length} data-testid="money-excel" className="btn-secondary h-12 px-5 text-base">
            <FileDown className="h-5 w-5" />
            {ar ? "نزّل Excel" : "Excel"}
          </button>
        }
      >
        {ar ? "الفلوس" : "Money"}
      </PageTitle>
      {failed && <LoadFailed ar={ar} onRetry={retry} />}

      <section style={{ borderRadius: "var(--radius-tile)" }} className="!mt-0 bg-[#ffc629] p-5 text-[#2a1140]">
        <p className="text-base font-bold">{picked === "all" ? (ar ? "كل اللي دخل" : "Everything so far") : ar ? `دخل ${label(picked)}` : `Income, ${label(picked)}`}</p>
        <p data-testid="money-total" className="tnum mt-1 text-4xl font-bold leading-tight">
          {pounds(total, ar)}
        </p>
        <div className="mt-5 grid grid-cols-6 gap-1.5" data-testid="money-months">
          {data.months.map((m) => {
            const on = m.month === picked;
            return (
              <button key={m.month} type="button" aria-pressed={on} aria-label={`${monthName(m.month, ar)}: ${pounds(m.total, ar)}`} onClick={() => setMonth(m.month)} className="flex cursor-pointer flex-col items-center gap-1.5">
                <span className="flex h-20 w-full items-end justify-center">
                  <span style={{ height: `${Math.max(4, (Number(m.total) / highest) * 100)}%`, opacity: on ? 1 : 0.35 }} className="w-full max-w-12 rounded-lg bg-[#2a1140]" />
                </span>
                <span className={`text-[13px] font-bold ${on ? "underline underline-offset-4" : ""}`}>{monthName(m.month, ar)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {old.length > 0 &&
        section(
          ar ? `دفعات قديمة (${old.length})` : `Old payments (${old.length})`,
          <>
            <p className="mb-3 text-base font-semibold text-[var(--ink-secondary)]">
              {ar ? "المبلغ فيها كان بيتكتب لوحده. اكتب كل محل دفع كام فعلًا، وهتتحسب في الدخل." : "Their amounts were filled in by the button. Enter what each shop really paid and it will count."}
            </p>
            <ul data-testid="money-old" className="divide-y divide-[var(--border)] rounded-[var(--radius-tile)] bg-[var(--warning-soft)] px-5">
              {old.map((p) => (
                <PaymentRow key={p.id} p={p} showShop />
              ))}
            </ul>
          </>,
          "old",
        )}

      {owed.length > 0 &&
        section(
          ar ? "لسه عليهم" : "Still owed",
          <ul data-testid="money-owed" className={`${TILE} divide-y divide-[var(--border)] px-5`}>
            {owed.map((p) => (
              <PaymentRow key={p.id} p={p} showShop />
            ))}
          </ul>,
        )}

      {data.renewals.length > 0 &&
        section(
          ar ? "هيجددوا قريب" : "Renewing soon",
          <ul data-testid="money-soon" className={`${TILE} divide-y divide-[var(--border)] px-5`}>
            {data.renewals.map((s) => (
              <li key={s.ownerId} className="flex min-h-[68px] items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-base font-bold text-[var(--ink)]">{s.shopName}</span>
                  <span className="block text-[15px] font-semibold text-[var(--ink-muted)]">{standing(s, ar)}</span>
                </span>
                <button type="button" onClick={() => renew(s)} className="btn-primary h-11 shrink-0 px-5 text-[15px]">
                  {ar ? "جدّد" : "Renew"}
                </button>
              </li>
            ))}
          </ul>,
        )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-[var(--ink)]">{ar ? "مين دفع" : "Who paid"}</h2>
          <select value={picked} onChange={(e) => setMonth(e.target.value)} aria-label={ar ? "الشهر" : "Month"} data-testid="money-month" className="field-input h-11 px-3 text-[15px] font-bold">
            {months.map((m) => (
              <option key={m} value={m}>
                {label(m)}
              </option>
            ))}
            <option value="all">{ar ? "كله" : "All"}</option>
          </select>
        </div>
        {list.length ? (
          <ul data-testid="money-list" className={`${TILE} divide-y divide-[var(--border)] px-5`}>
            {list.map((p) => (
              <PaymentRow key={p.id} p={p} showShop />
            ))}
          </ul>
        ) : (
          <p className={`${TILE} px-5 py-9 text-center text-base font-semibold text-[var(--ink-muted)]`}>{ar ? "مفيش دفعات في الشهر ده" : "No payments this month"}</p>
        )}
      </section>
    </div>
  );
}
