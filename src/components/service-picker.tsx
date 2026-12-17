"use client";

import React from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatPrice, groupBySection } from "@/lib/catalog";
import type { Locale, ServicePick, ShopService } from "@/lib/types";

export type PickMap = Record<string, number>;

export function picksToList(picks: PickMap): ServicePick[] {
  return Object.entries(picks)
    .filter(([, q]) => q > 0)
    .map(([id, qty]) => ({ id, qty }));
}

export function picksStamps(services: ShopService[] | undefined, picks: PickMap): number {
  let total = 0;
  for (const s of services ?? []) total += (picks[s.id] ?? 0) * s.stamps;
  return Math.min(100, total);
}

/**
 * Tap a service to add it; tap again for more. Used at the counter in "stamps per service" mode.
 * `dark` matches the matte-black customer panel.
 */
export function ServicePicker({
  services,
  picks,
  onChange,
  locale,
  dark = false,
}: {
  services: ShopService[];
  picks: PickMap;
  onChange: (next: PickMap) => void;
  locale: Locale;
  dark?: boolean;
}) {
  const isRtl = locale === "ar";
  const set = (id: string, qty: number) => onChange({ ...picks, [id]: Math.max(0, Math.min(20, qty)) });

  if (services.length === 0) {
    return (
      <p className={cn("text-sm font-semibold", dark ? "text-white/70" : "text-[var(--ink-muted)]")}>
        {isRtl ? "أضف خدماتك من صفحة المنيو الأول" : "Add your services on the Menu page first"}
      </p>
    );
  }

  return (
    <div className="space-y-3" data-testid="service-picker">
      {groupBySection(services).map((g) => (
        <div key={g.section ?? "_"}>
          {g.section && (
            <p className={cn("mb-1.5 text-xs font-bold", dark ? "text-white/55" : "text-[var(--ink-muted)]")}>
              {g.section}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {g.items.map((s) => {
              const qty = picks[s.id] ?? 0;
              const on = qty > 0;
              const price = formatPrice(s.price, locale);
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex items-center overflow-hidden rounded-full border text-sm font-bold transition-colors",
                    on
                      ? "border-transparent bg-[var(--accent-soft)] text-[var(--accent-soft-ink)]"
                      : dark
                        ? "border-white/25 bg-white/5 text-white"
                        : "border-[var(--border)] bg-[var(--bg-sheet)] text-[var(--ink)]",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => set(s.id, qty + 1)}
                    className="flex h-10 cursor-pointer items-center gap-1.5 ps-3.5 pe-3"
                    title={price ?? undefined}
                  >
                    <span>{s.name}</span>
                    <span className={cn("tnum text-xs", on ? "opacity-80" : "opacity-60")}>
                      +{s.stamps}
                    </span>
                    {qty > 1 && <span className="tnum rounded-full bg-black/15 px-1.5 text-xs">×{qty}</span>}
                  </button>
                  {on && (
                    <button
                      type="button"
                      aria-label={isRtl ? `شيل ${s.name}` : `Remove ${s.name}`}
                      onClick={() => set(s.id, qty - 1)}
                      className="flex h-10 w-9 cursor-pointer items-center justify-center border-s border-black/10"
                    >
                      {qty > 1 ? <Minus className="h-3.5 w-3.5" /> : <span aria-hidden>×</span>}
                    </button>
                  )}
                  {!on && <Plus className="me-2.5 h-3.5 w-3.5 opacity-50" aria-hidden />}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
