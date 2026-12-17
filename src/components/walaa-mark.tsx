"use client";

import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Moon, Sun } from "lucide-react";
import { useAppState } from "@/lib/design-context";

/**
 * Bespoke Walaa brand mark — 100% transparent PNG with zero background behind it.
 * Automatically adapts dark charcoal ribbon vs crisp white/platinum ribbon while preserving the warm gold dot.
 */
export function WalaaMark({
  className = "h-8 w-8",
  variant = "auto",
}: {
  className?: string;
  variant?: "auto" | "light" | "dark";
}) {
  const { direction } = useAppState();
  const useLightInk =
    variant === "light" || (variant === "auto" && direction === "nocturne");

  return (
    <img
      src={useLightInk ? "/icons/walaa-logo-light.png" : "/icons/walaa-logo-dark.png"}
      alt="Walaa"
      className={`${className} object-contain select-none`}
    />
  );
}

/**
 * Zero-latency icon-only Bright/Dark toggle.
 * DOM theme switches synchronously in 0ms; icon morphs cleanly in 120ms without blocking.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { direction, setDirection, locale } = useAppState();
  const reduced = useReducedMotion();
  const isDark = direction === "nocturne";

  return (
    <button
      type="button"
      onClick={() => setDirection(isDark ? "daylight" : "nocturne")}
      aria-label={
        locale === "ar"
          ? isDark
            ? "الوضع النهاري"
            : "الوضع الليلي"
          : isDark
            ? "Switch to light mode"
            : "Switch to dark mode"
      }
      style={{
        backgroundColor: "var(--bg-subtle)",
        color: "var(--ink)",
      }}
      className={`relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full active:scale-95 ${className}`}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {isDark ? (
          <motion.span
            key="sun"
            initial={reduced ? { opacity: 0 } : { opacity: 0, rotate: -60, scale: 0.7 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, rotate: 60, scale: 0.7 }}
            transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center justify-center"
          >
            <Sun className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </motion.span>
        ) : (
          <motion.span
            key="moon"
            initial={reduced ? { opacity: 0 } : { opacity: 0, rotate: 60, scale: 0.7 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, rotate: -60, scale: 0.7 }}
            transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center justify-center"
          >
            <Moon className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
