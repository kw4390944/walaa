import React from "react";
import { formatPrice, groupBySection } from "@/lib/catalog";
import type { Locale, ShopGift, ShopService } from "@/lib/types";

/** Read-only menu grouped by section; used on the shop's public pages and the editor preview */
export function MenuList({
  services,
  locale,
  showStamps = false,
  dark = false,
}: {
  services: ShopService[];
  locale: Locale;
  showStamps?: boolean;
  dark?: boolean;
}) {
  const isRtl = locale === "ar";
  const visible = services.filter((s) => s.showInMenu);
  const ink = dark ? "text-white" : "text-[var(--ink)]";
  const muted = dark ? "text-white/60" : "text-[var(--ink-muted)]";
  if (visible.length === 0) {
    return <p className={`text-sm ${muted}`}>{isRtl ? "لسه مفيش خدمات" : "No services yet"}</p>;
  }
  return (
    <div className="space-y-5" data-testid="menu-list">
      {groupBySection(visible).map((g) => (
        <div key={g.section ?? "_"}>
          {g.section && <h3 className={`mb-2 text-sm font-extrabold ${ink}`}>{g.section}</h3>}
          <ul className="space-y-2.5">
            {g.items.map((s) => {
              const price = formatPrice(s.price, locale);
              return (
                <li key={s.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`text-base font-bold ${ink}`}>{s.name}</p>
                    {s.description && <p className={`mt-0.5 text-sm ${muted}`}>{s.description}</p>}
                  </div>
                  <div className="shrink-0 text-end">
                    {price && <p className={`tnum text-base font-bold ${ink}`}>{price}</p>}
                    {showStamps && s.stamps > 0 && (
                      <p className={`tnum text-xs font-semibold ${muted}`}>
                        {isRtl ? `+${s.stamps} ختم` : `+${s.stamps} stamp${s.stamps === 1 ? "" : "s"}`}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Gifts the shop offers, with how close this customer is */
export function GiftList({
  gifts,
  balance,
  locale,
  dark = false,
}: {
  gifts: ShopGift[];
  balance: number | null;
  locale: Locale;
  dark?: boolean;
}) {
  const isRtl = locale === "ar";
  const ink = dark ? "text-white" : "text-[var(--ink)]";
  const muted = dark ? "text-white/60" : "text-[var(--ink-muted)]";
  if (gifts.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="gift-catalog">
      {gifts.map((g) => {
        const ready = balance !== null && balance >= g.cost;
        return (
          <li key={g.id} className="flex items-center justify-between gap-3">
            <span className={`min-w-0 truncate text-base font-bold ${ink}`}>🎁 {g.title}</span>
            <span
              className={`tnum shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                ready ? "bg-emerald-500 text-white" : dark ? "bg-white/10 text-white/80" : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
              }`}
            >
              {ready
                ? isRtl
                  ? "متاحة"
                  : "Ready"
                : isRtl
                  ? `${g.cost} ختم`
                  : `${g.cost} stamp${g.cost === 1 ? "" : "s"}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
