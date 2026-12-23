"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { LogOut, Sparkles } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { BrandMark, BrandWordmark, ThemeToggle } from "@/components/brand-mark";
import { IndustryEmblem } from "@/components/industry-icons";
import { Announcements } from "@/components/shop/announcement";
import { ViewBanner } from "@/components/shop/view-banner";
import { RenewStrip } from "@/components/shop/subscription";
import { WhatsAppAsk } from "@/components/shop/whatsapp-ask";
import { GiftFirst } from "@/components/shop/gift-first";
import { useDashboardNav } from "@/components/shop/use-nav";
import { closeShopView, currentView, VIEW_ONLY_EVENT } from "@/lib/shop-view";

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
  } = useAppState();
  const { all: navItems, bar: phoneItems, rest } = useDashboardNav();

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
      // Looking at a shop that can't be opened any more, or signed out meanwhile
      if (currentView()) return closeShopView();
      router.replace("/login");
    }
  }, [isLiveSupabase, authReady, isAdminUser, isOwnerAuthenticated, hasActiveAccess, router]);

  // Anyone who opens a page they may not use (or the shop doesn't have) goes to the first one they may
  const allowed = [...navItems.map((n) => n.href), ...(rest.length ? ["/dashboard/more"] : []), "/dashboard/help"];
  // A page inside a page (one customer) follows the page it is in
  const here = pathname.startsWith("/dashboard/customers/") ? "/dashboard/customers" : pathname;
  const allowedHere = allowed.includes(here);
  const first = allowed[0];
  useEffect(() => {
    if (isLiveSupabase && (!authReady || !hasActiveAccess)) return;
    if (allowedHere || !first) return;
    // The admin tapped "stamp" while only looking
    if (currentView() && here === "/dashboard/stamp") window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
    router.replace(first);
  }, [allowedHere, here, first, isLiveSupabase, authReady, hasActiveAccess, router]);

  if (isLiveSupabase && (!authReady || !isOwnerAuthenticated || !hasActiveAccess || isAdminUser || !activeBusiness)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-sheet)] p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </div>
    );
  }

  const isOwner = viewer.kind === "owner";
  // No customer can join before there is a gift, so it comes before everything but the owner's own pages
  const giftFirst =
    isLiveSupabase &&
    isOwner &&
    activeBusiness.stampMode !== "service" &&
    !activeBusiness.rewardTitleAr.trim() &&
    !["/dashboard/more", "/dashboard/account", "/dashboard/menu", "/dashboard/help"].includes(pathname);
  // Nothing to switch between: a cashier who only stamps gets the room instead of the bar
  const onlyStamps = navItems.length === 1 && navItems[0].href === "/dashboard/stamp";
  // The pages listed under "More" light up its tab
  const barPath = rest.some((n) => n.href === pathname) ? "/dashboard/more" : here;

  // The admin is looking at this shop: a strip on top, and "sign out" only goes back
  const view = currentView();
  const signOut = () => {
    if (view) return closeShopView();
    void signOutOwner().then(() => router.replace("/login"));
  };
  const signOutLabel = locale === "ar" ? "تسجيل خروج" : "Sign out";
  const shopName = locale === "ar" ? activeBusiness.nameAr : activeBusiness.name;

  const page = (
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
              const active = here === item.href;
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

        <div className="flex min-w-0 flex-1 flex-col overflow-x-clip bg-[var(--bg-sheet)]">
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
                className={`btn-secondary h-10 w-10 items-center justify-center lg:hidden ${rest.length ? "hidden" : "flex"}`}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <main className="w-full flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-10">
            <div className="mx-auto w-full max-w-[1440px]">
              {pathname !== "/dashboard/stamp" && <RenewStrip />}
              {pathname !== "/dashboard/stamp" && <Announcements />}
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
                {!allowedHere && navItems.length ? null : giftFirst ? <GiftFirst /> : children}
              </motion.div>
            </div>
          </main>
        </div>
      </div>

      <WhatsAppAsk />

      {/* Phone's bottom bar: five places, the stamp button raised in the middle */}
      {!onlyStamps && (
        <nav
          aria-label="Mobile bottom navigation"
          style={{
            backgroundColor: "var(--tabbar-bg)",
            borderColor: "var(--tabbar-border)",
            boxShadow: "var(--tabbar-shadow)",
            paddingBottom: "max(0.5rem, var(--safe-bottom))",
          }}
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t px-1 pt-2 backdrop-blur-xl lg:hidden"
        >
          <div className="mx-auto grid max-w-lg items-end" style={{ gridTemplateColumns: `repeat(${phoneItems.length}, minmax(0, 1fr))` }}>
            {phoneItems.map((item) => {
              const active = barPath === item.href;
              const Icon = item.icon;
              const big = item.href === "/dashboard/stamp";
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className="relative flex min-h-[54px] min-w-0 flex-col items-center justify-end gap-1 pb-1"
                  style={{ color: active ? "var(--tabbar-active-ink)" : "var(--tabbar-ink)" }}
                >
                  {big ? (
                    <span
                      style={{ backgroundColor: "#ffc629", color: "#2a1140", boxShadow: "0 6px 16px rgb(42 17 64 / 0.28)" }}
                      className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full"
                    >
                      <Icon className="h-7 w-7" strokeWidth={2.2} />
                    </span>
                  ) : (
                    <span className="relative flex h-7 w-12 items-center justify-center">
                      {active && (
                        <motion.span
                          layoutId="mobile-bottom-morph-pill"
                          transition={springs.pill}
                          style={{ backgroundColor: "var(--tabbar-active-bg)" }}
                          className="absolute inset-0 rounded-full"
                        />
                      )}
                      <Icon className="relative z-10 h-[21px] w-[21px]" strokeWidth={active ? 2.3 : 1.9} />
                    </span>
                  )}
                  <span className="max-w-full whitespace-nowrap text-[11px] font-bold leading-[1.4] sm:text-xs">{item.short}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
  if (!view) return page;
  return (
    <div style={{ ["--page-top" as string]: "var(--safe-top)" }}>
      <ViewBanner view={view} ar={locale === "ar"} />
      <div style={{ ["--safe-top" as string]: "calc(var(--page-top) + 3rem)" }}>{page}</div>
    </div>
  );
}
