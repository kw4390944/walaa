"use client";

import { Bell, ChartColumn, CircleHelp, CreditCard, History, LayoutGrid, MapPinned, MoreHorizontal, QrCode, Sparkles, Store, UserCog, UserRound, Users, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { useAppState } from "@/lib/design-context";
import { currentView } from "@/lib/shop-view";

export interface NavItem {
  href: string;
  label: string;
  /** Short name for the phone's bar */
  short: string;
  icon: LucideIcon;
  show: boolean;
}

/**
 * The dashboard's pages, limited to what this person may open and what the shop has.
 * The phone's bar holds `bar` (stamp in the middle); the "More" page lists `rest`.
 */
export function useDashboardNav() {
  const { locale, viewer, can, features, isLiveSupabase } = useAppState();
  const ar = locale === "ar";
  const t = getCopy(locale);
  const isOwner = viewer.kind === "owner";
  const menuOn = features.menu || features.service_stamps;
  const item = (href: string, label: string, short: string, icon: LucideIcon, show: boolean): NavItem => ({ href, label, short, icon, show });

  const home = item("/dashboard", t.dashboard.overview, ar ? "الرئيسية" : "Home", LayoutGrid, can("view_reports"));
  const customers = item("/dashboard/customers", ar ? "الزباين" : "Customers", ar ? "الزباين" : "Customers", Users, can("view_customers"));
  const stamp = item("/dashboard/stamp", t.screens.staff, ar ? "ختم" : "Stamp", Sparkles, !currentView() && (can("stamp") || can("redeem") || can("add_customers")));
  const card = item("/dashboard/program", ar ? "الكارت" : "Card", ar ? "الكارت" : "Card", CreditCard, can("edit_settings"));
  const rest = [
    // The sample shop has no visits to count
    item("/dashboard/reports", ar ? "التقارير" : "Reports", "", ChartColumn, isLiveSupabase && can("view_reports")),
    item("/dashboard/poster", ar ? "البوستر" : "Poster", "", QrCode, can("edit_settings")),
    item("/dashboard/reminders", t.dashboard.reminders, "", Bell, features.reminders && (can("send_reminders") || can("edit_settings"))),
    item("/dashboard/menu", ar ? "المنيو والهدايا" : "Menu & gifts", "", UtensilsCrossed, menuOn && can("edit_settings")),
    item("/dashboard/team", ar ? "الفريق" : "Team", "", UserCog, isOwner && features.staff),
    item("/dashboard/branches", ar ? "الفروع" : "Branches", "", MapPinned, isLiveSupabase && isOwner),
    item("/dashboard/activity", ar ? "سجل النشاط" : "Activity log", "", History, can("view_reports")),
    item("/dashboard/account", isOwner ? (ar ? "حسابي" : "My account") : ar ? "بيانات المحل" : "Shop details", "", isOwner ? UserRound : Store, isOwner || can("edit_settings")),
  ].filter((n) => n.show);
  // Someone who only stamps keeps a screen without a bar; their way to the help page is in "My account"
  if (isLiveSupabase && (rest.length || customers.show || home.show)) rest.push(item("/dashboard/help", ar ? "إزاي؟" : "How to", "", CircleHelp, true));
  const more = item("/dashboard/more", ar ? "المزيد" : "More", ar ? "المزيد" : "More", MoreHorizontal, rest.length > 0);

  const all = [home, stamp, customers, card, ...rest].filter((n) => n.show);
  const bar = [home, customers, stamp, card, more].filter((n) => n.show);
  return { all, bar, rest };
}
