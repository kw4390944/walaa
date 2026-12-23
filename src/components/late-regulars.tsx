"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { WhatsAppReminderButton } from "@/components/whatsapp-reminder-button";
import { describeGap, describeLateness, formatDayTime, formatMinuteOfDay } from "@/lib/time-format";
import type { Business, CustomerProfile, LoyaltyCardRecord, OverviewData } from "@/lib/types";

function customerLabel(cust: CustomerProfile, isRtl: boolean) {
  return isRtl ? (cust.fullNameAr ?? cust.fullName ?? cust.phoneDisplay) : (cust.fullName ?? cust.phoneDisplay);
}

/** Regulars who missed their usual visit time (learned per customer) */
export function LateRegulars({ business }: { business: Business }) {
  const state = useAppState();
  const locale = state.locale;
  const isRtl = locale === "ar";
  const [data, setData] = useState<OverviewData | null>(null);
  const [showAllLate, setShowAllLate] = useState(false);

  const { getOverview } = state;
  const load = useCallback(async () => {
    const res = await getOverview();
    if (res) setData(res);
  }, [getOverview]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    void loadRef.current();
    const timer = window.setInterval(() => void loadRef.current(), 120_000);
    return () => window.clearInterval(timer);
  }, [business.id, state.isOwnerAuthenticated]);

  const cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const customersById = new Map(state.customers.map((c) => [c.id, c]));
  const pick = (cardId: string): { card: LoyaltyCardRecord; cust: CustomerProfile } | null => {
    const card = cardsById.get(cardId);
    const cust = card ? customersById.get(card.customerId) : undefined;
    return card && cust ? { card, cust } : null;
  };
  const late = (data?.late ?? []).map((l) => ({ ...l, ...pick(l.cardId) })).filter((l) => l.card && l.cust);

  return (
        <section id="late" className="min-w-0 scroll-mt-24" aria-labelledby="late-title" data-testid="late-list">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 id="late-title" className="flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
              <Clock className="h-5 w-5" />
              {isRtl ? "مين اتأخر عن ميعاده" : "Late for their usual visit"}
              <span style={{ color: "var(--ink-muted)" }} className="tnum text-sm">({late.length})</span>
            </h2>
          </div>
          <p style={{ color: "var(--ink-muted)" }} className="mb-3 text-xs font-medium leading-relaxed">
            {isRtl
              ? "زباين منتظمين فاتهم ميعادهم المعتاد بأكتر من نص ساعة. بنعرف ميعاد كل زبون بعد ٣ زيارات منتظمة."
              : "Regulars who missed their usual time by 30+ minutes. We learn a customer's routine after 3 steady visits."}
          </p>

          <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="divide-y divide-[var(--border)] px-4">
            {late.length === 0 ? (
              <p style={{ color: "var(--ink-muted)" }} className="py-10 text-center text-sm font-semibold">
                {data && data.regulars > 0
                  ? isRtl
                    ? `كل الزباين المنتظمين (${data.regulars}) جم في ميعادهم 👌`
                    : `All ${data.regulars} regulars are on time 👌`
                  : isRtl
                    ? "لسه مفيش زباين ليهم ميعاد ثابت. هيظهروا هنا بعد كام زيارة."
                    : "No regulars with a set routine yet. They'll show up after a few visits."}
              </p>
            ) : (
              (showAllLate ? late : late.slice(0, 6)).map((l) => {
                const { card, cust } = l as { card: LoyaltyCardRecord; cust: CustomerProfile };
                const name = customerLabel(cust, isRtl);
                const habit = [describeGap(l.usualGapDays, locale), l.usualMinute != null ? (isRtl ? `حوالي ${formatMinuteOfDay(l.usualMinute, locale)}` : `around ${formatMinuteOfDay(l.usualMinute, locale)}`) : ""]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div key={card.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span style={{ backgroundColor: "var(--bg-dock)", color: "#FFFFFF" }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-sm font-bold">
                        {name.slice(0, 2)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold text-[var(--ink)]">{name}</p>
                        <p style={{ color: "var(--ink-muted)" }} className="truncate text-xs font-semibold">
                          {habit ? (isRtl ? `بييجي ${habit}` : `Comes ${habit}`) : isRtl ? "بقاله فترة ماجاش" : "Hasn't been in a while"}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="text-end">
                        <p style={{ color: "var(--warning)" }} className="text-xs font-bold">
                          {describeLateness(l.expectedAt, locale)}
                        </p>
                        <p style={{ color: "var(--ink-muted)" }} className="text-[11px] font-semibold">
                          {isRtl ? "كان متوقع " : "Expected "}
                          {formatDayTime(l.expectedAt, locale)}
                        </p>
                      </div>
                      <WhatsAppReminderButton business={business} card={card} customer={cust} compact />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {late.length > 6 && (
            <button
              type="button"
              data-testid="late-toggle"
              onClick={() => setShowAllLate((v) => !v)}
              className="mt-2 w-full rounded-xl py-2 text-sm font-bold text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {showAllLate
                ? isRtl ? "اعرض أقل" : "Show less"
                : isRtl ? `اعرض الكل (${late.length})` : `Show all (${late.length})`}
            </button>
          )}

    </section>
  );
}
