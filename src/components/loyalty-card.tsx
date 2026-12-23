"use client";

import React from "react";
import { motion, useReducedMotion } from "motion/react";
import { IndustryEmblem, IndustryStampSeal } from "./industry-icons";
import { BrandMark, StampShape } from "./brand-mark";
import { ShopMark } from "./shop/shop-mark";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { doubleDayText } from "@/lib/shop-form";
import { affordableGifts, nextGift, stampsLeft, visitsLeft } from "@/lib/catalog";
import type { Business, DesignDirection, Locale } from "@/lib/types";

interface LoyaltyCardProps {
  business: Business;
  currentStamps: number;
  rewardsAvailable: number;
  direction: DesignDirection;
  locale: Locale;
  highlightNewest?: boolean;
  /** Stamps from this one on were given just now: they come down on the card */
  newFrom?: number;
  /** Landing page examples also spell out "3 of 5" */
  showCount?: boolean;
  /** Shown instead of the trade icon (landing page examples) */
  logo?: React.ComponentType<{ className?: string }>;
}

/** A stamp on its way down, and on the card */
const LANDING = { scale: 2.6, rotate: -22, opacity: 0 };
const LANDED = { scale: 1, rotate: 0, opacity: 1 };

/**
 * The customer's card: purple with yellow scalloped stamps carrying the shop's own
 * trade icon, dashed rings for the visits still to come, and the Tany stamp in the corner.
 */
