"use client";

import React, { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { getShopInfo } from "@/lib/api/shop";
import { whatsappLink } from "@/lib/contact";
import { useAppState } from "@/lib/design-context";
import { daysLeft, daysLeftLabel, endDateLabel } from "@/lib/subscription";

/** When the owner's subscription ends. Null for staff, admins, and while unknown. */
function useAccessEnd() {
  const { viewer, isLiveSupabase, activeBusiness } = useAppState();
  const [end, setEnd] = useState<string | null>(null);
  const id = activeBusiness?.id;
  const owner = viewer.kind === "owner";
  useEffect(() => {
    setEnd(null);
    if (!owner || !isLiveSupabase || !id) return;
    let gone = false;
    void getShopInfo().then((res) => {
      if (!gone && res.ok) setEnd(res.data.accessExpiresAt ?? null);
    });
    return () => {
      gone = true;
    };
  }, [owner, isLiveSupabase, id]);
  return end;
}

/** "Your subscription runs until …" */
export function SubscriptionLine() {
  const { locale } = useAppState();
  const end = useAccessEnd();
  if (!end) return null;
  return (
    <p data-testid="subscription-line" className="text-sm font-semibold text-[var(--ink-muted)]">
      {locale === "ar" ? "اشتراكك لحد " : "Your subscription runs until "}
      {endDateLabel(end, locale)} · {daysLeftLabel(daysLeft(end), locale)}
    </p>
  );
}

/** Yellow strip on every page during the last week */
export function RenewStrip() {
  const { locale, activeBusiness } = useAppState();
  const ar = locale === "ar";
  const end = useAccessEnd();
  if (!end) return null;
  const days = daysLeft(end);
  if (days > 7) return null;
  const shop = activeBusiness.nameAr || activeBusiness.name;
  const soon = days <= 3;
  return (
    <div
      role="status"
      data-testid="renew-strip"
      style={{ backgroundColor: "#ffc629", color: "#2a1140" }}
      className="no-print mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3"
    >
      <CalendarClock className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm font-bold">
        {ar ? (soon ? "اشتراكك قرّب يخلص خالص" : "اشتراكك قرّب يخلص") : soon ? "Your subscription is about to end" : "Your subscription ends soon"}
        {" · "}
        {daysLeftLabel(days, locale)}
      </p>
      <a
        href={whatsappLink(ar ? `عايز أجدد اشتراك محل "${shop}" في تاني` : `I'd like to renew Tany for "${shop}"`)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-11 items-center rounded-full bg-[#2a1140] px-5 text-sm font-bold text-white"
      >
        {ar ? "جدّد" : "Renew"}
      </a>
    </div>
  );
}
