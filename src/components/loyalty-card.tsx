"use client";

import React from "react";
import { motion, useReducedMotion } from "motion/react";
import { IndustryEmblem, IndustryStampSeal } from "./industry-icons";
import { WalaaMark } from "./walaa-mark";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import type { Business, DesignDirection, Locale } from "@/lib/types";

interface LoyaltyCardProps {
  business: Business;
  currentStamps: number;
  rewardsAvailable: number;
  direction: DesignDirection;
  locale: Locale;
  highlightNewest?: boolean;
}

/**
 * Signature Brushed-Obsidian & Platinum-Ice Titanium Walaa Pass.
 * Harmonizes directly with Walaa's cool ice-blue app palette:
 * brushed anodized obsidian metal + machined recessed wells + sculpted platinum-ice
 * industry coin seals + prominent transparent Walaa logo signature (zero VIP badge clutter).
 */
export function LoyaltyCard({
  business,
  currentStamps,
  rewardsAvailable,
  locale,
  highlightNewest = false,
}: LoyaltyCardProps) {
  const reduced = useReducedMotion();
  const isRtl = locale === "ar";
  const t = getCopy(locale);
  const shopName = isRtl ? business.nameAr : business.name;
  const neighborhood = isRtl ? business.neighborhoodAr : business.neighborhood;
  const rewardTitle = isRtl ? business.rewardTitleAr : business.rewardTitle;
  const remaining = Math.max(0, business.stampsRequired - currentStamps);
  const hasReward = rewardsAvailable > 0;

  const slots = Array.from({ length: business.stampsRequired }, (_, idx) => idx < currentStamps);

  const remainingText = hasReward
    ? t.card.rewardReady
    : remaining === 1
      ? t.card.remainingSingle
      : t.card.remainingMany.replace("{n}", String(remaining));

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
        backgroundColor: "#0D0F14",
        color: "#FFFFFF",
        borderRadius: "24px",
        border: "1px solid rgba(205, 224, 250, 0.22)",
        boxShadow:
          "inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 24px 48px -20px rgba(13, 21, 38, 0.58)",
      }}
      className="relative w-full overflow-hidden p-6 sm:p-7"
    >
      {/* Nano Banana Brushed Obsidian Titanium Surface Texture */}
      <img
        src="/icons/card-obsidian-texture.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 select-none"
      />

      {/* Cool Ice-Titanium Diagonal Sheen + Edge Vignette */}
      <div
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(circle at 86% 4%, rgba(162, 200, 255, 0.16), transparent 48%), linear-gradient(165deg, rgba(13, 16, 24, 0.28) 0%, rgba(10, 12, 18, 0.74) 100%)",
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Subtle Engraved Industry Watermark */}
      <div
        aria-hidden="true"
        style={{ color: "#CDE0FA" }}
        className="pointer-events-none absolute -end-5 -top-5 opacity-[0.07]"
      >
        <IndustryEmblem category={business.category} className="h-36 w-36" />
      </div>

      {/* Top Row: Platinum-Rimmed Machined Shop Medallion + Reward Badge Only When Unlocked */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            style={{
              background: "linear-gradient(160deg, #252A36 0%, #13161E 100%)",
              border: "1px solid rgba(205, 224, 250, 0.34)",
              color: "#DCEAFF",
              boxShadow:
                "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 6px 14px -6px rgba(0, 0, 0, 0.7)",
            }}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
          >
            <IndustryEmblem category={business.category} className="h-6 w-6" animate />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold leading-snug tracking-tight text-white">
              {shopName}
            </h2>
            <p className="truncate text-xs font-medium text-white/60 sm:text-sm">{neighborhood}</p>
          </div>
        </div>

        {hasReward && (
          <span className="shrink-0 rounded-full bg-emerald-500 px-3.5 py-1 text-xs font-bold text-white shadow-sm">
            {t.card.rewardsReadyCount.replace("{n}", String(rewardsAvailable))}
          </span>
        )}
      </div>

      {/* Middle Row: Recessed Machined Wells -> Sculpted Platinum-Ice Coin Seals */}
      <div className="relative z-10 mt-7">
        <div className={cn("grid gap-2.5 sm:gap-3", gridColsClass)}>
          {slots.map((filled, idx) => {
            const animatePop = highlightNewest && filled && !reduced;
            return (
              <motion.div
                key={`${business.id}-${idx}-${filled}`}
                initial={animatePop ? { scale: 0.76, opacity: 0.55 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...springs.bouncy, delay: animatePop ? idx * 0.035 : 0 }}
                aria-label={filled ? `Stamp ${idx + 1} collected` : `Stamp ${idx + 1} remaining`}
                style={
                  filled
                    ? {
                        background:
                          "linear-gradient(145deg, #F2F7FF 0%, #C6DFFB 54%, #92BCF2 100%)",
                        color: "#0F141E",
                        border: "1px solid rgba(255, 255, 255, 0.65)",
                        boxShadow:
                          "inset 0 1.5px 1px rgba(255, 255, 255, 0.75), 0 6px 16px -4px rgba(122, 179, 255, 0.38)",
                      }
                    : {
                        backgroundColor: "rgba(8, 10, 15, 0.64)",
                        color: "rgba(255, 255, 255, 0.44)",
                        border: "1px solid rgba(205, 224, 250, 0.13)",
                        boxShadow:
                          "inset 0 2px 6px rgba(0, 0, 0, 0.78), 0 1px 0 rgba(255, 255, 255, 0.06)",
                      }
                }
                className="flex aspect-square items-center justify-center rounded-full"
              >
                {filled ? (
                  <IndustryStampSeal
                    category={business.category}
                    className="h-5 w-5 sm:h-[22px] sm:w-[22px]"
                  />
                ) : (
                  <span className="tnum text-sm font-bold">{idx + 1}</span>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* Crisp Progress Readout */}
        <div className="mt-5 flex items-baseline justify-between gap-2">
          <p className="text-base font-bold text-white">
            {isRtl ? (
              <span className="tnum">
                {currentStamps} من {business.stampsRequired}{" "}
                <span className="text-sm font-medium text-white/58">{t.card.visits}</span>
              </span>
            ) : (
              <>
                <span dir="ltr" className="bidi-ltr tnum inline-block">
                  {currentStamps} / {business.stampsRequired}
                </span>{" "}
                <span className="text-sm font-medium text-white/58">{t.card.visits}</span>
              </>
            )}
          </p>
          <p
            style={{ color: hasReward ? "#6EE7B7" : "#BFD8FA" }}
            className="text-sm font-semibold"
          >
            {remainingText}
          </p>
        </div>
      </div>

      {/* Tapered Platinum-Ice Hairline Divider */}
      <div
        aria-hidden="true"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(205, 224, 250, 0.3) 50%, transparent 100%)",
        }}
        className="relative z-10 mt-5 h-px w-full"
      />

      {/* Bottom Band: Next Reward + Prominent Transparent Walaa Logo */}
      <div className="relative z-10 mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p style={{ color: "rgba(205, 224, 250, 0.72)" }} className="text-xs font-semibold">
            {t.card.nextReward}
          </p>
          <p className="mt-0.5 truncate text-lg font-bold text-white">{rewardTitle}</p>
        </div>
        <WalaaMark variant="light" className="h-10 w-10 shrink-0 sm:h-11 sm:w-11" />
      </div>
    </div>
  );
}
