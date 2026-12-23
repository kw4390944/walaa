"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { History, LayoutGrid, LogOut, RefreshCw, SlidersHorizontal, Store, Wallet, type LucideIcon } from "lucide-react";
import { AdminProvider, useAdmin } from "@/components/admin/admin-context";
import { AdminSignIn } from "@/components/admin/sign-in";
import { BrandMark, ThemeToggle } from "@/components/brand-mark";
import { useAppState } from "@/lib/design-context";

/** The admin's pages, in the order of the menu */
const PAGES: { href: string; ar: string; en: string; icon: LucideIcon }[] = [
  { href: "/admin", ar: "الرئيسية", en: "Home", icon: LayoutGrid },
  { href: "/admin/shops", ar: "المحلات", en: "Shops", icon: Store },
  { href: "/admin/money", ar: "الفلوس", en: "Money", icon: Wallet },
  { href: "/admin/offer", ar: "العرض", en: "Offer", icon: SlidersHorizontal },
  { href: "/admin/system", ar: "السيستم", en: "System", icon: History },
];

function Frame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { locale, setLocale, signOutOwner } = useAppState();
  const { ar, loading, changed } = useAdmin();
  const isHere = (href: string) => (href === "/admin" ? pathname === href : pathname.startsWith(href));
  const signOut = ar ? "تسجيل خروج" : "Sign out";

  return (
    <div style={{ paddingTop: "var(--safe-top)", ["--tabbar-space" as string]: "calc(5rem + var(--safe-bottom))" }} className="min-h-dvh bg-[var(--bg-sheet)] pb-[var(--tabbar-space)] lg:flex lg:pb-0">
      <aside
        style={{ backgroundColor: "var(--bg-dock)", top: "var(--safe-top)", height: "calc(100dvh - var(--safe-top))" }}
        className="sticky hidden w-[232px] shrink-0 flex-col px-3 py-5 text-white lg:flex"
      >
        <div className="flex items-center gap-2.5 px-2 text-lg font-bold">
          <BrandMark className="h-9 w-9" />
          {ar ? "إدارة تاني" : "Tany admin"}
        </div>
        <nav aria-label={ar ? "صفحات الإدارة" : "Admin pages"} className="mt-7 flex flex-col gap-1">
          {PAGES.map((p) => {
            const on = isHere(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                aria-current={on ? "page" : undefined}
                style={on ? { backgroundColor: "var(--bg-dock-active)" } : undefined}
                className={`flex h-12 items-center gap-3 rounded-xl px-3 text-base font-bold ${on ? "text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white"}`}
              >
                <p.icon className="h-5 w-5 shrink-0" />
                {ar ? p.ar : p.en}
              </Link>
            );
          })}
        </nav>
        <button type="button" onClick={() => void signOutOwner()} className="mt-auto flex h-12 cursor-pointer items-center gap-3 rounded-xl px-3 text-base font-bold text-white/65 hover:bg-white/[0.06] hover:text-white">
          <LogOut className="h-5 w-5" />
          {signOut}
        </button>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between gap-2 px-4 pt-4 sm:px-8">
          <BrandMark className="h-9 w-9 lg:invisible" />
          <div className="flex items-center gap-2">
            <button type="button" onClick={changed} aria-label={ar ? "حدّث" : "Refresh"} data-testid="admin-refresh" className="btn-secondary h-11 w-11">
              <RefreshCw className={`h-4.5 w-4.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <ThemeToggle className="!h-11 !w-11" />
            <button type="button" onClick={() => setLocale(locale === "ar" ? "en" : "ar")} className="btn-secondary h-11 min-w-[46px] px-3 text-sm">
              {ar ? "EN" : "عربي"}
            </button>
            <button type="button" onClick={() => void signOutOwner()} aria-label={signOut} className="btn-secondary h-11 w-11 lg:hidden">
              <LogOut className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8">{children}</main>
      </div>

      <nav
        aria-label={ar ? "صفحات الإدارة" : "Admin pages"}
        data-testid="admin-bar"
        style={{
          backgroundColor: "var(--tabbar-bg)",
          borderColor: "var(--tabbar-border)",
          boxShadow: "var(--tabbar-shadow)",
          paddingBottom: "max(0.4rem, var(--safe-bottom))",
          gridTemplateColumns: `repeat(${PAGES.length}, minmax(0, 1fr))`,
        }}
        className="fixed inset-x-0 bottom-0 z-40 grid border-t px-1 pt-1.5 backdrop-blur-xl lg:hidden"
      >
        {PAGES.map((p) => {
          const on = isHere(p.href);
          return (
            <Link key={p.href} href={p.href} aria-current={on ? "page" : undefined} style={{ color: on ? "var(--tabbar-active-ink)" : "var(--tabbar-ink)" }} className="flex min-h-[54px] flex-col items-center justify-center gap-1">
              <span style={on ? { backgroundColor: "var(--tabbar-active-bg)" } : undefined} className="flex h-7 w-11 items-center justify-center rounded-full">
                <p.icon className="h-5 w-5" />
              </span>
              <span className="whitespace-nowrap text-[11px] font-bold leading-[1.4]">{ar ? p.ar : p.en}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { authReady, isAdminUser } = useAppState();
  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-sheet)]">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </div>
    );
  }
  if (!isAdminUser) return <AdminSignIn />;
  return (
    <AdminProvider>
      <Frame>{children}</Frame>
    </AdminProvider>
  );
}
