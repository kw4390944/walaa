"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { getCopy } from "@/lib/i18n";
import { useAppState } from "@/lib/design-context";
import { ThemeToggle, WalaaMark } from "./walaa-mark";

/**
 * Minimal standalone top bar shown ONLY on /login and public customer pages
 * (/card/[slug], /join/[slug]). Never exposes /dashboard or /admin navigation.
 */
export function StudioBar() {
  const pathname = usePathname();
  const { locale, setLocale } = useAppState();
  const t = getCopy(locale);

  // Dashboard & Admin Control Room own their dedicated shells
  if (pathname.startsWith("/dashboard") || pathname.startsWith("/admin")) {
    return null;
  }

  return (
    <header
      data-testid="top-bar"
      style={{ paddingTop: "calc(var(--safe-top) + 0.75rem)" }}
      className="no-print sticky top-0 z-40 px-4 sm:px-6"
    >
      <div
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-sheet) 92%, transparent)",
          boxShadow: "0 4px 20px -10px rgba(17, 24, 39, 0.08)",
        }}
        className="mx-auto flex h-14 max-w-xl items-center justify-between gap-2 rounded-full px-3 backdrop-blur-md sm:px-4"
      >
        <div className="flex shrink-0 items-center gap-2 ps-1 text-sm font-bold text-[var(--ink)]">
          <WalaaMark variant="auto" className="h-7 w-7 shrink-0" />
          <span>{t.brand}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="btn-secondary h-10 min-w-[46px] px-3 text-sm"
          >
            {locale === "ar" ? "EN" : "عربي"}
          </button>
        </div>
      </div>
    </header>
  );
}
