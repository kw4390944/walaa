"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Printer, QrCode, Sparkles, X } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { WhatsAppReminderButton } from "@/components/whatsapp-reminder-button";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { IndustryEmblem } from "./industry-icons";
import {
  ClientsOutlineIcon,
  GiftRewardOutlineIcon,
  WeeklyVisitsOutlineIcon,
} from "./stat-icons";
import { QrCodeSvg } from "./qr-code";
import type { Business } from "@/lib/types";

interface DashboardOverviewProps {
  business?: Business;
}

interface MonthPoint {
  labelAr: string;
  labelEn: string;
  returningPct: number;
  deltaPct: number;
}

/**
 * Business-specific monthly returning customer rates (never noisy 7-day data).
 * Index 0 = 3 months, Index 1 = 6 months (default), Index 2 = 1 year.
 */
const MONTHLY_BY_BUSINESS: Record<string, Record<number, MonthPoint[]>> = {
  "biz-barber-club": {
    0: [
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 58, deltaPct: 9 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 68, deltaPct: 10 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 78, deltaPct: 10 },
    ],
    1: [
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 24, deltaPct: 4 },
      { labelAr: "أغسطس", labelEn: "Aug", returningPct: 36, deltaPct: 12 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 47, deltaPct: 11 },
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 58, deltaPct: 11 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 68, deltaPct: 10 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 78, deltaPct: 10 },
    ],
    2: [
      { labelAr: "يناير", labelEn: "Jan", returningPct: 14, deltaPct: 3 },
      { labelAr: "مارس", labelEn: "Mar", returningPct: 26, deltaPct: 12 },
      { labelAr: "مايو", labelEn: "May", returningPct: 39, deltaPct: 13 },
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 51, deltaPct: 12 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 64, deltaPct: 13 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 78, deltaPct: 14 },
    ],
  },
  "biz-roast-lab": {
    0: [
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 72, deltaPct: 6 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 80, deltaPct: 8 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 86, deltaPct: 6 },
    ],
    1: [
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 42, deltaPct: 5 },
      { labelAr: "أغسطس", labelEn: "Aug", returningPct: 53, deltaPct: 11 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 63, deltaPct: 10 },
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 72, deltaPct: 9 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 80, deltaPct: 8 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 86, deltaPct: 6 },
    ],
    2: [
      { labelAr: "يناير", labelEn: "Jan", returningPct: 28, deltaPct: 4 },
      { labelAr: "مارس", labelEn: "Mar", returningPct: 41, deltaPct: 13 },
      { labelAr: "مايو", labelEn: "May", returningPct: 55, deltaPct: 14 },
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 66, deltaPct: 11 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 77, deltaPct: 11 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 86, deltaPct: 9 },
    ],
  },
  "biz-shine-auto": {
    0: [
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 44, deltaPct: 7 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 54, deltaPct: 10 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 63, deltaPct: 9 },
    ],
    1: [
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 18, deltaPct: 3 },
      { labelAr: "أغسطس", labelEn: "Aug", returningPct: 26, deltaPct: 8 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 35, deltaPct: 9 },
      { labelAr: "أكتوبر", labelEn: "Oct", returningPct: 44, deltaPct: 9 },
      { labelAr: "نوفمبر", labelEn: "Nov", returningPct: 54, deltaPct: 10 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 63, deltaPct: 9 },
    ],
    2: [
      { labelAr: "يناير", labelEn: "Jan", returningPct: 11, deltaPct: 2 },
      { labelAr: "مارس", labelEn: "Mar", returningPct: 20, deltaPct: 9 },
      { labelAr: "مايو", labelEn: "May", returningPct: 31, deltaPct: 11 },
      { labelAr: "يوليو", labelEn: "Jul", returningPct: 42, deltaPct: 11 },
      { labelAr: "سبتمبر", labelEn: "Sep", returningPct: 53, deltaPct: 11 },
      { labelAr: "ديسمبر", labelEn: "Dec", returningPct: 63, deltaPct: 10 },
    ],
  },
};

/**
 * Generates a smooth monotone cubic SVG path that never overshoots 0% or 100%.
 */
