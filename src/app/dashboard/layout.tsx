"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Bell, LayoutGrid, LogOut, QrCode, Sparkles, Users } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { ThemeToggle, WalaaMark } from "@/components/walaa-mark";
import { IndustryEmblem } from "@/components/industry-icons";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const reduced = useReducedMotion();
  const {
    locale,
    setLocale,
    activeBusiness,
    isLiveSupabase,
    authReady,
    isOwnerAuthenticated,
    hasActiveAccess,
    isAdminUser,
    signOutOwner,
    actionError,
    clearActionError,
  } = useAppState();

  // The owner's home-screen icon opens the dashboard, not the customer start page
  useEffect(() => {
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]');
    const previous = Array.from(links, (l) => l.getAttribute("href"));
    links.forEach((l) => l.setAttribute("href", "/dashboard.webmanifest"));
    const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const prevTitle = title?.getAttribute("content") ?? null;
    title?.setAttribute("content", "ولاء المحل");
    return () => {
      links.forEach((l, i) => l.setAttribute("href", previous[i] ?? "/manifest.webmanifest"));
      if (title && prevTitle !== null) title.setAttribute("content", prevTitle);
    };
  }, []);

  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(clearActionError, 6000);
    return () => window.clearTimeout(timer);
  }, [actionError, clearActionError]);
  const t = getCopy(locale);

  useEffect(() => {
    if (!isLiveSupabase || !authReady) return;
    if (isAdminUser) {
      router.replace("/admin");
      return;
    }
    if (!isOwnerAuthenticated || !hasActiveAccess) {
      router.replace("/login");
    }
  }, [isLiveSupabase, authReady, isAdminUser, isOwnerAuthenticated, hasActiveAccess, router]);

  if (isLiveSupabase && (!authReady || !isOwnerAuthenticated || !hasActiveAccess || isAdminUser || !activeBusiness)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-sheet)] p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </div>
    );
  }

  // Unified 5-tab navigation (exact parity across desktop vertical dock & mobile full-width bottom bar)
  const navItems = [
    { href: "/dashboard", label: t.dashboard.overview, shortAr: "الرئيسية", shortEn: "Home", icon: LayoutGrid },
    { href: "/dashboard/stamp", label: t.screens.staff, shortAr: "الختم", shortEn: "Stamp", icon: Sparkles },
    { href: "/dashboard/customers", label: t.dashboard.customers, shortAr: "العملاء", shortEn: "Clients", icon: Users },
    { href: "/dashboard/program", label: t.dashboard.program, shortAr: "البرنامج", shortEn: "Card", icon: QrCode },
    { href: "/dashboard/reminders", label: t.dashboard.reminders, shortAr: "التنبيهات", shortEn: "Alerts", icon: Bell },
  ];

  return (
    <div className="min-h-dvh bg-[var(--bg-sheet)] pb-24 lg:bg-transparent lg:p-6 lg:pb-6">
      {/* Mobile (<lg): Pure full-bleed edge-to-edge native app (zero dark bezel/outline).
          Desktop (lg+): Cohesive matte-black vertical dock rail + pure white rounded sheet. */}
      <div className="mx-auto flex min-h-dvh max-w-[1380px] flex-col overflow-hidden lg:min-h-[calc(100dvh-48px)] lg:flex-row lg:rounded-[28px] lg:bg-[var(--bg-dock)] lg:p-2 lg:shadow-[var(--shadow-sheet)]">
        {/* Slim Matte-Dark Vertical Icon Dock (Desktop) */}
        <aside className="no-print hidden w-[78px] shrink-0 flex-col items-center justify-between py-3 lg:flex lg:sticky lg:top-0 lg:max-h-[calc(100dvh-64px)]">
          <div className="flex flex-col items-center gap-5">
            {/* Bespoke Transparent Walaa Logo — Zero Background Behind It */}
            <Link
              href="/dashboard"
              aria-label={t.brand}
              className="flex h-11 w-11 items-center justify-center transition-transform duration-150 hover:scale-105"
            >
              <WalaaMark variant="light" className="h-10 w-10" />
            </Link>

            {/* Unified 5-Tab Icon Navigation with Smooth Spring Morph Pill */}
            <nav aria-label="Dashboard navigation" className="flex flex-col items-center gap-2">
              {navItems.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    className="relative flex h-11 w-11 items-center justify-center rounded-2xl text-white/60 transition-colors hover:text-white"
                  >
                    {active && (
                      <motion.span
                        layoutId="dock-active-indicator"
                        transition={springs.pill}
                        style={{ backgroundColor: "var(--bg-dock-active)" }}
                        className="absolute inset-0 rounded-2xl"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-5 w-5 ${active ? "text-white" : ""}`}
                      strokeWidth={active ? 2.2 : 1.8}
                    />
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Sign Out Button */}
          <button
            type="button"
            onClick={() => {
              void signOutOwner().then(() => router.push("/login"));
            }}
            title={locale === "ar" ? "تسجيل خروج" : "Sign out"}
            aria-label={locale === "ar" ? "تسجيل خروج" : "Sign out"}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl text-white/50 transition-colors hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-5 w-5" strokeWidth={1.8} />
          </button>
        </aside>

        {/* Full-bleed on Mobile; Rounded Pure-White / Obsidian Inner Sheet on Desktop */}
        <div
          style={{
            backgroundColor: "var(--bg-sheet)",
          }}
          className="flex min-w-0 flex-1 flex-col overflow-x-hidden lg:rounded-[22px]"
        >
          {/* Single-Row Top Utility Bar Inside Sheet (Registered Shop Identity Only — No Switcher) */}
          <div className="no-print flex items-center justify-between gap-2 px-4 pt-4 sm:px-8 sm:pt-7">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Link
                href="/dashboard"
                aria-label={t.brand}
                className="flex h-10 w-10 shrink-0 items-center justify-center transition-transform duration-150 active:scale-95 lg:hidden"
              >
                <WalaaMark variant="auto" className="h-9 w-9" />
              </Link>

              {/* Registered Business Identity Badge — Auto-shrinks cleanly, never collides with controls */}
              <div
                style={{ backgroundColor: "var(--bg-subtle)" }}
                className="flex h-10 min-w-0 max-w-full items-center gap-2 rounded-full pe-3 ps-1.5 text-sm font-bold text-[var(--ink)] sm:h-11 sm:gap-2.5 sm:pe-4 sm:ps-2 sm:text-[15px]"
              >
                <span
                  style={{
                    backgroundColor: "var(--bg-dock)",
                    color: "#FFFFFF",
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8"
                >
                  <IndustryEmblem category={activeBusiness.category} className="h-4 w-4" />
                </span>
                <span className="min-w-0 truncate">
                  {locale === "ar" ? activeBusiness.nameAr : activeBusiness.name}
                </span>
              </div>
            </div>

            {/* Right Controls: Quick Stamp (desktop) + Instant Morphing Sun/Moon + Language */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {pathname !== "/dashboard/stamp" && (
                <Link
                  href="/dashboard/stamp"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent-soft-ink)",
                  }}
                  className="hidden h-10 items-center gap-2 rounded-full px-4 text-sm font-bold transition-transform hover:scale-[1.02] sm:inline-flex"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{t.screens.staff}</span>
                </Link>
              )}
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
                className="btn-secondary h-10 min-w-[46px] px-3 text-sm"
              >
                {locale === "ar" ? "EN" : "عربي"}
              </button>
              <button
                type="button"
                onClick={() => {
                  void signOutOwner().then(() => router.replace("/login"));
                }}
                title={locale === "ar" ? "تسجيل خروج" : "Sign out"}
                aria-label={locale === "ar" ? "تسجيل خروج" : "Sign out"}
                className="btn-secondary flex h-10 w-10 items-center justify-center lg:hidden"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Animated Phase Content Area */}
          <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8">
            {actionError && (
              <div
                role="alert"
                style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
                className="no-print sticky top-2 z-50 mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold shadow-sm"
              >
                <span>{actionError}</span>
                <button type="button" onClick={clearActionError} className="shrink-0 underline">
                  {locale === "ar" ? "إغلاق" : "Dismiss"}
                </button>
              </div>
            )}
            <motion.div
              key={pathname}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={springs.gentle}
            >
              {children}
            </motion.div>
          </main>
        </div>
      </div>

      {/* Full-Width Native-Style Mobile Bottom Tab Bar (5 Spacious Tabs, Impossible to Miss) */}
      <nav
        aria-label="Mobile bottom navigation"
        style={{
          backgroundColor: "var(--tabbar-bg)",
          borderColor: "var(--tabbar-border)",
          boxShadow: "var(--tabbar-shadow)",
          paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
        }}
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t px-2 pt-2 backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 items-center gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="relative flex h-[54px] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 transition-colors"
                style={{
                  color: active ? "var(--tabbar-active-ink)" : "var(--tabbar-ink)",
                }}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-bottom-morph-pill"
                    transition={springs.pill}
                    style={{ backgroundColor: "var(--tabbar-active-bg)" }}
                    className="absolute inset-0 rounded-2xl"
                  />
                )}
                <Icon
                  className="relative z-10 h-[21px] w-[21px] shrink-0"
                  strokeWidth={active ? 2.3 : 1.9}
                />
                <span className="relative z-10 max-w-full truncate text-[11px] font-bold leading-none sm:text-xs">
                  {locale === "ar" ? item.shortAr : item.shortEn}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
