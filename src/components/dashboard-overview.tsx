"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Clock, Gift, History, Printer, QrCode, RefreshCw, Sparkles, UserPlus, Users, X } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { WhatsAppReminderButton } from "@/components/whatsapp-reminder-button";
import { describeGap, describeLateness, formatDayTime, formatMinuteOfDay } from "@/lib/time-format";
import { IndustryEmblem } from "./industry-icons";
import { QrCodeSvg } from "./qr-code";
import type { Business, CustomerProfile, DayNumbers, LoyaltyCardRecord, OverviewData } from "@/lib/types";

interface DashboardOverviewProps {
  business?: Business;
}

function customerLabel(cust: CustomerProfile, isRtl: boolean) {
  return isRtl ? (cust.fullNameAr ?? cust.fullName ?? cust.phoneDisplay) : (cust.fullName ?? cust.phoneDisplay);
}

export function DashboardOverview({ business: businessProp }: DashboardOverviewProps) {
  const state = useAppState();
  const reduced = useReducedMotion();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const t = getCopy(locale);
  const Forward = isRtl ? ArrowLeft : ArrowRight;

  const [showQrModal, setShowQrModal] = useState(false);
  const [showAllLate, setShowAllLate] = useState(false);
  const qrCloseBtnRef = useRef<HTMLButtonElement>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const { getOverview } = state;
  const load = useCallback(async () => {
    setLoading(true);
    const res = await getOverview();
    setFailed(res === null);
    if (res) setData(res);
    setLoading(false);
  }, [getOverview]);

  // Load once, then refresh every 2 minutes while the page is open
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    void loadRef.current();
    const timer = window.setInterval(() => void loadRef.current(), 120_000);
    return () => window.clearInterval(timer);
  }, [business.id, state.isOwnerAuthenticated]);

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

  const cardsById = new Map(state.cards.map((c) => [c.id, c]));
  const customersById = new Map(state.customers.map((c) => [c.id, c]));
  const pick = (cardId: string): { card: LoyaltyCardRecord; cust: CustomerProfile } | null => {
    const card = cardsById.get(cardId);
    const cust = card ? customersById.get(card.customerId) : undefined;
    return card && cust ? { card, cust } : null;
  };

  // All-time totals (server totals for live shops)
  const businessCards = state.cards.filter((c) => c.businessId === business.id);
  const totals = state.workspaceTotals;
  const totalCustomers = totals ? totals.clients : businessCards.length;
  const totalVisits = totals ? totals.visits : businessCards.reduce((sum, c) => sum + c.totalVisits, 0);
  const rewardsReady = totals ? totals.giftsReady : businessCards.reduce((sum, c) => sum + c.rewardsAvailable, 0);
  const awayCount = state.dueCardIds
    ? state.dueCardIds.length
    : businessCards.filter((c) => c.daysSinceLastVisit >= business.inactivityDays).length;

  const appOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://walaa-tau.vercel.app";
  const enrollmentUrl = `${appOrigin}/join/${business.slug}`;

  const todayLabel = new Date().toLocaleDateString(isRtl ? "ar-EG" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  });

  const tiles: { key: keyof DayNumbers; label: string; icon: React.ReactNode; bg: string; ink: string }[] = [
    { key: "visits", label: isRtl ? "زيارات" : "Visits", icon: <Users className="h-5 w-5" />, bg: "var(--tile-mint)", ink: "var(--tile-mint-ink)" },
    { key: "newClients", label: isRtl ? "عملاء جداد" : "New clients", icon: <UserPlus className="h-5 w-5" />, bg: "var(--tile-lavender)", ink: "var(--tile-lavender-ink)" },
    { key: "stamps", label: isRtl ? "أختام" : "Stamps", icon: <Sparkles className="h-5 w-5" />, bg: "var(--tile-sky)", ink: "var(--ink)" },
    { key: "gifts", label: isRtl ? "هدايا اتسلمت" : "Gifts given", icon: <Gift className="h-5 w-5" />, bg: "var(--tile-cream)", ink: "var(--tile-cream-ink)" },
  ];

  const late = (data?.late ?? []).map((l) => ({ ...l, ...pick(l.cardId) })).filter((l) => l.card && l.cust);
  const almost = (data?.almost ?? []).map((id) => pick(id)).filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <div className="space-y-6" data-testid="overview">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-[var(--ink)]">{t.dashboard.overview}</h1>
          <p style={{ color: "var(--ink-muted)" }} className="mt-1 text-sm font-semibold">
            {todayLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn-secondary h-10 px-4 text-sm"
          aria-label={isRtl ? "تحديث" : "Refresh"}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>{isRtl ? "تحديث" : "Refresh"}</span>
        </button>
      </div>

      {failed && !data && (
        <p role="alert" style={{ backgroundColor: "var(--warning-soft)", color: "var(--warning)" }} className="rounded-2xl px-4 py-3 text-sm font-bold">
          {isRtl ? "ماقدرناش نجيب أرقام النهارده — اتأكد من النت ودوس تحديث" : "Couldn't load today's numbers — check your connection and refresh"}
        </p>
      )}

      {/* ---------------- Today ---------------- */}
      <section aria-labelledby="today-title">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 id="today-title" className="text-xl font-bold text-[var(--ink)]">
            {isRtl ? "النهارده" : "Today"}
          </h2>
          <span style={{ color: "var(--ink-muted)" }} className="text-xs font-semibold">
            {isRtl ? "مقارنة بنفس اليوم الأسبوع اللي فات لحد نفس الساعة" : "vs. the same day last week, up to this time"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="today-tiles">
          {tiles.map((tile) => {
            const now = data?.today[tile.key] ?? 0;
            const before = data?.lastWeek[tile.key] ?? 0;
            const diff = now - before;
            const diffColor = diff > 0 ? "var(--positive)" : diff < 0 ? "var(--danger)" : "var(--ink-muted)";
            return (
              <div
                key={tile.key}
                style={{ backgroundColor: tile.bg, borderRadius: "20px" }}
                className="flex min-w-0 flex-col gap-3 p-4"
                data-testid={`today-${tile.key}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: tile.ink }}>{tile.icon}</span>
                  {data && (
                    <span dir="ltr" style={{ color: diffColor }} className="bidi-ltr tnum text-xs font-bold">
                      {diff > 0 ? `+${diff}` : diff < 0 ? `−${Math.abs(diff)}` : "="}
                    </span>
                  )}
                </div>
                <div>
                  <p className="tnum text-3xl font-extrabold leading-none text-[var(--ink)]">
                    {data ? now : "–"}
                  </p>
                  <p style={{ color: "var(--ink-secondary)" }} className="mt-1 truncate text-sm font-bold">
                    {tile.label}
                  </p>
                  <p style={{ color: "var(--ink-muted)" }} className="mt-0.5 truncate text-xs font-semibold">
                    {isRtl ? `الأسبوع اللي فات: ${before}` : `Last week: ${before}`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-12">
        {/* ---------------- Late regulars ---------------- */}
        <section className="min-w-0 xl:col-span-7" aria-labelledby="late-title" data-testid="late-list">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 id="late-title" className="flex items-center gap-2 text-xl font-bold text-[var(--ink)]">
              <Clock className="h-5 w-5" />
              {isRtl ? "مين اتأخر عن ميعاده" : "Late for their usual visit"}
              <span style={{ color: "var(--ink-muted)" }} className="tnum text-sm">({late.length})</span>
            </h2>
          </div>
          <p style={{ color: "var(--ink-muted)" }} className="mb-3 text-xs font-medium leading-relaxed">
            {isRtl
              ? "عملاء منتظمين فاتهم ميعادهم المعتاد بأكتر من نص ساعة. بنعرف ميعاد كل عميل بعد ٣ زيارات منتظمة."
              : "Regulars who missed their usual time by 30+ minutes. We learn a client's routine after 3 steady visits."}
          </p>

          <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="divide-y divide-[var(--border)] px-4">
            {late.length === 0 ? (
              <p style={{ color: "var(--ink-muted)" }} className="py-10 text-center text-sm font-semibold">
                {data && data.regulars > 0
                  ? isRtl
                    ? `كل العملاء المنتظمين (${data.regulars}) جم في ميعادهم 👌`
                    : `All ${data.regulars} regulars are on time 👌`
                  : isRtl
                    ? "لسه مفيش عملاء ليهم ميعاد ثابت. هيظهروا هنا بعد كام زيارة."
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
                          {isRtl ? `بييجي ${habit}` : `Comes ${habit}`}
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

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link href="/dashboard/reminders" className="btn-secondary h-10 px-4 text-sm">
              <span>
                {isRtl ? `غايبين من أكتر من ${business.inactivityDays} يوم: ${awayCount}` : `Away ${business.inactivityDays}+ days: ${awayCount}`}
              </span>
              <Forward className="h-4 w-4" />
            </Link>
            <Link href="/dashboard/reminders#activity" className="btn-secondary h-10 px-4 text-sm" data-testid="open-activity">
              <History className="h-4 w-4" />
              <span>{isRtl ? "سجل النشاط" : "Activity log"}</span>
            </Link>
          </div>
        </section>

        <div className="min-w-0 space-y-6 xl:col-span-5">
          {/* ---------------- Quick action ---------------- */}
          <section
            style={{ backgroundColor: "var(--dark-card-bg)", color: "var(--dark-card-ink)", borderRadius: "var(--radius-tile)" }}
            className="relative overflow-hidden p-5 sm:p-6"
          >
            <div aria-hidden="true" className="pointer-events-none absolute -end-4 -top-4 opacity-10">
              <IndustryEmblem category={business.category} className="h-28 w-28" />
            </div>
            <div className="relative z-10">
              <h2 className="text-xl font-bold leading-snug sm:text-2xl">{t.dashboard.quickActionTitle}</h2>
              <p style={{ color: "var(--dark-card-muted)" }} className="mt-1.5 text-sm font-medium">
                {shopName} · {business.stampsRequired} {t.card.visits} = {rewardTitle}
              </p>
            </div>
            <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5">
              <Link
                href="/dashboard/stamp"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-soft-ink)" }}
                className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-transform hover:scale-[1.02] active:scale-[0.98]"
              >
                <Sparkles className="h-4 w-4" />
                <span>{t.dashboard.quickActionCta}</span>
              </Link>
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-white/12 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/20"
              >
                <QrCode className="h-4 w-4" />
                <span>{t.dashboard.printQrPoster}</span>
              </button>
            </div>
            <div className="relative z-10 mt-5 grid grid-cols-3 gap-2 border-t border-white/10 pt-4 text-center" data-testid="all-time">
              {[
                { n: totalCustomers, label: isRtl ? "كل العملاء" : "All clients" },
                { n: totalVisits, label: isRtl ? "كل الزيارات" : "All visits" },
                { n: rewardsReady, label: isRtl ? "هدايا مستنية" : "Gifts waiting" },
              ].map((x) => (
                <div key={x.label}>
                  <p className="tnum text-xl font-extrabold">{x.n}</p>
                  <p style={{ color: "var(--dark-card-muted)" }} className="text-[11px] font-semibold">{x.label}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ---------------- One stamp away ---------------- */}
          <section aria-labelledby="almost-title" data-testid="almost-list">
            <h2 id="almost-title" className="mb-1 flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
              <Gift className="h-5 w-5" />
              {isRtl ? "فاضله ختم على الهدية" : "One stamp from a gift"}
              <span style={{ color: "var(--ink-muted)" }} className="tnum text-sm">({almost.length})</span>
            </h2>
            <p style={{ color: "var(--ink-muted)" }} className="mb-3 text-xs font-medium">
              {isRtl ? "فكّرهم إن الزيارة الجاية عليها هدية." : "Remind them their next visit earns a gift."}
            </p>
            <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="divide-y divide-[var(--border)] px-4">
              {almost.length === 0 ? (
                <p style={{ color: "var(--ink-muted)" }} className="py-8 text-center text-sm font-semibold">
                  {isRtl ? "مفيش حد قريب من الهدية دلوقتي" : "Nobody is one stamp away right now"}
                </p>
              ) : (
                almost.slice(0, 8).map(({ card, cust }) => {
                  const name = customerLabel(cust, isRtl);
                  return (
                    <div key={card.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[var(--ink)]">{name}</p>
                        <p style={{ color: "var(--ink-muted)" }} className="tnum text-xs font-semibold">
                          {isRtl ? `${card.currentStamps} من ${business.stampsRequired}` : `${card.currentStamps} / ${business.stampsRequired}`}
                        </p>
                      </div>
                      <WhatsAppReminderButton business={business} card={card} customer={cust} compact />
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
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
              style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "28px" }}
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
              <button type="button" onClick={() => window.print()} className="no-print btn-primary mt-6 h-13 w-full text-base">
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