export function LoyaltyCard({
  business,
  currentStamps,
  rewardsAvailable,
  locale,
  highlightNewest = false,
  newFrom,
  showCount = false,
  logo: Logo,
}: LoyaltyCardProps) {
  const reduced = useReducedMotion();
  const isRtl = locale === "ar";
  const t = getCopy(locale);
  const shopName = isRtl ? business.nameAr : business.name;
  const neighborhood = isRtl ? business.neighborhoodAr : business.neighborhood;
  const rewardTitle = isRtl ? business.rewardTitleAr : business.rewardTitle;
  const remaining = Math.max(0, business.stampsRequired - currentStamps);
  const hasReward = rewardsAvailable > 0;

  const serviceMode = business.stampMode === "service";
  const ready = serviceMode ? affordableGifts(business.gifts, currentStamps) : [];
  const upcoming = serviceMode ? nextGift(business.gifts, currentStamps) : null;
  const bestReady = ready[ready.length - 1] ?? null;
  const giftTitle = upcoming?.title ?? bestReady?.title ?? "";
  const target = upcoming?.cost ?? bestReady?.cost ?? 0;
  const pct = target > 0 ? Math.min(100, Math.round((currentStamps / target) * 100)) : 0;
  const toGo = upcoming ? upcoming.cost - currentStamps : 0;

  const slots = Array.from({ length: business.stampsRequired }, (_, idx) => idx < currentStamps);

  const remainingText = hasReward || remaining === 0
    ? t.card.rewardReady
    : visitsLeft(remaining, locale);

  const gridColsClass =
    business.stampsRequired <= 4
      ? "grid-cols-4"
      : business.stampsRequired === 5
        ? "grid-cols-5"
        : business.stampsRequired === 6
          ? "grid-cols-6"
          : business.stampsRequired <= 8
            ? "grid-cols-4"
            : business.stampsRequired <= 10
              ? "grid-cols-5"
              : "grid-cols-6";

  return (
    <div
      style={{
        backgroundColor: "var(--pass-bg)",
        color: "#FFFFFF",
        borderRadius: "24px",
        boxShadow: "var(--shadow-pass)",
      }}
      className="relative w-full overflow-hidden p-6 sm:p-7"
    >
      {/* Subtle Engraved Industry Watermark */}
      <div
        aria-hidden="true"
        style={{ color: "#D9C8F2" }}
        className="pointer-events-none absolute -end-5 -top-5 opacity-[0.07]"
      >
        {Logo ? <Logo className="h-36 w-36" /> : <IndustryEmblem category={business.category} className="h-36 w-36" />}
      </div>

      {/* Top Row: Shop Medallion + Reward Badge Only When Unlocked */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            style={{
              backgroundColor: "rgba(217, 200, 242, 0.16)",
              color: "#FFC629",
            }}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
          >
            {Logo ? <Logo className="h-7 w-7" /> : <ShopMark business={business} className="h-6 w-6" animate />}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold leading-snug tracking-tight text-white">
              {shopName}
            </h2>
            <p className="truncate text-xs font-medium text-[#D9C8F2] sm:text-sm">{neighborhood}</p>
          </div>
        </div>

        {serviceMode && ready.length > 0 && (
          <span className="shrink-0 rounded-full bg-emerald-500 px-3.5 py-1 text-xs font-bold text-white shadow-sm">
            {isRtl ? `🎁 ${ready.length} هدية متاحة` : `🎁 ${ready.length} gift${ready.length > 1 ? "s" : ""} ready`}
          </span>
        )}
        {!serviceMode && hasReward && (
          <span className="shrink-0 rounded-full bg-emerald-500 px-3.5 py-1 text-xs font-bold text-white shadow-sm">
            {t.card.rewardsReadyCount.replace("{n}", String(rewardsAvailable))}
          </span>
        )}
      </div>

      {serviceMode && (
        <div className="relative z-10 mt-7">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p style={{ color: "#D9C8F2" }} className="text-xs font-semibold">
                {isRtl ? "رصيد الأختام" : "Stamp balance"}
              </p>
              <motion.p
                key={currentStamps}
                initial={(highlightNewest || newFrom !== undefined) && !reduced ? { scale: 0.8, opacity: 0.5 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={springs.bouncy}
                className="tnum mt-1 text-5xl font-extrabold leading-none text-white"
                data-testid="stamp-balance"
              >
                {currentStamps}
              </motion.p>
            </div>
            {newFrom !== undefined && currentStamps > newFrom ? (
              <motion.span
                key={`${newFrom}-${currentStamps}`}
                data-testid="landed-stamp"
                initial={reduced ? false : LANDING}
                animate={LANDED}
                transition={{ ...springs.bouncy, delay: 0.3 }}
                className="relative flex h-16 w-16 items-center justify-center"
              >
                <StampShape className="absolute inset-0 h-full w-full" />
                <span dir="ltr" className="tnum relative text-xl font-extrabold text-[#2A1140]">
                  +{currentStamps - newFrom}
                </span>
              </motion.span>
            ) : (
              <IndustryStampSeal category={business.category} className="h-10 w-10 text-[#D9C8F2]" />
            )}
          </div>
          <div
            className="mt-5 h-3 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: "rgba(217, 200, 242, 0.2)" }}
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <motion.div
              initial={reduced ? false : { width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={springs.gentle}
              className="h-full rounded-full"
              style={{ background: "#FFC629" }}
            />
          </div>
          <p style={{ color: upcoming ? "#FFC629" : "#6EE7B7" }} className="mt-3 text-sm font-semibold">
            {!business.gifts?.length
              ? isRtl
                ? "اجمع أختام مع كل خدمة"
                : "Collect stamps with every service"
              : upcoming
                ? isRtl
                  ? `${stampsLeft(toGo, locale)} على ${upcoming.title}`
                  : `${stampsLeft(toGo, locale)} for ${upcoming.title}`
                : isRtl
                  ? "تقدر تاخد أي هدية دلوقتي"
                  : "Every gift is unlocked"}
          </p>
        </div>
      )}

      {/* Middle Row: one place per visit, filled ones stamped */}
      {!serviceMode && (
      <div className="relative z-10 mt-7">
        <div className={cn("grid gap-2.5 sm:gap-3", gridColsClass)}>
          {slots.map((filled, idx) => {
            const animatePop = highlightNewest && filled && !reduced;
            const lands = newFrom !== undefined && filled && idx >= newFrom;
            return (
              <motion.div
                key={`${business.id}-${idx}-${filled}`}
                data-testid={lands ? "landed-stamp" : undefined}
                initial={reduced ? false : lands ? LANDING : animatePop ? { scale: 0.76, opacity: 0.55 } : false}
                animate={LANDED}
                transition={{ ...springs.bouncy, delay: lands ? 0.3 + (idx - newFrom) * 0.18 : animatePop ? idx * 0.035 : 0 }}
                aria-label={filled ? `Stamp ${idx + 1} collected` : `Stamp ${idx + 1} remaining`}
                style={filled ? { color: "#2A1140" } : { color: "#D9C8F2", border: "1.5px dashed rgba(217, 200, 242, 0.6)" }}
                className="relative flex aspect-square items-center justify-center rounded-full"
              >
                {filled ? (
                  <>
                    <StampShape className="absolute inset-0 h-full w-full" />
                    {Logo ? (
                      <Logo className="relative h-[45%] w-[45%]" />
                    ) : (
                      <IndustryStampSeal
                        category={business.category}
                        className="relative h-5 w-5 sm:h-[22px] sm:w-[22px]"
                      />
                    )}
                  </>
                ) : (
                  <span className="tnum text-sm font-bold">{idx + 1}</span>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* What is left, once */}
        {!showCount && (
          <p
            data-testid="visits-left"
            style={{ color: hasReward ? "#6EE7B7" : "#FFC629" }}
            className="mt-5 text-center text-2xl font-extrabold"
          >
            {remainingText}
          </p>
        )}
        {typeof business.doubleStampDay === "number" && (
          <p data-testid="double-day-line" className="mx-auto mt-3 w-fit rounded-full bg-[#ffc629] px-4 py-1.5 text-center text-sm font-bold text-[#2a1140]">
            {doubleDayText(business.doubleStampDay, locale)}
          </p>
        )}
        {showCount && (
        <div className="mt-5 flex items-baseline justify-between gap-2">
          <p className="text-base font-bold text-white">
            {isRtl ? (
              <span className="tnum">
                {currentStamps} من {business.stampsRequired}{" "}
                <span className="text-sm font-medium text-[#D9C8F2]">{t.card.visits}</span>
              </span>
            ) : (
              <>
                <span dir="ltr" className="bidi-ltr tnum inline-block">
                  {currentStamps} / {business.stampsRequired}
                </span>{" "}
                <span className="text-sm font-medium text-[#D9C8F2]">{t.card.visits}</span>
              </>
            )}
          </p>
          <p
            style={{ color: hasReward ? "#6EE7B7" : "#FFC629" }}
            className="text-sm font-semibold"
          >
            {remainingText}
          </p>
        </div>
        )}
      </div>
      )}

      {/* Hairline Divider */}
      <div
        aria-hidden="true"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(217, 200, 242, 0.4) 50%, transparent 100%)",
        }}
        className="relative z-10 mt-5 h-px w-full"
      />

      {/* Bottom Band: Next Reward + Tany stamp */}
      <div className="relative z-10 mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p style={{ color: "#D9C8F2" }} className="text-xs font-semibold">
            {serviceMode && !upcoming && bestReady ? (isRtl ? "هديتك" : "Your gift") : t.card.nextReward}
          </p>
          <p className="mt-0.5 truncate text-lg font-bold text-white">
            {serviceMode ? giftTitle || (isRtl ? "هدايا المحل قريبًا" : "Gifts coming soon") : rewardTitle}
          </p>
        </div>
        <BrandMark className="h-10 w-10 shrink-0 sm:h-11 sm:w-11" />
      </div>
    </div>
  );
}
