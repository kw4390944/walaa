"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { useAppState } from "@/lib/design-context";
import { forgetCard, getSavedCardToken } from "@/lib/card-storage";
import { unsubscribeCardFromPush } from "@/lib/push-client";
import { BrandMark, BrandWordmark, ThemeToggle } from "./brand-mark";

/** Customer "log out": take the card off this phone (it stays safe on the shop's side). */
async function logOutCustomer(slug: string) {
  const token = getSavedCardToken(slug);
  // Stop this phone's alerts for the card; never block leaving on it
  if (token) {
    await Promise.race([
      unsubscribeCardFromPush(token).catch(() => false),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  }
  forgetCard(slug);
  try {
    // Drop the offline copy of the card page too
    const cache = await caches.open("walaa-pages-v2");
    await cache.delete(`${window.location.origin}/card/${slug}`);
  } catch {
    // no cache support: nothing to drop
  }
  window.location.replace(`/join/${slug}`);
}

/**
 * Minimal standalone top bar shown ONLY on /login and public customer pages
 * (/card/[slug], /join/[slug]). Never exposes /dashboard or /admin navigation.
 */
export function StudioBar({ auto = false }: { auto?: boolean }) {
  const pathname = usePathname();
  const { locale, setLocale } = useAppState();
  const t = getCopy(locale);
  const ar = locale === "ar";
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Signing up needs no extras: the phone itself decides between light and dark
  const joining = pathname.startsWith("/join/");
  const cardSlug = /^\/card\/([a-z0-9-]+)\/?$/.exec(pathname)?.[1] ?? null;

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
          <BrandWordmark locale={locale} className={ar ? "h-6" : "h-3.5"} />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {cardSlug && (
            <button
              type="button"
              data-testid="customer-logout"
              onClick={() => setConfirming(true)}
              title={ar ? "تسجيل خروج" : "Log out"}
              aria-label={ar ? "تسجيل خروج" : "Log out"}
              className="btn-secondary flex h-10 w-10 items-center justify-center"
            >
              <LogOut className="h-4 w-4 rtl:-scale-x-100" />
            </button>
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

      {confirming && cardSlug && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-title"
          data-testid="customer-logout-dialog"
          onClick={() => !leaving && setConfirming(false)}
          style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: "var(--bg-sheet)" }}
            className="m-3 w-full max-w-sm rounded-3xl p-6 shadow-xl"
          >
            <h2 id="logout-title" className="text-lg font-bold text-[var(--ink)]">
              {ar ? "تسجيل خروج من البطاقة؟" : "Log out of your card?"}
            </h2>
            <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-sm font-medium leading-relaxed">
              {ar
                ? "البطاقة هتتشال من الموبايل ده، والتنبيهات هتقف عليه. أختامك محفوظة عند المحل، ولو عايز ترجعها اطلب من المحل يبعتلك رابط بطاقتك. لو ضايف البطاقة للشاشة الرئيسية امسح الأيقونة كمان."
                : "Your card will be removed from this phone and its alerts will stop here. Your stamps stay safe with the shop; to get the card back, ask the shop to send you your card link. If you added it to your home screen, delete that icon too."}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                data-testid="customer-logout-confirm"
                disabled={leaving}
                onClick={() => {
                  setLeaving(true);
                  void logOutCustomer(cardSlug);
                }}
                style={{ backgroundColor: "var(--danger)", color: "#fff" }}
                className="h-11 flex-1 rounded-full text-sm font-bold disabled:opacity-60"
              >
                {leaving ? (ar ? "جاري الخروج…" : "Logging out…") : ar ? "تسجيل خروج" : "Log out"}
              </button>
              <button
                type="button"
                disabled={leaving}
                onClick={() => setConfirming(false)}
                className="btn-secondary h-11 flex-1 text-sm"
              >
                {ar ? "إلغاء" : "Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
