"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Gift, QrCode, RefreshCw, ScanLine, Search, UserPlus } from "lucide-react";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { IndustryEmblem, IndustryStampSeal } from "./industry-icons";
import { QrCodeSvg } from "./qr-code";
import { CustomerScanner } from "./customer-scanner";
import { ServicePicker, picksStamps, picksToList, type PickMap } from "./service-picker";
import { generateOpaqueQrToken } from "@/lib/domain";
import { affordableGifts, nextGift } from "@/lib/catalog";
import type { Business } from "@/lib/types";

interface StaffViewProps {
  business?: Business;
  embedded?: boolean;
}

const ROTATION_SECONDS = 45;

/**
 * Zero-PIN Instant Owner Stamp Counter.
 * Mode A: Live 45-second single-use HTTPS QR (creates real DB token when Supabase is connected).
 * Mode B: Quick Phone Lookup (+1 Stamp & Redeem Reward directly in 2 taps).
 */
export function StaffView({ business: businessProp, embedded = false }: StaffViewProps) {
  const state = useAppState();
  const canStamp = state.can("stamp");
  const canRedeem = state.can("redeem");
  const canAddClient = state.can("add_customers") && state.can("view_customers");
  const reduced = useReducedMotion();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const t = getCopy(locale);

  const serviceMode = business.stampMode === "service";
  const services = business.menu ?? [];
  // What the customer at the counter had (phone mode) and what the live QR is worth
  const [picks, setPicks] = useState<PickMap>({});
  const [qrPicks, setQrPicks] = useState<PickMap>({});
  const qrPicksKey = JSON.stringify(picksToList(qrPicks));
  const qrStamps = picksStamps(services, qrPicks);
  const pickedStamps = picksStamps(services, picks);
  const [giftBusy, setGiftBusy] = useState<string | null>(null);

  const [counterMode, setCounterMode] = useState<"dynamic-qr" | "phone">(
    canStamp ? "dynamic-qr" : "phone",
  );
  const [rotatingToken, setRotatingToken] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(ROTATION_SECONDS);
  const [tokenLoading, setTokenLoading] = useState<boolean>(false);
  const [tokenError, setTokenError] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCardId, setSelectedCardId] = useState<string | null>(
    state.cards.find((c) => c.businessId === business.id)?.id ?? null,
  );
  const [recentlyStampedCardId, setRecentlyStampedCardId] = useState<string | null>(null);
  const [cooldownPrompt, setCooldownPrompt] = useState(false);
  // Card opened by scanning/typing the customer's code (for the activity log)
  const [scannedCardId, setScannedCardId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  // Big shops: search the server instead of the loaded page of clients
  const [remoteMatchIds, setRemoteMatchIds] = useState<string[] | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const mintLiveToken = useCallback(async () => {
    setTokenLoading(true);
    try {
      if (serviceMode && qrStamps < 1) {
        // Stamps per service: the code is worth what the customer had, so pick first
        setRotatingToken("");
        setTokenError(false);
        setSecondsLeft(ROTATION_SECONDS);
        return;
      }
      if (isSupabaseConfigured()) {
        // Live mode: never show a code the database doesn't know — customers would scan it for nothing
        const sb = getBrowserSupabase();
        const { data, error } =
          sb && state.isOwnerAuthenticated
            ? await sb.rpc(
                "owner_create_stamp_token",
                serviceMode ? { p_services: JSON.parse(qrPicksKey) } : {},
              )
            : { data: null, error: true };
        if (!error && data && data.ok && data.token) {
          setRotatingToken(String(data.token));
          setTokenError(false);
        } else {
          setRotatingToken("");
          setTokenError(true);
        }
        setSecondsLeft(ROTATION_SECONDS);
        return;
      }
      setRotatingToken(generateOpaqueQrToken());
      setTokenError(false);
      setSecondsLeft(ROTATION_SECONDS);
    } finally {
      setTokenLoading(false);
    }
  }, [state.isOwnerAuthenticated, serviceMode, qrStamps, qrPicksKey]);

  // Mint real live single-use token & refresh automatically every 45s
  useEffect(() => {
    if (counterMode !== "dynamic-qr") return;
    void mintLiveToken();
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void mintLiveToken();
          return ROTATION_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [counterMode, mintLiveToken]);

  const cardsRef = useRef(state.cards);
  cardsRef.current = state.cards;

  // Watch the live code: as soon as a customer uses it, show who got stamped and rotate to a fresh one
  const applyCardUpdate = state.applyCardUpdate;
  useEffect(() => {
    if (counterMode !== "dynamic-qr" || !rotatingToken || !isSupabaseConfigured() || !state.isOwnerAuthenticated) return;
    const sb = getBrowserSupabase();
    if (!sb) return;
    let stopped = false;
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || stopped || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const { data } = await sb.rpc("owner_get_stamp_token_status", { p_token: rotatingToken });
        if (stopped || !data?.ok || !data.used) return;
        stopped = true;
        if (data.cardId) {
          const claimedId = String(data.cardId);
          setSelectedCardId(claimedId);
          // A brand-new client who just joined via the QR isn't in the list yet
          if (!cardsRef.current.some((c) => c.id === claimedId)) void state.syncFromSupabase();
          applyCardUpdate(claimedId, {
            currentStamps: Number(data.currentStamps ?? 0),
            rewardsAvailable: Number(data.rewardsAvailable ?? 0),
            daysSinceLastVisit: 0,
            lastVisitAt: new Date().toISOString(),
          });
        }
        const who = String(data.customerName ?? "");
        if (serviceMode) {
          showToast(isRtl ? `✓ +${qrStamps} ختم — ${who}` : `✓ +${qrStamps} stamps — ${who}`);
          // Next customer picks their own services
          setQrPicks({});
          return;
        }
        const unlocked = Number(data.currentStamps ?? 0) === 0 && Number(data.rewardsAvailable ?? 0) > 0;
        showToast(
          isRtl
            ? `${unlocked ? "🎁 مكافأة جاهزة" : "✓ تم الختم"} — ${who}`
            : `${unlocked ? "🎁 Reward ready" : "✓ Stamped"} — ${who}`,
        );
        void mintLiveToken();
      } finally {
        busy = false;
      }
    }, 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counterMode, rotatingToken, state.isOwnerAuthenticated, applyCardUpdate, mintLiveToken, showToast, isRtl, serviceMode, qrStamps]);

  const shopName = isRtl ? business.nameAr : business.name;
  const rewardTitle = isRtl ? business.rewardTitleAr : business.rewardTitle;

  const appOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://walaa-tau.vercel.app";

  const liveQrUrl = rotatingToken
    ? `${appOrigin}/card/${business.slug}?claim=${rotatingToken}`
    : `${appOrigin}/join/${business.slug}`;

  const businessCards = useMemo(
    () => state.cards.filter((c) => c.businessId === business.id),
    [state.cards, business.id],
  );

  const searchCards = state.searchCards;
  useEffect(() => {
    const q = searchQuery.trim();
    if (!state.cardsPaged || !q) {
      setRemoteMatchIds(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchCards(q, 0).then((res) => {
        if (!cancelled && res) setRemoteMatchIds(res.ids);
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, state.cardsPaged, searchCards]);

  const matchingCards = useMemo(() => {
    if (remoteMatchIds) {
      const byId = new Map(businessCards.map((c) => [c.id, c]));
      return remoteMatchIds.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
    }
    const q = searchQuery
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/\s+/g, "")
      .toLowerCase();
    return businessCards.filter((card) => {
      if (!q) return true;
      const cust = state.customers.find((c) => c.id === card.customerId);
      if (!cust) return false;
      return (
        (card.stampCode ?? "").toLowerCase() === q.replace(/-/g, "") ||
        cust.phoneE164.includes(q) ||
        cust.phoneDisplay.replace(/\s+/g, "").includes(q) ||
        (cust.fullName?.toLowerCase().includes(q) ?? false) ||
        (cust.fullNameAr?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [businessCards, searchQuery, state.customers, remoteMatchIds]);

  const selectedCard =
    businessCards.find((c) => c.id === selectedCardId) ?? businessCards[0] ?? null;
  const selectedCustomer = selectedCard
    ? state.customers.find((c) => c.id === selectedCard.customerId) ?? null
    : null;

  const handleAddStamp = (overrideCooldown = false) => {
    if (!selectedCard) return;
    if (recentlyStampedCardId === selectedCard.id && !overrideCooldown) {
      setCooldownPrompt(true);
      return;
    }

    if (serviceMode && pickedStamps < 1) {
      showToast(isRtl ? "اختار الخدمات اللي العميل خدها" : "Pick the services first");
      return;
    }
    const res = state.issueStampDemo({
      cardId: selectedCard.id,
      source: scannedCardId === selectedCard.id ? "staff_scan" : "phone",
      services: serviceMode ? picksToList(picks) : undefined,
    });
    if (res.ok) {
      setCooldownPrompt(false);
      setRecentlyStampedCardId(selectedCard.id);
      if (serviceMode) {
        setPicks({});
        showToast(
          res.gift
            ? isRtl
              ? `🎁 +${res.delta} ختم — يقدر ياخد ${res.gift}`
              : `🎁 +${res.delta} stamps — ${res.gift} unlocked`
            : isRtl
              ? `✓ +${res.delta} ختم`
              : `✓ +${res.delta} stamp${res.delta === 1 ? "" : "s"}`,
        );
      } else {
        showToast(res.rewardUnlocked ? t.staff.rewardUnlockedToast : t.staff.stampAdded);
      }
    }
  };

  const handleGiveGift = async (giftId: string, title: string) => {
    if (!selectedCard || giftBusy) return;
    setGiftBusy(giftId);
    try {
      const res = await state.redeemGift({ cardId: selectedCard.id, giftId });
      if (res.ok) showToast(isRtl ? `🎁 اتسلّمت: ${title}` : `🎁 Given: ${title}`);
      else
        showToast(
          res.code === "NOT_ENOUGH_STAMPS"
            ? isRtl
              ? "الأختام مش كفاية"
              : "Not enough stamps"
            : isRtl
              ? "ماقدرناش نسلّم الهدية، جرّب تاني"
              : "Couldn't give the gift, try again",
        );
    } finally {
      setGiftBusy(null);
    }
  };

  const balanceLabel = (n: number) =>
    serviceMode
      ? isRtl
        ? `${n} ختم`
        : `${n} stamp${n === 1 ? "" : "s"}`
      : isRtl
        ? `${n} من ${business.stampsRequired}`
        : `${n} / ${business.stampsRequired}`;

  const renderBalance = (cardId: string, balance: number) => {
    const ready = affordableGifts(business.gifts, balance);
    const upcoming = nextGift(business.gifts, balance);
    return (
      <div className="mt-6" key={`${cardId}-bal`}>
        <div className="flex items-baseline gap-2">
          <span className="tnum text-5xl font-extrabold leading-none" data-testid="staff-balance">
            {balance}
          </span>
          <span style={{ color: "var(--dark-card-muted)" }} className="text-sm font-semibold">
            {isRtl ? "ختم في الرصيد" : "stamps in balance"}
          </span>
        </div>
        {upcoming && (
          <p style={{ color: "var(--dark-card-muted)" }} className="mt-2 text-sm font-semibold">
            {isRtl
              ? `باقي ${upcoming.cost - balance} على ${upcoming.title}`
              : `${upcoming.cost - balance} more for ${upcoming.title}`}
          </p>
        )}
        {canRedeem && ready.length > 0 && (
          <div className="mt-4 space-y-2" data-testid="gift-list">
            {ready.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/8 px-4 py-2.5">
                <span className="min-w-0 truncate text-sm font-bold">
                  🎁 {g.title}{" "}
                  <span style={{ color: "var(--dark-card-muted)" }} className="tnum font-semibold">
                    · {g.cost}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={giftBusy !== null}
                  onClick={() => void handleGiveGift(g.id, g.title)}
                  className="h-9 shrink-0 cursor-pointer rounded-full bg-emerald-500 px-4 text-sm font-bold text-white disabled:opacity-60"
                >
                  {isRtl ? "سلّم" : "Give"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const handleScannedCode = async (code: string) => {
    setScanBusy(true);
    setScanError(null);
    try {
      const res = await state.findCardByCode(code);
      if (!res.ok) {
        setScanError(
          res.code === "OTHER_SHOP"
            ? isRtl
              ? "الكارت ده تبع محل تاني"
              : "This card belongs to another shop"
            : res.code === "NETWORK"
              ? isRtl
                ? "مشكلة في الاتصال، جرّب تاني"
                : "Connection problem, try again"
              : isRtl
                ? "مفيش كارت بالكود ده"
                : "No card with this code",
        );
        return;
      }
      setScannerOpen(false);
      setSearchQuery("");
      setCounterMode("phone");
      setSelectedCardId(res.cardId);
      setScannedCardId(res.cardId);
      // Already stamped within the cooldown: warn, staff can still confirm +1
      setRecentlyStampedCardId(res.stampedRecently ? res.cardId : null);
      setCooldownPrompt(res.stampedRecently);
    } finally {
      setScanBusy(false);
    }
  };

  const openScanner = () => {
    setScanError(null);
    setScannerOpen(true);
  };

  const handleRedeem = () => {
    if (!selectedCard || selectedCard.rewardsAvailable < 1) return;
    const res = state.redeemRewardDemo({
      cardId: selectedCard.id,
    });
    if (res.ok) {
      showToast(t.staff.rewardRedeemedToast);
    }
  };

  return (
    <div
      className={cn(
        "mx-auto w-full",
        embedded ? "py-0" : "max-w-5xl px-4 py-6 sm:px-6 sm:py-10",
      )}
    >
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.gentle}
        style={
          embedded
            ? undefined
            : {
                backgroundColor: "var(--bg-sheet)",
                borderRadius: "var(--radius-sheet)",
                boxShadow: "var(--shadow-sheet)",
              }
        }
        className={embedded ? "" : "p-5 sm:p-7"}
      >
        {/* Header + Counter Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {embedded ? (
            <h1 className="text-3xl font-bold text-[var(--ink)]">{t.screens.staff}</h1>
          ) : (
            <div className="flex items-center gap-3">
              <span
                style={{
                  backgroundColor: "var(--bg-dock)",
                  color: "var(--dock-logo-bg)",
                }}
                className="flex h-11 w-11 items-center justify-center rounded-2xl"
              >
                <IndustryEmblem category={business.category} className="h-5 w-5" />
              </span>
              <h1 className="text-xl font-bold text-[var(--ink)]">{shopName}</h1>
            </div>
          )}

          {/* Morphing Counter Mode Toggle: Live 45s QR vs Phone Lookup */}
          <div
            style={{ backgroundColor: "var(--bg-subtle)" }}
            className="inline-flex items-center rounded-full p-1"
          >
            {canStamp && (
            <button
              type="button"
              onClick={() => setCounterMode("dynamic-qr")}
              style={{
                color: counterMode === "dynamic-qr" ? "#FFFFFF" : "var(--ink-muted)",
              }}
              className="relative flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-bold"
            >
              {counterMode === "dynamic-qr" && (
                <motion.span
                  layoutId="staff-mode-pill"
                  transition={springs.pill}
                  style={{ backgroundColor: "var(--bg-dock)" }}
                  className="absolute inset-0 rounded-full"
                />
              )}
              <QrCode className="relative z-10 h-4 w-4" />
              <span className="relative z-10">{isRtl ? "كود فوري" : "Live QR"}</span>
            </button>
            )}

            <button
              type="button"
              onClick={() => setCounterMode("phone")}
              style={{
                color: counterMode === "phone" ? "#FFFFFF" : "var(--ink-muted)",
              }}
              className="relative flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-bold"
            >
              {counterMode === "phone" && (
                <motion.span
                  layoutId="staff-mode-pill"
                  transition={springs.pill}
                  style={{ backgroundColor: "var(--bg-dock)" }}
                  className="absolute inset-0 rounded-full"
                />
              )}
              <Search className="relative z-10 h-4 w-4" />
              <span className="relative z-10">{isRtl ? "بالرقم" : "By Phone"}</span>
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {counterMode === "dynamic-qr" ? (
            /* MODE A: REAL 45-SECOND SINGLE-USE LIVE COUNTER QR */
            <motion.div
              key="mode-dynamic-qr"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={springs.gentle}
              className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-center"
            >
              <div
                style={{
                  backgroundColor: "var(--tile-sky)",
                  borderRadius: "24px",
                }}
                className="flex flex-col items-center p-7 text-center lg:col-span-6"
              >
                {serviceMode && (
                  <div className="mb-5 w-full text-start">
                    <p className="mb-2 text-sm font-bold text-[var(--ink)]">
                      {isRtl ? "العميل خد إيه؟" : "What did the customer have?"}
                    </p>
                    <ServicePicker services={services} picks={qrPicks} onChange={setQrPicks} locale={locale} />
                  </div>
                )}
                {serviceMode && qrStamps < 1 ? (
                  <div
                    style={{ backgroundColor: "var(--bg-sheet)", color: "var(--ink-secondary)" }}
                    className="flex h-[242px] w-[242px] items-center justify-center rounded-3xl p-6 text-sm font-bold leading-relaxed"
                  >
                    {isRtl ? "اختار الخدمات والكود هيظهر هنا" : "Pick the services and the code appears here"}
                  </div>
                ) : tokenError ? (
                  <div
                    role="alert"
                    style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
                    className="flex h-[242px] w-[242px] flex-col items-center justify-center gap-3 rounded-3xl p-5 text-sm font-bold leading-relaxed"
                  >
                    <span>
                      {isRtl
                        ? "ماقدرناش نطلع كود جديد. اتأكد من النت أو من تفعيل الاشتراك."
                        : "Couldn't create a code. Check your connection or subscription."}
                    </span>
                    <button type="button" onClick={() => void mintLiveToken()} className="btn-primary h-10 px-4 text-sm">
                      {isRtl ? "حاول تاني" : "Try again"}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                    <QrCodeSvg
                      value={liveQrUrl}
                      size={210}
                      label="Single-use live stamp QR"
                    />
                  </div>
                )}

                {/* Live Anti-Fraud Countdown Bar */}
                <div className="mt-5 w-full max-w-[240px]">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--ink-secondary)]">
                    <span>
                      {isRtl ? "كود لمرة واحدة · يتجدد تلقائياً" : "Single-use · Auto-refreshes"}
                    </span>
                    <span className="tnum">{secondsLeft}s</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                    <div
                      style={{
                        width: `${(secondsLeft / ROTATION_SECONDS) * 100}%`,
                        backgroundColor: "var(--bg-dock)",
                      }}
                      className="h-full rounded-full transition-all duration-1000 ease-linear"
                    />
                  </div>
                </div>

                <p style={{ color: "var(--ink-secondary)" }} className="mt-4 max-w-xs text-xs font-semibold leading-relaxed">
                  {serviceMode
                    ? isRtl
                      ? `الكود ده بـ ${qrStamps} ختم — العميل يمسحه بكاميرا موبايله`
                      : `This code is worth ${qrStamps} stamps — the customer scans it with their camera`
                    : isRtl
                      ? "العميل يمسح الكود بكاميرا موبايله للحصول على ختم الزيارة فوراً"
                      : "Customer scans with their phone camera to claim 1 stamp immediately"}
                </p>

                <div className="mt-4 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCounterMode("phone")}
                    className="btn-primary h-11 px-5 text-sm"
                  >
                    <Search className="h-4 w-4" />
                    <span>{isRtl ? "ختم برقم الموبايل" : "Stamp by phone"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={openScanner}
                    data-testid="open-scanner"
                    style={{ backgroundColor: "var(--bg-sheet)" }}
                    className="flex h-11 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm font-bold text-[var(--ink)] shadow-xs"
                  >
                    <ScanLine className="h-4 w-4" />
                    <span>{isRtl ? "امسح كارت العميل" : "Scan customer"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Refresh QR"
                    disabled={tokenLoading}
                    onClick={() => void mintLiveToken()}
                    style={{ backgroundColor: "var(--bg-sheet)" }}
                    className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[var(--ink)] shadow-xs"
                  >
                    <RefreshCw className={`h-4 w-4 ${tokenLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </div>

              {/* Right Matte-Black Live Status Card */}
              {selectedCard && selectedCustomer ? (
                <div
                  style={{
                    backgroundColor: "var(--dark-card-bg)",
                    color: "var(--dark-card-ink)",
                    borderRadius: "24px",
                  }}
                  className="p-6 sm:p-7 lg:col-span-6"
                >
                  <p style={{ color: "var(--dark-card-muted)" }} className="text-sm font-semibold">
                    {isRtl ? "آخر عميل نشط" : "Latest active customer"}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold">
                    {isRtl
                      ? (selectedCustomer.fullNameAr ??
                          selectedCustomer.fullName ??
                          selectedCustomer.phoneDisplay)
                      : (selectedCustomer.fullName ?? selectedCustomer.phoneDisplay)}
                  </h2>

                  {serviceMode ? renderBalance(selectedCard.id, selectedCard.currentStamps) : <div className="mt-6 flex items-center justify-between gap-2.5">
                    {Array.from({ length: business.stampsRequired }, (_, idx) => {
                      const filled = idx < selectedCard.currentStamps;
                      return (
                        <motion.div
                          key={`${selectedCard.id}-dyn-${idx}-${filled}`}
                          initial={filled && !reduced ? { scale: 0.72 } : false}
                          animate={{ scale: 1 }}
                          transition={springs.bouncy}
                          style={{
                            backgroundColor: filled
                              ? "var(--accent-soft)"
                              : "rgba(255,255,255,0.06)",
                            borderColor: filled
                              ? "var(--accent-soft)"
                              : "rgba(255,255,255,0.28)",
                            color: filled
                              ? "var(--accent-soft-ink)"
                              : "rgba(255,255,255,0.75)",
                          }}
                          className={cn(
                            "flex aspect-square flex-1 max-w-[54px] items-center justify-center rounded-full border-2 text-base font-bold",
                            !filled && "border-dashed",
                          )}
                        >
                          {filled ? (
                            <IndustryStampSeal category={business.category} className="h-5 w-5" />
                          ) : (
                            idx + 1
                          )}
                        </motion.div>
                      );
                    })}
                  </div>}

                  {toastMsg && (
                    <motion.div
                      role="status"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-5 rounded-2xl bg-emerald-500/20 px-4 py-3 text-center text-base font-bold text-emerald-300"
                    >
                      {toastMsg}
                    </motion.div>
                  )}

                  {canRedeem && selectedCard.rewardsAvailable > 0 && (
                    <button
                      type="button"
                      onClick={handleRedeem}
                      className="mt-6 flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-emerald-500 text-base font-bold text-white"
                    >
                      <Gift className="h-5 w-5" />
                      <span>
                        {t.staff.redeemReward} · {rewardTitle} (×{selectedCard.rewardsAvailable})
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    backgroundColor: "var(--dark-card-bg)",
                    color: "var(--dark-card-ink)",
                    borderRadius: "24px",
                  }}
                  className="flex flex-col justify-between p-6 sm:p-7 lg:col-span-6"
                >
                  <div>
                    <h2 className="text-2xl font-bold">
                      {isRtl ? "جاهز لأول عميل!" : "Ready for your first client!"}
                    </h2>
                    <p
                      style={{ color: "var(--dark-card-muted)" }}
                      className="mt-2 text-sm leading-relaxed"
                    >
                      {isRtl
                        ? "اطلب من العميل مسح الكود الفوري بجوارك، أو أضفه يدوياً برقم الموبايل في ثانيتين."
                        : "Have your customer scan the live QR beside you, or add them manually by phone number."}
                    </p>
                  </div>
                  {canAddClient && <Link
                    href="/dashboard/customers?add=1"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent-soft-ink)",
                    }}
                    className="mt-6 inline-flex h-12 w-fit items-center gap-2 rounded-full px-5 text-sm font-bold"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>{isRtl ? "إضافة عميل يدوياً" : "Add client manually"}</span>
                  </Link>}
                </div>
              )}
            </motion.div>
          ) : (
            /* MODE B: QUICK PHONE LOOKUP + 1-TAP STAMP */
            <motion.div
              key="mode-phone"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={springs.gentle}
              className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start"
            >
              <div className="lg:col-span-6">
                <div className="flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink-muted)]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.staff.searchPlaceholder}
                      className="field-input h-14 w-full pe-4 ps-12 text-base font-medium"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={openScanner}
                    aria-label={isRtl ? "امسح كارت العميل" : "Scan customer"}
                    title={isRtl ? "امسح كارت العميل" : "Scan customer"}
                    data-testid="open-scanner-phone"
                    className="btn-primary h-14 w-14 shrink-0"
                  >
                    <ScanLine className="h-5 w-5" />
                  </button>
                </div>

                <div className="mt-4 space-y-1.5">
                  {matchingCards.length === 0 ? (
                    <div className="py-10 text-center">
                      <p style={{ color: "var(--ink-muted)" }} className="text-base">
                        {businessCards.length === 0
                          ? isRtl
                            ? "لا يوجد عملاء بعد"
                            : "No clients yet"
                          : t.staff.noMatches}
                      </p>
                      {canAddClient && <Link
                        href="/dashboard/customers?add=1"
                        className="btn-primary mt-4 inline-flex h-11 px-5 text-sm"
                      >
                        <UserPlus className="h-4 w-4" />
                        <span>{isRtl ? "إضافة عميل جديد" : "Add new client"}</span>
                      </Link>}
                    </div>
                  ) : (
                    matchingCards.map((cardItem) => {
                      const cust = state.customers.find((c) => c.id === cardItem.customerId);
                      if (!cust) return null;
                      const active = selectedCard?.id === cardItem.id;
                      const displayName = isRtl
                        ? (cust.fullNameAr ?? cust.fullName ?? cust.phoneDisplay)
                        : (cust.fullName ?? cust.phoneDisplay);
                      return (
                        <button
                          key={cardItem.id}
                          type="button"
                          onClick={() => {
                            setSelectedCardId(cardItem.id);
                            setCooldownPrompt(false);
                          }}
                          style={{
                            backgroundColor: active ? "var(--tile-sky)" : "transparent",
                          }}
                          className="flex h-16 w-full cursor-pointer items-center justify-between rounded-2xl px-3.5 text-start transition-colors hover:bg-[var(--bg-subtle)]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              style={{
                                backgroundColor: active ? "var(--bg-dock)" : "var(--bg-subtle)",
                                color: active ? "#FFFFFF" : "var(--ink)",
                              }}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold"
                            >
                              {displayName.slice(0, 2)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-base font-bold text-[var(--ink)]">
                                {displayName}
                              </p>
                              <p
                                dir="ltr"
                                style={{ color: "var(--ink-muted)" }}
                                className="bidi-ltr tnum inline-block text-sm"
                              >
                                {cust.phoneDisplay}
                              </p>
                            </div>
                          </div>

                          <span
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--ink)",
                            }}
                            className="tnum shrink-0 rounded-full px-3 py-1 text-sm font-bold shadow-xs"
                          >
                            {balanceLabel(cardItem.currentStamps)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {selectedCard && selectedCustomer && (
                <div
                  style={{
                    backgroundColor: "var(--dark-card-bg)",
                    color: "var(--dark-card-ink)",
                    borderRadius: "24px",
                  }}
                  className="p-6 sm:p-7 lg:col-span-6"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-bold">
                        {isRtl
                          ? (selectedCustomer.fullNameAr ??
                              selectedCustomer.fullName ??
                              selectedCustomer.phoneDisplay)
                          : (selectedCustomer.fullName ?? selectedCustomer.phoneDisplay)}
                      </h2>
                      <p
                        dir="ltr"
                        style={{ color: "var(--dark-card-muted)" }}
                        className="bidi-ltr tnum mt-1 inline-block text-base"
                      >
                        {selectedCustomer.phoneDisplay}
                      </p>
                    </div>
                    <span className="tnum rounded-full bg-white/12 px-3.5 py-1.5 text-sm font-bold">
                      {balanceLabel(selectedCard.currentStamps)}
                    </span>
                  </div>

                  {serviceMode ? renderBalance(selectedCard.id, selectedCard.currentStamps) : <div className="mt-7 flex items-center justify-between gap-2.5">
                    {Array.from({ length: business.stampsRequired }, (_, idx) => {
                      const filled = idx < selectedCard.currentStamps;
                      return (
                        <motion.div
                          key={`${selectedCard.id}-${idx}-${filled}`}
                          initial={filled && !reduced ? { scale: 0.72 } : false}
                          animate={{ scale: 1 }}
                          transition={springs.bouncy}
                          style={{
                            backgroundColor: filled
                              ? "var(--accent-soft)"
                              : "rgba(255,255,255,0.06)",
                            borderColor: filled
                              ? "var(--accent-soft)"
                              : "rgba(255,255,255,0.28)",
                            color: filled
                              ? "var(--accent-soft-ink)"
                              : "rgba(255,255,255,0.75)",
                          }}
                          className={cn(
                            "flex aspect-square flex-1 max-w-[54px] items-center justify-center rounded-full border-2 text-base font-bold",
                            !filled && "border-dashed",
                          )}
                        >
                          {filled ? (
                            <IndustryStampSeal category={business.category} className="h-5 w-5" />
                          ) : (
                            idx + 1
                          )}
                        </motion.div>
                      );
                    })}
                  </div>}

                  <AnimatePresence>
                    {toastMsg && (
                      <motion.div
                        role="status"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="mt-5 rounded-2xl bg-emerald-500/20 px-4 py-3 text-center text-base font-bold text-emerald-300"
                      >
                        {toastMsg}
                      </motion.div>
                    )}

                    {cooldownPrompt && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-amber-400/20 px-4 py-3 text-sm font-semibold text-amber-200"
                      >
                        <span>{t.staff.cooldownWarning}</span>
                        <button
                          type="button"
                          onClick={() => handleAddStamp(true)}
                          className="shrink-0 cursor-pointer underline"
                        >
                          {t.staff.overrideStamp}
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {serviceMode && canStamp && (
                    <div className="mt-6">
                      <p style={{ color: "var(--dark-card-muted)" }} className="mb-2 text-sm font-semibold">
                        {isRtl ? "العميل خد إيه؟" : "What did the customer have?"}
                      </p>
                      <ServicePicker services={services} picks={picks} onChange={setPicks} locale={locale} dark />
                    </div>
                  )}

                  <div className="mt-7 space-y-3">
                    {canStamp && <motion.button
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.97 }}
                      disabled={serviceMode && pickedStamps < 1}
                      data-testid="add-stamp"
                      onClick={() => handleAddStamp(false)}
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent-soft-ink)",
                      }}
                      className="flex h-[58px] w-full cursor-pointer items-center justify-center rounded-full text-lg font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {serviceMode
                        ? pickedStamps > 0
                          ? isRtl
                            ? `أضف ${pickedStamps} ختم`
                            : `Add ${pickedStamps} stamp${pickedStamps === 1 ? "" : "s"}`
                          : isRtl
                            ? "اختار الخدمات الأول"
                            : "Pick services first"
                        : t.staff.addStamp}
                    </motion.button>}

                    {canRedeem && selectedCard.rewardsAvailable > 0 && (
                      <motion.button
                        type="button"
                        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        onClick={handleRedeem}
                        className="flex h-[54px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-emerald-500 text-base font-bold text-white"
                      >
                        <Gift className="h-5 w-5" />
                        <span>
                          {t.staff.redeemReward} · {rewardTitle} (×{selectedCard.rewardsAvailable})
                        </span>
                      </motion.button>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {scannerOpen && (
          <CustomerScanner
            busy={scanBusy}
            error={scanError}
            onClose={() => setScannerOpen(false)}
            onCode={(code) => void handleScannedCode(code)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
