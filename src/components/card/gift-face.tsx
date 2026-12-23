"use client";

import React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Gift, ScanLine } from "lucide-react";
import { nextGift, stampsLeft, visitsLeft } from "@/lib/catalog";
import { springs } from "@/lib/motion";
import type { CardStep } from "@/lib/card-moments";
import type { Business, Locale } from "@/lib/types";
import { BrandMark, StampShape } from "../brand-mark";

/** The card turned over: yellow, with the gift's name and one button. */
export function GiftFace({
  business,
  step,
  gifts,
  locale,
  onShow,
}: {
  business: Business;
  step: CardStep;
  /** Names of the gifts waiting; the customer picks one of them when stamps are the price */
  gifts: string[];
  locale: Locale;
  onShow?: () => void;
}) {
  const reduced = useReducedMotion();
  const ar = locale === "ar";
  const service = business.stampMode === "service";
  const upcoming = service ? nextGift(business.gifts, step.stamps) : null;
  const names = service ? gifts.slice(-3).join(ar ? " أو " : " or ") : gifts.join(ar ? "، " : ", ");

  return (
    <div
      data-testid="gift-face"
      style={{ backgroundColor: "#ffc629", color: "#2a1140", borderRadius: "24px", boxShadow: "var(--shadow-pass)" }}
      className="relative w-full overflow-hidden p-6 text-center sm:p-7"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-base font-bold">{ar ? business.nameAr : business.name}</p>
        <BrandMark className="h-9 w-9 shrink-0" />
      </div>

      <motion.span
        initial={step.celebrate && !reduced ? { scale: 0.3, rotate: -20 } : false}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ ...springs.bouncy, delay: 0.25 }}
        style={{ backgroundColor: "#2a1140", color: "#ffc629" }}
        className="mx-auto mt-3 flex h-20 w-20 items-center justify-center rounded-full"
      >
        <Gift className="h-10 w-10" />
      </motion.span>

      <h2 className="mt-4 text-3xl font-extrabold leading-tight">
        {ar ? "هديتك جاهزة" : "Your gift is ready"}
      </h2>
      <p data-testid="gift-name" className="mt-1 line-clamp-3 text-xl font-bold leading-snug [overflow-wrap:anywhere]">
        {names}
      </p>

      {onShow && (
        <button
          type="button"
          data-testid="show-gift"
          onClick={onShow}
          style={{ backgroundColor: "#2a1140", color: "#ffffff" }}
          className="mt-5 flex h-14 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full text-lg font-bold transition-transform active:scale-[0.98]"
        >
          <ScanLine className="h-5 w-5" />
          <span>{ar ? "ورّيها للكاشير" : "Show it to the cashier"}</span>
        </button>
      )}

      {/* Stamps already on the way to the next one */}
      {service ? (
        <p className="tnum mt-4 text-sm font-bold">
          {ar ? "رصيدك " : "You have "}
          <span data-testid="stamp-balance">{step.stamps}</span>
          {upcoming &&
            (ar
              ? ` · ${stampsLeft(upcoming.cost - step.stamps, locale)} على ${upcoming.title}`
              : ` · ${stampsLeft(upcoming.cost - step.stamps, locale)} for ${upcoming.title}`)}
        </p>
      ) : (
        step.stamps > 0 && (
          <div className="mt-5">
            <div aria-hidden className="flex flex-wrap justify-center gap-1.5">
              {Array.from({ length: step.required }, (_, i) => (
                <span
                  key={i}
                  style={{ boxShadow: "inset 0 0 0 1.5px rgba(42,17,64,.45)" }}
                  className="relative h-5 w-5 rounded-full"
                >
                  {i < step.stamps && (
                    <motion.span
                      initial={step.from !== undefined && i >= step.from && !reduced ? { scale: 3, opacity: 0 } : false}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ ...springs.bouncy, delay: 0.3 }}
                      className="absolute inset-0"
                    >
                      <StampShape className="h-full w-full" fill="#2a1140" />
                    </motion.span>
                  )}
                </span>
              ))}
            </div>
            <p className="mt-2 text-sm font-bold">
              {ar
                ? `${visitsLeft(step.required - step.stamps, locale)} على الهدية الجاية`
                : `${visitsLeft(step.required - step.stamps, locale)} to the next gift`}
            </p>
          </div>
        )
      )}
    </div>
  );
}

/** Little stamps thrown over the card once, when a gift is earned. */
export function GiftBurst() {
  const reduced = useReducedMotion();
  if (reduced) return null;
  const colors = ["#ffc629", "#ff6b4a", "#d9c8f2", "#46266a"];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-20">
      {Array.from({ length: 18 }, (_, i) => {
        const angle = (i / 18) * Math.PI * 2;
        const far = 130 + (i % 3) * 45;
        return (
          <motion.span
            key={i}
            initial={{ x: 0, y: 0, scale: 0.2, opacity: 0 }}
            animate={{
              x: Math.cos(angle) * far,
              y: [0, Math.sin(angle) * far, Math.sin(angle) * far + 90],
              scale: [0.2, 1, 0.9],
              opacity: [0, 1, 0],
              rotate: i % 2 ? 200 : -200,
            }}
            transition={{ duration: 1.5, delay: 0.3, ease: "easeOut" }}
            className="absolute left-1/2 top-[38%] -ml-2.5 -mt-2.5 h-5 w-5"
          >
            <StampShape className="h-full w-full" fill={colors[i % colors.length]} />
          </motion.span>
        );
      })}
    </div>
  );
}
