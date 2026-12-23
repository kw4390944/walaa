"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChartColumn, Gift, Sparkles, UserPlus, Users } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { BranchFilter } from "@/components/branches/branch-filter";
import { NeedsYou } from "@/components/home/needs-you";
import { SetupSteps } from "@/components/home/setup-steps";
import { SubscriptionLine } from "@/components/shop/subscription";
import { getBranchDay } from "@/lib/api/reports";
import { useBranches } from "@/lib/use-branches";
import type { DayNumbers, OverviewData } from "@/lib/types";

/** The home page: the stamp button, today's numbers, and who needs a message. */
export function DashboardOverview() {
  const state = useAppState();
  const business = state.activeBusiness;
  const isRtl = state.locale === "ar";
  const [data, setData] = useState<OverviewData | null>(null);
  const [failed, setFailed] = useState(false);

  const { view } = useBranches();
  // One branch's numbers; the tiles wait for them instead of showing the whole shop's
  const [branchDay, setBranchDay] = useState<{ id: string; today: DayNumbers; lastWeek: DayNumbers } | null>(null);
  const day = view === null ? data : branchDay?.id === view ? branchDay : null;

  const { getOverview } = state;
  const load = useCallback(async () => {
    const [res, branch] = await Promise.all([getOverview(), view ? getBranchDay(view) : null]);
    setFailed(res === null || branch?.ok === false);
    if (res) setData(res);
    if (view && branch?.ok) setBranchDay({ id: view, ...branch.data });
  }, [getOverview, view]);

  // Fresh whenever the page is opened or comes back to the front, and every 2 minutes while it stays there
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const fresh = () => {
      if (document.visibilityState === "visible") void loadRef.current();
    };
    void loadRef.current();
    const timer = window.setInterval(fresh, 120_000);
    document.addEventListener("visibilitychange", fresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", fresh);
    };
  }, [business.id, state.isOwnerAuthenticated, view]);

  const todayLabel = new Date().toLocaleDateString(isRtl ? "ar-EG" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  });
  const canStamp = state.can("stamp") || state.can("redeem") || state.can("add_customers");
  const canRemind = state.features.reminders && state.can("send_reminders");

  const tiles: { key: keyof DayNumbers; label: string; icon: React.ReactNode; bg: string; ink: string }[] = [
    { key: "visits", label: isRtl ? "زيارات" : "Visits", icon: <Users className="h-5 w-5" />, bg: "var(--tile-mint)", ink: "var(--tile-mint-ink)" },
    { key: "newClients", label: isRtl ? "زباين جداد" : "New customers", icon: <UserPlus className="h-5 w-5" />, bg: "var(--tile-lavender)", ink: "var(--tile-lavender-ink)" },
    { key: "stamps", label: isRtl ? "أختام" : "Stamps", icon: <Sparkles className="h-5 w-5" />, bg: "var(--tile-sky)", ink: "var(--ink)" },
    { key: "gifts", label: isRtl ? "هدايا اتسلمت" : "Gifts given", icon: <Gift className="h-5 w-5" />, bg: "var(--tile-cream)", ink: "var(--tile-cream-ink)" },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="overview">
      <div>
        <h1 className="text-3xl font-bold text-[var(--ink)]">{todayLabel}</h1>
        <SubscriptionLine />
      </div>

      {canStamp && (
        <Link
          href="/dashboard/stamp"
          data-testid="home-stamp"
          style={{ backgroundColor: "#ffc629", color: "#2a1140", borderRadius: "var(--radius-tile)" }}
          className="flex h-20 items-center justify-center gap-3 text-2xl font-extrabold transition-transform active:scale-[0.98]"
        >
          <Sparkles className="h-7 w-7" />
          {isRtl ? "ختم" : "Stamp"}
        </Link>
      )}

      <SetupSteps />

      {failed && !day && (
        <div role="alert" style={{ backgroundColor: "var(--warning-soft)", color: "var(--warning)" }} className="rounded-2xl px-4 py-3 text-sm font-bold">
          {isRtl ? "ماقدرناش نجيب أرقام النهارده. اتأكد من النت." : "Couldn't load today's numbers. Check your connection."}
          <button type="button" onClick={() => void load()} className="ms-2 cursor-pointer underline">
            {isRtl ? "جرّب تاني" : "Try again"}
          </button>
        </div>
      )}

      <section aria-labelledby="today-title" className="space-y-3">
        <BranchFilter />
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 id="today-title" className="text-xl font-bold text-[var(--ink)]">
            {isRtl ? "النهارده" : "Today"}
          </h2>
          <span className="text-xs font-semibold text-[var(--ink-muted)]">
            {isRtl ? "الفرق عن نفس اليوم الأسبوع اللي فات" : "Change from the same day last week"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="today-tiles">
          {tiles.map((tile) => {
            const now = day?.today[tile.key] ?? 0;
            const before = day?.lastWeek[tile.key] ?? 0;
            const diff = now - before;
            const diffColor = diff > 0 ? "var(--positive)" : diff < 0 ? "var(--danger)" : "var(--ink-muted)";
            return (
              <div
                key={tile.key}
                style={{ backgroundColor: tile.bg, borderRadius: "20px" }}
                className="flex min-w-0 flex-col gap-2 p-4"
                data-testid={`today-${tile.key}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: tile.ink }}>{tile.icon}</span>
                  {day && (
                    <span dir="ltr" style={{ color: diffColor }} className="bidi-ltr tnum text-xs font-bold">
                      {diff > 0 ? `+${diff}` : diff < 0 ? `−${Math.abs(diff)}` : "="}
                    </span>
                  )}
                </div>
                <div>
                  <p className="tnum text-3xl font-extrabold leading-none text-[var(--ink)]">
                    {day ? now : "–"}
                  </p>
                  <p style={{ color: "var(--ink-secondary)" }} className="mt-1 truncate text-sm font-bold">
                    {tile.label}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
        {state.isLiveSupabase && state.can("view_reports") && (
          <Link href="/dashboard/reports" data-testid="home-reports" className="btn-secondary h-12 w-full text-base">
            <ChartColumn className="h-5 w-5" />
            {isRtl ? "شوف الأسبوع والشهر" : "See the week and month"}
          </Link>
        )}
      </section>

      {data && canRemind && <NeedsYou data={data} />}
    </div>
  );
}