function buildSmoothPath(coords: { x: number; y: number }[]) {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function DashboardOverview({ business: businessProp }: DashboardOverviewProps) {
  const state = useAppState();
  const reduced = useReducedMotion();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const t = getCopy(locale);

  // Default to 6 Months (index 1)
  const [periodIdx, setPeriodIdx] = useState(1);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const qrCloseBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!showQrModal) return;
    qrCloseBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowQrModal(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [showQrModal]);

  const shopName = isRtl ? business.nameAr : business.name;
  const rewardTitle = isRtl ? business.rewardTitleAr : business.rewardTitle;

  const businessCards = useMemo(
    () => state.cards.filter((c) => c.businessId === business.id),
    [state.cards, business.id],
  );

  // Live shops count on the server (big shops only hold a page of clients)
  const totals = state.workspaceTotals;
  const totalCustomers = totals ? totals.clients : businessCards.length;
  const totalVisits = totals ? totals.visits : businessCards.reduce((sum, c) => sum + c.totalVisits, 0);
  const rewardsReady = totals ? totals.giftsReady : businessCards.reduce((sum, c) => sum + c.rewardsAvailable, 0);

  const dueCustomers = useMemo(() => {
    if (state.dueCardIds) {
      const byId = new Map(businessCards.map((c) => [c.id, c]));
      return state.dueCardIds
        .map((id) => byId.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .slice(0, 8);
    }
    return businessCards
      .filter((c) => c.daysSinceLastVisit >= business.inactivityDays)
      .sort((a, b) => b.daysSinceLastVisit - a.daysSinceLastVisit);
  }, [businessCards, business.inactivityDays, state.dueCardIds]);

  const returningCustomers = totals ? totals.returning : businessCards.filter((c) => c.totalVisits >= 2).length;
  const liveReturningPct =
    totalCustomers > 0 ? Math.round((returningCustomers / totalCustomers) * 100) : 0;

  const sampleDatasets = MONTHLY_BY_BUSINESS[business.id];
  const hasHistory = Boolean(sampleDatasets);

  // Live shops: real month-by-month numbers from the stamp ledger (Cairo time)
  const [liveSeries, setLiveSeries] = useState<MonthPoint[] | null>(null);
  const visitsSignature = totalVisits;
  useEffect(() => {
    if (hasHistory || !state.isLiveSupabase || !state.isOwnerAuthenticated) return;
    const sb = getBrowserSupabase();
    if (!sb) return;
    let cancelled = false;
    const months = [3, 6, 12][periodIdx] ?? 6;
    void sb.rpc("owner_get_monthly_stats", { p_months: months }).then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data)) return;
      const rows = data as { month: string; visitors: number; returning: number }[];
      let prev = 0;
      const mapped: MonthPoint[] = rows.map((row) => {
        const [y, m] = row.month.split("-").map(Number);
        const d = new Date(Date.UTC(y, (m || 1) - 1, 15));
        const pct = row.visitors > 0 ? Math.round((row.returning / row.visitors) * 100) : 0;
        const point = {
          labelAr: d.toLocaleDateString("ar-EG", { month: "long", timeZone: "UTC" }),
          labelEn: `${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}${months === 12 ? ` ${String(y).slice(2)}` : ""}`,
          returningPct: pct,
          deltaPct: pct - prev,
        };
        prev = pct;
        return point;
      });
      // A year reads better as every other month on a phone
      setLiveSeries(months === 12 ? mapped.filter((_, i) => i % 2 === 1) : mapped);
    });
    return () => {
      cancelled = true;
    };
  }, [hasHistory, state.isLiveSupabase, state.isOwnerAuthenticated, periodIdx, visitsSignature]);
  const baseDataset =
    sampleDatasets?.[periodIdx] ??
    MONTHLY_BY_BUSINESS["biz-barber-club"][periodIdx] ??
    MONTHLY_BY_BUSINESS["biz-barber-club"][1];

  const points = sampleDatasets
    ? baseDataset
    : liveSeries && liveSeries.length > 0
      ? liveSeries
      : baseDataset.map((p, idx) =>
        idx === baseDataset.length - 1
          ? { ...p, returningPct: liveReturningPct, deltaPct: liveReturningPct }
          : { ...p, returningPct: 0, deltaPct: 0 },
      );
  const resolvedIdx =
    activeIdx !== null && activeIdx < points.length ? activeIdx : points.length - 1;
  const focusedPoint = points[resolvedIdx];

  // True 0% -> 100% chart coordinate system (bottom baseline y=156, top 100% y=16)
  const chartW = 540;
  const chartH = 172;
  const padLeft = isRtl ? 20 : 42;
  const padRight = isRtl ? 42 : 20;
  const plotTop = 16;
  const plotBottom = 156; // 0% baseline floor
  const plotH = plotBottom - plotTop;
  const plotW = chartW - padLeft - padRight;

  const coords = useMemo(() => {
    const count = points.length;
    return points.map((pt, i) => {
      const ratio = count === 1 ? 0.5 : i / (count - 1);
      // Chronological direction: RTL flows right -> left, LTR flows left -> right
      const x = isRtl ? padLeft + plotW * (1 - ratio) : padLeft + plotW * ratio;
      const y = plotBottom - (pt.returningPct / 100) * plotH;
      return { x, y, pt, index: i };
    });
  }, [points, isRtl, padLeft, plotW, plotBottom, plotH]);

  const linePath = useMemo(() => buildSmoothPath(coords), [coords]);
  const areaPath = useMemo(() => {
    if (coords.length === 0) return "";
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${plotBottom} L ${first.x.toFixed(1)} ${plotBottom} Z`;
  }, [coords, linePath, plotBottom]);

  const activeCoord = coords[resolvedIdx] ?? coords[coords.length - 1];
  const yAxisX = isRtl ? chartW - 4 : 4;
  const yAxisAnchor = isRtl ? "end" : "start";

  const appOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://walaa-tau.vercel.app";
  const enrollmentUrl = `${appOrigin}/join/${business.slug}`;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{t.dashboard.overview}</h1>

      {/* =====================================================================
          COHESIVE BENTO GRID
          Mobile/Tablet (<xl): Graph (top) -> 3 Compact Squares -> Client Ready? -> Due Customers
          Desktop (xl+):       Graph (7 cols, 2 rows flush) beside [3 Compact Squares + Client Ready?] (5 cols),
                               followed cleanly by Due Customers below.
          ===================================================================== */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* 1. Monthly Returning Rate Trend Card (0% Floor -> 100% Ceiling) */}
        <section
          style={{
            backgroundColor: "var(--tile-sky)",
            borderRadius: "var(--radius-tile)",
          }}
          className="flex min-w-0 flex-col justify-between p-4 sm:p-6 xl:col-span-7 xl:col-start-1 xl:row-span-2 xl:row-start-1"
        >
            {/* Locked Header Row: Title + Period Switcher NEVER shift when selecting months */}
            <div className="flex items-center justify-between gap-2">
              <p style={{ color: "var(--ink-secondary)" }} className="text-sm font-bold">
                {t.dashboard.returningTitle}
              </p>

              {/* Monthly Period Switcher (3M / 6M / 1Y) */}
              <div
                style={{
                  backgroundColor: "color-mix(in srgb, var(--bg-sheet) 72%, transparent)",
                }}
                className="flex shrink-0 items-center gap-0.5 rounded-full p-1"
              >
                {t.dashboard.periods.map((label, idx) => {
                  const active = idx === periodIdx;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setPeriodIdx(idx);
                        setActiveIdx(null);
                      }}
                      style={{
                        color: active ? "var(--ink)" : "var(--ink-muted)",
                      }}
                      className="relative cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold transition-colors sm:px-3"
                    >
                      {active && (
                        <motion.span
                          layoutId="retention-period-pill"
                          transition={springs.pill}
                          style={{ backgroundColor: "var(--bg-sheet)" }}
                          className="absolute inset-0 rounded-full shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dedicated Metric Row: Fixed height, zero layout shift across any month name */}
            <div className="mt-2 flex min-h-[38px] items-baseline gap-2.5">
              <span className="tnum text-4xl font-extrabold leading-none text-[var(--ink)]">
                {focusedPoint.returningPct}%
              </span>
              <span
                style={{ color: "var(--ink-secondary)" }}
                className="text-sm font-bold"
              >
                {isRtl ? focusedPoint.labelAr : focusedPoint.labelEn}
              </span>
              {focusedPoint.deltaPct > 0 && (
                <span
                  dir="ltr"
                  style={{ color: "var(--positive)" }}
                  className="bidi-ltr tnum text-xs font-bold"
                >
                  +{focusedPoint.deltaPct}%
                </span>
              )}
            </div>

            {/* Honest Bottom-Up Monthly Area Curve (Anchored to 0% Floor) */}
            <div className="mt-5">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-44 w-full overflow-visible sm:h-48"
                role="img"
                aria-label={t.dashboard.returningTitle}
              >
                <defs>
                  <linearGradient id="walaa-retention-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-stroke)" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="var(--chart-stroke)" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Horizontal 100%, 50%, and solid 0% baseline floor */}
                {[
                  { pct: 100, y: plotTop, dashed: true },
                  { pct: 50, y: plotTop + plotH / 2, dashed: true },
                  { pct: 0, y: plotBottom, dashed: false },
                ].map((line) => (
                  <g key={line.pct}>
                    <line
                      x1={padLeft}
                      x2={chartW - padRight}
                      y1={line.y}
                      y2={line.y}
                      stroke="var(--chart-grid)"
                      strokeWidth={line.dashed ? "1" : "1.5"}
                      strokeDasharray={line.dashed ? "4 5" : undefined}
                    />
                    <text
                      x={yAxisX}
                      y={line.y + 3.5}
                      textAnchor={yAxisAnchor}
                      fill="var(--ink-muted)"
                      fontSize="12"
                      fontWeight="600"
                      className="tnum select-none"
                    >
                      {line.pct}%
                    </text>
                  </g>
                ))}

                {/* Soft area under curve down to 0% floor */}
                <motion.path
                  key={`area-${periodIdx}-${locale}`}
                  d={areaPath}
                  fill="url(#walaa-retention-fill)"
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.35 }}
                />

                {/* Smooth rising trend curve */}
                <motion.path
                  key={`line-${periodIdx}-${locale}`}
                  d={linePath}
                  fill="none"
                  stroke="var(--chart-stroke)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                />

                {/* Vertical baseline guide & precision hollow ring on the selected month */}
                {activeCoord && (
                  <g>
                    <line
                      x1={activeCoord.x}
                      x2={activeCoord.x}
                      y1={activeCoord.y + 6}
                      y2={plotBottom}
                      stroke="var(--ink)"
                      strokeOpacity="0.22"
                      strokeWidth="1.5"
                      strokeDasharray="3 4"
                    />
                    <circle
                      cx={activeCoord.x}
                      cy={activeCoord.y}
                      r="5.5"
                      fill="var(--bg-sheet)"
                      stroke="var(--ink)"
                      strokeWidth="2.6"
                    />
                  </g>
                )}

                {/* Subtle baseline ticks & full-height interactive hover/tap targets */}
                {coords.map((c) => {
                  const colW = plotW / Math.max(coords.length, 1);
                  return (
                    <g key={`hit-${c.pt.labelEn}`}>
                      <line
                        x1={c.x}
                        x2={c.x}
                        y1={plotBottom}
                        y2={plotBottom + 5}
                        stroke="var(--chart-grid)"
                        strokeWidth="1.5"
                      />
                      <rect
                        x={c.x - colW / 2}
                        y={plotTop - 8}
                        width={colW}
                        height={plotH + 22}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveIdx(c.index)}
                        onClick={() => setActiveIdx(c.index)}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Interactive Monthly X-Axis Labels */}
              <div
                className="mt-1 grid items-center gap-0.5 sm:gap-1"
                style={{
                  gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`,
                  paddingInlineStart: "16px",
                }}
              >
                {points.map((pt, idx) => {
                  const selected = idx === resolvedIdx;
                  return (
                    <button
                      key={`${periodIdx}-${pt.labelEn}`}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      style={{
                        color: selected ? "var(--ink)" : "var(--ink-muted)",
                      }}
                      className="cursor-pointer truncate py-1 text-center text-[10px] font-bold transition-colors sm:text-xs"
                    >
                      {isRtl ? pt.labelAr : pt.labelEn}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

        {/* 2. 3 Compact Pastel Squares Side-by-Side (Always 3 Columns, Zero Wasted Space) */}
        <div className="grid min-w-0 grid-cols-3 gap-2.5 sm:gap-3 xl:col-span-5 xl:col-start-8 xl:row-start-1">
          {/* Square 1: Lavender — Clients */}
          <div
            style={{
              backgroundColor: "var(--tile-lavender)",
              borderRadius: "20px",
            }}
            className="flex min-w-0 flex-col justify-between gap-3 p-3.5 sm:p-4"
          >
            <div className="flex items-center justify-between gap-1">
              <span style={{ color: "var(--tile-lavender-ink)" }} className="shrink-0">
                <ClientsOutlineIcon className="h-6 w-6 sm:h-7 sm:w-7" />
              </span>
              {hasHistory && (
                <span
                  dir="ltr"
                  style={{ color: "var(--positive)" }}
                  className="bidi-ltr tnum text-[11px] font-bold"
                >
                  +12%
                </span>
              )}
            </div>
            <div>
              <p className="tnum text-2xl font-extrabold leading-none text-[var(--ink)] sm:text-[28px]">
                {totalCustomers}
              </p>
              <p
                style={{ color: "var(--ink-secondary)" }}
                className="mt-1 truncate text-xs font-bold sm:text-[13px]"
              >
                {t.dashboard.tileCustomers}
              </p>
            </div>
          </div>

          {/* Square 2: Mint — Visits */}
          <div
            style={{
              backgroundColor: "var(--tile-mint)",
              borderRadius: "20px",
            }}
            className="flex min-w-0 flex-col justify-between gap-3 p-3.5 sm:p-4"
          >
            <div className="flex items-center justify-between gap-1">
              <span style={{ color: "var(--tile-mint-ink)" }} className="shrink-0">
                <WeeklyVisitsOutlineIcon className="h-6 w-6 sm:h-7 sm:w-7" />
              </span>
              {hasHistory && (
                <span
                  dir="ltr"
                  style={{ color: "var(--positive)" }}
                  className="bidi-ltr tnum text-[11px] font-bold"
                >
                  +18%
                </span>
              )}
            </div>
            <div>
              <p className="tnum text-2xl font-extrabold leading-none text-[var(--ink)] sm:text-[28px]">
                {totalVisits}
              </p>
              <p
                style={{ color: "var(--ink-secondary)" }}
                className="mt-1 truncate text-xs font-bold sm:text-[13px]"
              >
                {t.dashboard.tileVisits}
              </p>
            </div>
          </div>

          {/* Square 3: Buttercream — Gifts */}
          <div
            style={{
              backgroundColor: "var(--tile-cream)",
              borderRadius: "20px",
            }}
            className="flex min-w-0 flex-col justify-between gap-3 p-3.5 sm:p-4"
          >
            <div className="flex items-center justify-between gap-1">
              <span style={{ color: "var(--tile-cream-ink)" }} className="shrink-0">
                <GiftRewardOutlineIcon className="h-6 w-6 sm:h-7 sm:w-7" />
              </span>
              <span
                dir="ltr"
                style={{ color: "var(--ink-secondary)" }}
                className="bidi-ltr tnum text-[11px] font-bold"
              >
                {business.stampsRequired}/{business.stampsRequired}
              </span>
            </div>
            <div>
              <p className="tnum text-2xl font-extrabold leading-none text-[var(--ink)] sm:text-[28px]">
                {rewardsReady}
              </p>
              <p
                style={{ color: "var(--ink-secondary)" }}
                className="mt-1 truncate text-xs font-bold sm:text-[13px]"
              >
                {t.dashboard.tileRewards}
              </p>
            </div>
          </div>
        </div>

        {/* 3. Matte-Black Spotlight Action Card ("عميلك جاهز؟") */}
        <section
          style={{
            backgroundColor: "var(--dark-card-bg)",
            color: "var(--dark-card-ink)",
            borderRadius: "var(--radius-tile)",
          }}
          className="relative flex min-w-0 flex-col justify-between overflow-hidden p-5 sm:p-6 xl:col-span-5 xl:col-start-8 xl:row-start-2"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -end-4 -top-4 opacity-10"
          >
            <IndustryEmblem category={business.category} className="h-28 w-28" />
          </div>

          <div className="relative z-10">
            <h2 className="text-xl font-bold leading-snug sm:text-2xl">
              {t.dashboard.quickActionTitle}
            </h2>
            <p
              style={{ color: "var(--dark-card-muted)" }}
              className="mt-1.5 text-sm font-medium sm:text-base"
            >
              {shopName} · {business.stampsRequired} {t.card.visits} = {rewardTitle}
            </p>
          </div>

          <div className="relative z-10 mt-6 flex flex-wrap items-center gap-2.5">
            <Link
              href="/dashboard/stamp"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent-soft-ink)",
              }}
              className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-transform hover:scale-[1.02] active:scale-[0.98] sm:h-12 sm:px-6 sm:text-base"
            >
              <Sparkles className="h-4 w-4" />
              <span>{t.dashboard.quickActionCta}</span>
            </Link>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-white/12 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/20 sm:h-12 sm:px-5"
            >
              <QrCode className="h-4 w-4" />
              <span>{t.dashboard.printQrPoster}</span>
            </button>
          </div>
        </section>

        {/* 4. Customers Due for Reminder */}
        <section className="min-w-0 pt-2 xl:col-span-12">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-bold text-[var(--ink)]">{t.dashboard.dueForReminder}</h2>
            <Link
              href="/dashboard/reminders"
              style={{ color: "var(--ink-secondary)" }}
              className="text-sm font-bold hover:text-[var(--ink)]"
            >
              {t.dashboard.reminders}
            </Link>
          </div>

          <div className="divide-y divide-[var(--border)]">
            {dueCustomers.length === 0 ? (
              <p style={{ color: "var(--ink-muted)" }} className="py-10 text-center text-base">
                {isRtl ? "كل العملاء زاروك مؤخراً" : "All regulars visited recently"}
              </p>
            ) : (
              dueCustomers.map((cardItem) => {
                const cust = state.customers.find((c) => c.id === cardItem.customerId);
                if (!cust) return null;
                const displayName = isRtl
                  ? (cust.fullNameAr ?? cust.fullName ?? cust.phoneDisplay)
                  : (cust.fullName ?? cust.phoneDisplay);
                const initials = displayName.slice(0, 2);

                const statusLabel =
                  cardItem.reminderStatus === "sent"
                    ? t.dashboard.statusSent
                    : cardItem.reminderStatus === "muted"
                      ? t.dashboard.statusMuted
                      : t.dashboard.statusDue;

                const statusColors =
                  cardItem.reminderStatus === "sent"
                    ? { bg: "var(--positive-soft)", fg: "var(--positive)" }
                    : cardItem.reminderStatus === "muted"
                      ? { bg: "var(--bg-subtle)", fg: "var(--ink-muted)" }
                      : { bg: "var(--warning-soft)", fg: "var(--warning)" };

                return (
                  <div
                    key={cardItem.id}
                    className="flex items-center justify-between gap-4 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span
                        style={{
                          backgroundColor: "var(--bg-dock)",
                          color: "#FFFFFF",
                        }}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-sm font-bold"
                      >
                        {initials}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold text-[var(--ink)]">
                          {displayName}
                        </p>
                        <p style={{ color: "var(--ink-muted)" }} className="text-sm">
                          {t.dashboard.daysAgo.replace("{n}", String(cardItem.daysSinceLastVisit))}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <span className="tnum text-sm font-bold text-[var(--ink)]">
                        {isRtl
                          ? `${cardItem.currentStamps} من ${business.stampsRequired}`
                          : `${cardItem.currentStamps} / ${business.stampsRequired}`}
                      </span>
                      {cardItem.reminderStatus === "due" ? (
                        <WhatsAppReminderButton business={business} card={cardItem} customer={cust} compact />
                      ) : (
                        <span
                          style={{
                            backgroundColor: statusColors.bg,
                            color: statusColors.fg,
                          }}
                          className="rounded-full px-3 py-1 text-xs font-bold"
                        >
                          {statusLabel}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Counter QR Poster Modal */}
      <AnimatePresence>
        {showQrModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowQrModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t.dashboard.printQrPoster}
              onClick={(e) => e.stopPropagation()}
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
              transition={springs.snappy}
              style={{
                backgroundColor: "var(--bg-sheet)",
                borderRadius: "28px",
              }}
              className="relative w-full max-w-sm p-8 text-center shadow-2xl"
            >
              <button
                ref={qrCloseBtnRef}
                type="button"
                onClick={() => setShowQrModal(false)}
                aria-label="Close"
                className="no-print btn-secondary absolute end-4 top-4 h-10 w-10"
              >
                <X className="h-5 w-5" />
              </button>
              <h3 className="text-2xl font-bold text-[var(--ink)]">{shopName}</h3>
              <p style={{ color: "var(--ink-muted)" }} className="mt-1 text-base font-medium">
                {business.stampsRequired} {t.card.visits} = {rewardTitle}
              </p>
              <div className="mx-auto mt-6 inline-block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                <QrCodeSvg value={enrollmentUrl} size={196} label={`Join ${shopName} QR`} />
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print btn-primary mt-6 h-13 w-full text-base"
              >
                <Printer className="h-4 w-4" />
                <span>{isRtl ? "طباعة الكود" : "Print QR"}</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
