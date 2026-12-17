"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, Bell, BellOff, ChevronDown, Download, QrCode, Share, Smartphone } from "lucide-react";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import {
  hasDeviceSubscription,
  isPushConfigured,
  subscribeCardToPush,
  unsubscribeCardFromPush,
} from "@/lib/push-client";
import { IndustryEmblem } from "./industry-icons";
import { LoyaltyCard } from "./loyalty-card";
import { GiftList, MenuList } from "./menu-list";
import { QrCodeSvg } from "./qr-code";
import type { Business, LoyaltyCardRecord } from "@/lib/types";

interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface CustomerCardViewProps {
  businessSlug?: string;
  embedded?: boolean;
  externalBusiness?: Business;
  externalCard?: LoyaltyCardRecord;
  ownerPreview?: boolean;
  bannerMessage?: string | null;
  bannerTone?: "success" | "warning";
}

export function CustomerCardView({
  businessSlug,
  embedded = false,
  externalBusiness,
  externalCard,
  ownerPreview = false,
  bannerMessage = null,
  bannerTone = "success",
}: CustomerCardViewProps) {
  const router = useRouter();
  const state = useAppState();
  const reduced = useReducedMotion();
  const direction = state.direction;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const t = getCopy(locale);

  const [selectedSlug, setSelectedSlug] = useState<string>(
    businessSlug ?? state.activeBusiness.slug,
  );
  const [showWalletList, setShowWalletList] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [localNotifEnabled, setLocalNotifEnabled] = useState<boolean>(
    externalCard?.notificationsEnabled ?? true,
  );
  const walletRef = useRef<HTMLDivElement>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEventLike | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  // Real phone notifications (web push) for live cards
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const livePush = Boolean(externalCard) && isSupabaseConfigured() && isPushConfigured();

  useEffect(() => {
    if (!livePush) return;
    void hasDeviceSubscription().then(setDeviceSubscribed);
  }, [livePush]);

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(Boolean(standalone));
    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEventLike);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (externalCard) {
      setLocalNotifEnabled(externalCard.notificationsEnabled);
    }
  }, [externalCard]);

  useEffect(() => {
    if (!showWalletList) return;
    const onDown = (e: MouseEvent) => {
      if (walletRef.current && !walletRef.current.contains(e.target as Node)) {
        setShowWalletList(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowWalletList(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [showWalletList]);

  const effectiveSlug = embedded ? (businessSlug ?? state.activeBusiness.slug) : selectedSlug;

  const customerCards = useMemo(
    () => state.cards.filter((c) => c.customerId === state.activeCustomerId),
    [state.cards, state.activeCustomerId],
  );

  const currentBusiness: Business =
    externalBusiness ??
    state.businesses.find((b) => b.slug === effectiveSlug) ??
    state.activeBusiness;

  const fallbackPreviewCard: LoyaltyCardRecord = {
    id: "preview-card",
    businessId: currentBusiness.id,
    customerId: "preview-customer",
    qrToken: `preview-${currentBusiness.slug}`,
    currentStamps: Math.max(1, currentBusiness.stampsRequired - 1),
    rewardsAvailable: 0,
    totalRewardsRedeemed: 0,
    totalVisits: Math.max(1, currentBusiness.stampsRequired - 1),
    lastVisitAt: new Date().toISOString(),
    notificationsEnabled: true,
    reminderStatus: "scheduled",
    daysSinceLastVisit: 0,
  };

  const currentCard: LoyaltyCardRecord =
    externalCard ??
    (ownerPreview
      ? fallbackPreviewCard
      : customerCards.find((c) => c.businessId === currentBusiness.id) ??
        customerCards[0] ??
        state.cards[0] ??
        fallbackPreviewCard);

  const isPreviewCard = ownerPreview || currentCard.id === "preview-card";
  const serviceMode = currentBusiness.stampMode === "service";
  // The owner's own copy holds hidden items and ignores the switch; the public payload is already filtered
  const showMenu =
    (currentBusiness.menu ?? []).some((m) => m.showInMenu) && (!isPreviewCard || state.features.menu);
  const notifOn = externalCard
    ? localNotifEnabled && (!livePush || deviceSubscribed)
    : currentCard.notificationsEnabled;

  const appOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://walaa-tau.vercel.app";

  const qrPayload = isPreviewCard
    ? `${appOrigin}/join/${currentBusiness.slug}`
    : `walaa:v1:${currentCard.qrToken}`;

  const handleToggleNotifications = async () => {
    if (isPreviewCard) {
      setLocalNotifEnabled((v) => !v);
      return;
    }
    if (externalCard && livePush) {
      setPushNote(null);
      setPushBusy(true);
      try {
        if (notifOn) {
          await unsubscribeCardFromPush(externalCard.qrToken);
          setLocalNotifEnabled(false);
          return;
        }
        const res = await subscribeCardToPush(externalCard.qrToken, locale);
        if (res === "ok") {
          setDeviceSubscribed(true);
          setLocalNotifEnabled(true);
          setPushNote(isRtl ? "تمام! هيوصلك إشعار مع كل ختم ولما هديتك تجهز." : "Done! You'll get a notification for every stamp and when your gift is ready.");
        } else if (res === "needs-install") {
          setPushNote(
            isRtl
              ? "على الآيفون: ضيف البطاقة للشاشة الرئيسية الأول (الخطوات تحت)، وافتحها من الأيقونة وفعّل التنبيهات من هناك."
              : "On iPhone: add the card to your home screen first (steps below), open it from the icon and turn alerts on there.",
          );
        } else if (res === "denied") {
          setPushNote(
            isRtl
              ? "التنبيهات مقفولة للموقع ده. افتحها من إعدادات المتصفح وجرّب تاني."
              : "Notifications are blocked for this site. Allow them in your browser settings and try again.",
          );
        } else {
          setPushNote(isRtl ? "الموبايل ده مش بيدعم التنبيهات." : "This phone doesn't support notifications.");
        }
      } finally {
        setPushBusy(false);
      }
      return;
    }
    if (externalCard && isSupabaseConfigured()) {
      const next = !localNotifEnabled;
      setLocalNotifEnabled(next);
      const sb = getBrowserSupabase();
      if (sb) {
        await sb.rpc("public_toggle_card_notifications", {
          p_card_qr_token: externalCard.qrToken,
        });
      }
      return;
    }
    state.toggleCardNotifications(currentCard.id);
  };

  return (
    <div
      ref={walletRef}
      className={cn(
        "mx-auto w-full max-w-[440px] px-4",
        embedded ? "py-2" : "py-6 sm:py-8",
      )}
    >
      {/* Owner Preview Notice */}
      {isPreviewCard && !embedded && (
        <div
          style={{ backgroundColor: "var(--tile-sky)" }}
          className="mb-4 flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-bold text-[var(--ink)]"
        >
          <span>{isRtl ? "معاينة بطاقة عملائك" : "Customer card preview"}</span>
          <Link href="/dashboard/program" className="inline-flex items-center gap-1 underline">
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{isRtl ? "العودة للبرنامج" : "Back to program"}</span>
          </Link>
        </div>
      )}

      {/* Live Stamp Claim Confirmation Banner */}
      {bannerMessage && (
        <div
          role="status"
          style={
            bannerTone === "warning"
              ? { backgroundColor: "var(--warning-soft)", color: "var(--warning)" }
              : { backgroundColor: "var(--positive-soft)", color: "var(--positive)" }
          }
          className="mb-4 rounded-2xl px-4 py-3 text-center text-sm font-bold leading-relaxed"
        >
          {bannerMessage}
        </div>
      )}

      {/* Top Wallet Row */}
      <div className="mb-4 flex items-center justify-between gap-2">
        {!externalCard && customerCards.length > 1 ? (
          <button
            type="button"
            onClick={() => setShowWalletList((v) => !v)}
            style={{ backgroundColor: "var(--bg-sheet)" }}
            className="flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-bold text-[var(--ink)] shadow-xs transition-transform active:scale-95"
          >
            <span>{t.card.myCards}</span>{" "}
            <span className="tnum opacity-60">({customerCards.length})</span>
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform duration-150",
                showWalletList && "rotate-180",
              )}
            />
          </button>
        ) : (
          <span
            style={{ backgroundColor: "var(--bg-sheet)" }}
            className="flex h-11 items-center rounded-full px-4 text-sm font-bold text-[var(--ink)] shadow-xs"
          >
            {isRtl ? currentBusiness.nameAr : currentBusiness.name}
          </span>
        )}

        <button
          type="button"
          onClick={() => void handleToggleNotifications()}
          disabled={pushBusy}
          data-testid="alerts-toggle"
          style={{
            backgroundColor: "var(--bg-sheet)",
            color: notifOn ? "var(--ink)" : "var(--ink-muted)",
          }}
          className="flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-bold shadow-xs transition-transform active:scale-95"
        >
          {notifOn ? (
            <>
              <Bell className="h-4 w-4" />
              <span>{t.card.alertsEnabled}</span>
            </>
          ) : (
            <>
              <BellOff className="h-4 w-4" />
              <span>{livePush ? (isRtl ? "فعّل التنبيهات" : "Turn on alerts") : t.card.alertsMuted}</span>
            </>
          )}
        </button>
      </div>

      {pushNote && (
        <p
          role="status"
          data-testid="push-note"
          style={{ backgroundColor: "var(--bg-sheet)", color: "var(--ink-secondary)" }}
          className="mb-4 rounded-2xl px-4 py-3 text-sm font-medium leading-relaxed shadow-xs"
        >
          {pushNote}
        </p>
      )}

      {/* Animated Multi-Business Wallet Switcher */}
      <AnimatePresence>
        {showWalletList && customerCards.length > 1 && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={springs.snappy}
            style={{
              backgroundColor: "var(--bg-sheet)",
              borderRadius: "22px",
              boxShadow: "var(--shadow-sheet)",
            }}
            className="mb-4 p-2"
          >
            {customerCards.map((cardItem) => {
              const biz = state.businesses.find((b) => b.id === cardItem.businessId);
              if (!biz) return null;
              const isSelected = biz.id === currentBusiness.id;
              return (
                <button
                  key={cardItem.id}
                  type="button"
                  onClick={() => {
                    setSelectedSlug(biz.slug);
                    state.setActiveBusinessSlug(biz.slug);
                    setShowWalletList(false);
                    if (!embedded) {
                      router.replace(`/card/${biz.slug}`);
                    }
                  }}
                  style={{
                    backgroundColor: isSelected ? "var(--tile-sky)" : "transparent",
                  }}
                  className="flex h-15 w-full cursor-pointer items-center justify-between rounded-2xl px-3.5 text-start transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <div className="flex items-center gap-3">
                    <span
                      style={{
                        backgroundColor: "var(--bg-dock)",
                        color: "var(--dock-logo-bg)",
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-xl"
                    >
                      <IndustryEmblem category={biz.category} className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-base font-bold text-[var(--ink)]">
                        {isRtl ? biz.nameAr : biz.name}
                      </p>
                      <p
                        dir="ltr"
                        style={{ color: "var(--ink-muted)" }}
                        className="bidi-ltr tnum inline-block text-sm font-medium"
                      >
                        {biz.stampMode === "service"
                          ? isRtl
                            ? `${cardItem.currentStamps} ختم`
                            : `${cardItem.currentStamps} stamp${cardItem.currentStamps === 1 ? "" : "s"}`
                          : `${cardItem.currentStamps} / ${biz.stampsRequired}`}
                      </p>
                    </div>
                  </div>
                  {cardItem.rewardsAvailable > 0 && (
                    <span
                      style={{
                        backgroundColor: "var(--positive-soft)",
                        color: "var(--positive)",
                      }}
                      className="rounded-full px-3 py-1 text-xs font-bold"
                    >
                      {t.card.rewardsReadyCount.replace("{n}", String(cardItem.rewardsAvailable))}
                    </span>
                  )}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Spring-Animated Hero Physical Pass */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={currentBusiness.id}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
          transition={springs.gentle}
        >
          <LoyaltyCard
            business={currentBusiness}
            currentStamps={currentCard.currentStamps}
            rewardsAvailable={currentCard.rewardsAvailable}
            direction={direction}
            locale={locale}
            highlightNewest
          />
        </motion.div>
      </AnimatePresence>

      {/* How-to sheet: preview shows the sign-up QR; real cards explain how to get stamped */}
      <div
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "24px",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="mt-4 flex flex-col items-center p-6 text-center"
      >
        {isPreviewCard ? (
          <>
            <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5">
              <QrCodeSvg
                value={qrPayload}
                size={168}
                darkColor="#111318"
                lightColor="#FFFFFF"
                label={`QR for ${currentBusiness.name}`}
              />
            </div>
            <p className="mt-4 text-base font-bold text-[var(--ink)]">
              {isRtl ? "امسح الكود لتجربة تسجيل عميل جديد" : "Scan to test customer sign-up"}
            </p>
          </>
        ) : (
          <>
            {currentCard.stampCode ? (
              <>
                <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5" data-testid="customer-stamp-qr">
                  <QrCodeSvg
                    value={`walaa:card:${currentCard.stampCode}`}
                    size={168}
                    darkColor="#111318"
                    lightColor="#FFFFFF"
                    label={isRtl ? "كود الختم بتاعك" : "Your stamp code"}
                  />
                </div>
                <p
                  dir="ltr"
                  data-testid="customer-stamp-code"
                  className="bidi-ltr mt-3 font-mono text-2xl font-extrabold tracking-[0.2em] text-[var(--ink)]"
                >
                  {currentCard.stampCode.slice(0, 3)}-{currentCard.stampCode.slice(3)}
                </p>
                <p className="mt-3 text-base font-bold text-[var(--ink)]">
                  {isRtl ? "عشان تاخد ختم في زيارتك" : "To get a stamp on your visit"}
                </p>
                <p style={{ color: "var(--ink-secondary)" }} className="mt-1.5 text-sm font-medium leading-relaxed">
                  {isRtl
                    ? "ورّي الكود ده للكاشير يمسحه، أو امسح أنت الكود اللي على شاشة الكاشير."
                    : "Show this code to the cashier to scan, or scan the code on the counter screen yourself."}
                </p>
              </>
            ) : (
              <>
                <span
                  style={{ backgroundColor: "var(--tile-sky)", color: "var(--ink)" }}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl"
                >
                  <QrCode className="h-6 w-6" />
                </span>
                <p className="mt-3 text-base font-bold text-[var(--ink)]">
                  {isRtl ? "عشان تاخد ختم في زيارتك" : "To get a stamp on your visit"}
                </p>
                <p style={{ color: "var(--ink-secondary)" }} className="mt-1.5 text-sm font-medium leading-relaxed">
                  {isRtl
                    ? "امسح الكود اللي على شاشة الكاشير بكاميرا موبايلك، أو قول رقم موبايلك للكاشير."
                    : "Scan the code on the shop's counter screen with your phone camera, or tell the cashier your phone number."}
                </p>
              </>
            )}
          </>
        )}

        {/* Save to home screen: one-tap install on Android, steps on iPhone; hidden once installed */}
        {!isStandalone && !isPreviewCard && (
          installEvent ? (
            <button
              type="button"
              onClick={async () => {
                await installEvent.prompt();
                const choice = await installEvent.userChoice.catch(() => null);
                if (choice?.outcome === "accepted") setInstallEvent(null);
              }}
              className="btn-primary mt-5 h-12 w-full text-sm"
            >
              <Download className="h-4 w-4" />
              <span>{isRtl ? "ثبّت بطاقتك على الشاشة الرئيسية" : "Install your card on this phone"}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowIosGuide((v) => !v)}
                style={{ color: "var(--ink-muted)" }}
                className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm font-medium hover:text-[var(--ink)]"
              >
                <Smartphone className="h-4 w-4" />
                <span>{t.card.iosTitle}</span>
              </button>

              {(showIosGuide || isIos) && (
                <p
                  style={{ color: "var(--ink-secondary)", backgroundColor: "var(--bg-subtle)" }}
                  className="mt-3 flex items-start gap-2 rounded-2xl px-4 py-3 text-start text-sm font-medium leading-relaxed"
                >
                  <Share className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t.card.iosStep1}</span>
                </p>
              )}
            </>
          )
        )}
      </div>

      {/* Stamps per service: every gift and how close this customer is */}
      {serviceMode && (currentBusiness.gifts?.length ?? 0) > 0 && (
        <section
          data-testid="card-gifts"
          style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
          className="mt-4 p-6"
        >
          <h2 className="mb-3 text-lg font-bold text-[var(--ink)]">{isRtl ? "الهدايا" : "Gifts"}</h2>
          <GiftList gifts={currentBusiness.gifts ?? []} balance={currentCard.currentStamps} locale={locale} />
          <p style={{ color: "var(--ink-muted)" }} className="mt-3 text-xs font-medium">
            {isRtl
              ? "قول للكاشير الهدية اللي عايزها وهتتخصم من رصيدك."
              : "Tell the cashier which gift you want; it comes off your balance."}
          </p>
        </section>
      )}

      {/* The shop's menu (view only) */}
      {showMenu && (
        <section
          data-testid="card-menu"
          style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
          className="mt-4 p-6"
        >
          <h2 className="mb-4 text-lg font-bold text-[var(--ink)]">{isRtl ? "المنيو" : "Menu"}</h2>
          <MenuList services={currentBusiness.menu ?? []} locale={locale} showStamps={serviceMode} />
        </section>
      )}
    </div>
  );
}
