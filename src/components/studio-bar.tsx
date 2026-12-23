"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CARDS_CHANGED, listSavedCards } from "@/lib/card-storage";
import { useAppState } from "@/lib/design-context";
import { BrandMark, BrandWordmark, ThemeToggle } from "./brand-mark";

/**
 * Minimal standalone top bar shown ONLY on /login and public customer pages
 * (/card/[slug], /join/[slug]). Never exposes /dashboard or /admin navigation.
 */
export function StudioBar({ auto = false }: { auto?: boolean }) {
  const pathname = usePathname();
  const { locale, setLocale } = useAppState();
  // Signing up needs no extras: the phone itself decides between light and dark
  const joining = pathname.startsWith("/join/");
  const onCard = pathname.startsWith("/card/");
  const [manyCards, setManyCards] = useState(false);

  // One card needs no list
  useEffect(() => {
    if (!onCard) return;
    const count = () => setManyCards(listSavedCards().length > 1);
    count();
    window.addEventListener(CARDS_CHANGED, count);
    return () => window.removeEventListener(CARDS_CHANGED, count);
  }, [onCard]);

  // Dashboard, Admin Control Room and the landing page have their own headers
  if (
    auto &&
    (pathname.startsWith("/dashboard") || pathname.startsWith("/admin") || pathname === "/start" || pathname === "/")
  ) {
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
          <BrandMark className="h-8 w-8 shrink-0" />
          <BrandWordmark locale={locale} className={locale === "ar" ? "h-6" : "h-3.5"} />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onCard && manyCards && (
            <Link href="/cards" data-testid="my-cards" className="btn-secondary h-10 px-3 text-sm">
              {locale === "ar" ? "كروتي" : "My cards"}
            </Link>
          )}
          {!joining && <ThemeToggle />}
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
