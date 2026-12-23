"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Bell, LayoutGrid, LogOut, QrCode, Sparkles, UserCog, Users, UtensilsCrossed } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { BrandMark, BrandWordmark, ThemeToggle } from "@/components/brand-mark";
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
    viewer,
    can,
    features,
  } = useAppState();
  const menuOn = features.menu || features.service_stamps;

  // The owner's home-screen icon opens the dashboard, not the customer start page
  useEffect(() => {
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]');
    const previous = Array.from(links, (l) => l.getAttribute("href"));
    links.forEach((l) => l.setAttribute("href", "/dashboard.webmanifest"));
    const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const prevTitle = title?.getAttribute("content") ?? null;
    title?.setAttribute("content", "تاني للمحل");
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

  // Staff who open a page they may not use go to the first one they may
  useEffect(() => {
    if (isLiveSupabase && (!authReady || !hasActiveAccess)) return;
    const allowed: [string, boolean][] = [
      ["/dashboard", can("view_reports")],
      ["/dashboard/stamp", can("stamp") || can("redeem") || can("add_customers")],
      ["/dashboard/customers", can("view_customers")],
      ["/dashboard/program", can("edit_settings")],
      ["/dashboard/reminders", can("send_reminders") || can("edit_settings") || can("view_reports")],
      ["/dashboard/team", viewer.kind === "owner" && features.staff],
      ["/dashboard/menu", menuOn && can("edit_settings")],
    ];
    const here = allowed.find(([href]) => href === pathname);
    if (here && !here[1]) {
      const first = allowed.find(([, ok]) => ok);
      if (first) router.replace(first[0]);
    }
  }, [pathname, can, viewer.kind, features.staff, menuOn, isLiveSupabase, authReady, hasActiveAccess, router]);

  if (isLiveSupabase && (!authReady || !isOwnerAuthenticated || !hasActiveAccess || isAdminUser || !activeBusiness)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-sheet)] p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </div>
    );
  }

  const isOwner = viewer.kind === "owner";
  // Same tabs on the desktop sidebar and the phone's bottom bar; staff only see what they may use
  const navItems = [
    { href: "/dashboard", label: t.dashboard.overview, shortAr: "الرئيسية", shortEn: "Home", icon: LayoutGrid, show: can("view_reports") },
    { href: "/dashboard/stamp", label: t.screens.staff, shortAr: "الختم", shortEn: "Stamp", icon: Sparkles, show: can("stamp") || can("redeem") || can("add_customers") },
    { href: "/dashboard/customers", label: t.dashboard.customers, shortAr: "العملاء", shortEn: "Clients", icon: Users, show: can("view_customers") },
    { href: "/dashboard/program", label: t.dashboard.program, shortAr: "البرنامج", shortEn: "Card", icon: QrCode, show: can("edit_settings") },
    { href: "/dashboard/reminders", label: t.dashboard.reminders, shortAr: "التنبيهات", shortEn: "Alerts", icon: Bell, show: can("send_reminders") || can("edit_settings") || can("view_reports") },
    { href: "/dashboard/menu", label: locale === "ar" ? "المنيو والهدايا" : "Menu & gifts", shortAr: "المنيو", shortEn: "Menu", icon: UtensilsCrossed, show: menuOn && can("edit_settings"), phone: false },
    { href: "/dashboard/team", label: locale === "ar" ? "الفريق" : "Team", shortAr: "الفريق", shortEn: "Team", icon: UserCog, show: isOwner && features.staff },
  ].filter((n) => n.show);
  // The phone's bottom bar has room for six; the menu editor is reached from the Card page there
  const phoneItems = navItems.filter((n) => n.phone !== false);
  // Nothing to switch between: a cashier who only stamps gets the room instead of the bar
  const onlyStamps = navItems.length === 1 && navItems[0].href === "/dashboard/stamp";
  const allowedHere = navItems.some((n) => n.href === pathname);

  const signOut = () => {
    void signOutOwner().then(() => router.replace("/login"));
  };
  const signOutLabel = locale === "ar" ? "تسجيل خروج" : "Sign out";
  const shopName = locale === "ar" ? activeBusiness.nameAr : activeBusiness.name;

  return (
    <div
      style={{ paddingTop: "var(--safe-top)", ["--tabbar-space" as string]: onlyStamps ? "var(--safe-bottom)" : "calc(6rem + var(--safe-bottom))" }}
      className="min-h-dvh bg-[var(--bg-sheet)] pb-[var(--tabbar-space)] lg:pb-0"
    >
      <div
        style={onlyStamps ? { minHeight: "calc(100dvh - var(--safe-top) - var(--tabbar-space))" } : undefined}
        className={`flex flex-col lg:flex-row ${onlyStamps ? "" : "min-h-dvh"}`}
      >
        {/* Desktop / large tablet: full-height sidebar with labelled links */}
        <aside
          data-testid="dashboard-sidebar"
          style={{ backgroundColor: "var(--bg-dock)", top: "var(--safe-top)", height: "calc(100dvh - var(--safe-top))" }}
          className="no-print sticky hidden w-[232px] shrink-0 flex-col px-3 py-5 text-white lg:flex xl:w-[256px]"
        >
          <Link href="/dashboard" className="flex items-center gap-2.5 px-2" aria-label={t.brand}>
            <BrandMark className="h-9 w-9" />
            <BrandWordmark locale={locale} className={locale === "ar" ? "h-7" : "h-4"} />
          </Link>

          <div className="mt-6 flex items-center gap-2.5 rounded-2xl bg-white/[0.07] p-2.5">
            <span
              style={{ backgroundColor: "var(--dock-logo-bg)", color: "var(--dock-logo-ink)" }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            >
              <IndustryEmblem category={activeBusiness.category} className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{shopName}</span>
              {!isOwner && (
                <span data-testid="viewer-name" className="block truncate text-xs font-semibold text-white/60">
                  {viewer.name}
                  {viewer.staffRole ? ` · ${locale === "ar" ? (viewer.staffRole === "manager" ? "مدير" : "كاشير") : viewer.staffRole === "manager" ? "Manager" : "Cashier"}` : ""}
                </span>
              )}
            </span>
          </div>

          <nav aria-label="Dashboard navigation" className="mt-6 flex flex-col gap-1">
            {navItems.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-bold transition-colors ${
                    active ? "text-white" : "text-white/60 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="dock-active-indicator"
                      transition={springs.pill}
                      style={{ backgroundColor: "var(--bg-dock-active)" }}
                      className="absolute inset-0 rounded-xl"
                    />
                  )}
                  <Icon className="relative z-10 h-5 w-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                  <span className="relative z-10 truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto flex flex-col gap-1 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={signOut}
              className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-bold text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.8} />
              <span>{signOutLabel}</span>
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden bg-[var(--bg-sheet)]">
          {/* Top bar */}
          <div className="no-print flex items-center justify-between gap-2 px-4 pt-4 sm:px-8 sm:pt-6 lg:border-b lg:border-[var(--border)] lg:px-10 lg:pb-4 lg:pt-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Link
                href="/dashboard"
                aria-label={t.brand}
                className="flex h-10 w-10 shrink-0 items-center justify-center transition-transform duration-150 active:scale-95 lg:hidden"
              >
                <BrandMark className="h-9 w-9" />
              </Link>

              {/* Shop identity (the sidebar shows it on desktop) */}
              <div
                style={{ backgroundColor: "var(--bg-subtle)" }}
                className="flex h-10 min-w-0 max-w-full items-center gap-2 rounded-full pe-3 ps-1.5 text-sm font-bold text-[var(--ink)] sm:h-11 sm:gap-2.5 sm:pe-4 sm:ps-2 sm:text-[15px] lg:hidden"
              >
                <span
                  style={{ backgroundColor: "var(--bg-dock)", color: "#FFFFFF" }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8"
                >
                  <IndustryEmblem category={activeBusiness.category} className="h-4 w-4" />
                </span>
                <span className="min-w-0 truncate">
                  {shopName}
                  {!isOwner && viewer.name ? <span className="font-semibold text-[var(--ink-muted)]"> · {viewer.name}</span> : null}
                </span>
              </div>

            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {pathname !== "/dashboard/stamp" && navItems.some((n) => n.href === "/dashboard/stamp") && (
                <Link
                  href="/dashboard/stamp"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-soft-ink)" }}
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
                onClick={signOut}
                title={signOutLabel}
                aria-label={signOutLabel}
                className="btn-secondary flex h-10 w-10 items-center justify-center lg:hidden"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <main className="w-full flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-10">
            <div className="mx-auto w-full max-w-[1440px]">
              {actionError && (
                <div
                  role="alert"
                  style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)", top: "calc(var(--safe-top) + 0.5rem)" }}
                  className="no-print sticky z-50 mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold shadow-sm"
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
                {allowedHere || !navItems.length ? children : null}
              </motion.div>
            </div>
          </main>
        </div>
      </div>

      {/* Full-Width Native-Style Mobile Bottom Tab Bar (5 Spacious Tabs, Impossible to Miss) */}
      {!onlyStamps && (
        <nav
          aria-label="Mobile bottom navigation"
          style={{
            backgroundColor: "var(--tabbar-bg)",
            borderColor: "var(--tabbar-border)",
            boxShadow: "var(--tabbar-shadow)",
            paddingBottom: "max(0.5rem, var(--safe-bottom))",
          }}
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t px-2 pt-2 backdrop-blur-xl lg:hidden"
        >
          <div
            className="mx-auto grid max-w-lg items-center gap-1"
            style={{ gridTemplateColumns: `repeat(${phoneItems.length}, minmax(0, 1fr))` }}
          >
            {phoneItems.map((item) => {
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
      )}
    </div>
  );
}
