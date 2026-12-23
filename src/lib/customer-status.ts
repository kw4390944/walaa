import type { CustomerFilter, CustomerStatus } from "./api/customers";
import type { Locale } from "./types";

const STATUS: Record<CustomerStatus, { ar: string; en: string; bg: string; ink: string }> = {
  pending: { ar: "لسه ماجاش", en: "Not in yet", bg: "var(--bg-subtle)", ink: "var(--ink-muted)" },
  new: { ar: "جديد", en: "New", bg: "var(--tile-lavender)", ink: "var(--tile-lavender-ink)" },
  regular: { ar: "منتظم", en: "Regular", bg: "var(--positive-soft)", ink: "var(--positive)" },
  late: { ar: "متأخر", en: "Late", bg: "var(--warning-soft)", ink: "var(--warning)" },
  away: { ar: "غايب", en: "Away", bg: "var(--danger-soft)", ink: "var(--danger)" },
};

export function customerStatus(raw: unknown, locale: Locale) {
  const s = STATUS[raw as CustomerStatus] ?? STATUS.regular;
  return { label: locale === "ar" ? s.ar : s.en, style: { backgroundColor: s.bg, color: s.ink } };
}

export const CUSTOMER_FILTERS: { key: CustomerFilter; ar: string; en: string }[] = [
  { key: "all", ar: "الكل", en: "All" },
  { key: "new", ar: "جديد", en: "New" },
  { key: "regular", ar: "منتظم", en: "Regular" },
  { key: "late", ar: "متأخر", en: "Late" },
  { key: "away", ar: "غايب", en: "Away" },
  { key: "gift", ar: "هديته جاهزة", en: "Gift ready" },
  { key: "hidden", ar: "متشال", en: "Removed" },
];
