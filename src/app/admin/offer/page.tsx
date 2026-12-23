"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Loading, LoadFailed, PageTitle, TILE } from "@/components/admin/ui";
import { Switch } from "@/components/shop/switch";
import { adminError, matchesSearch, readAmount } from "@/lib/admin-text";
import { getOffer, saveOffer, setShopFeature } from "@/lib/api/admin";
import { FEATURE_LABELS } from "@/lib/catalog";
import type { AdminPlan, FeatureFlags, FeatureKey } from "@/lib/types";

const KEYS: FeatureKey[] = ["menu", "service_stamps", "staff", "reminders"];

/** The one offer (its price and what comes with it), and what a single shop has on top or without. */
export default function AdminOfferPage() {
  const { ar, home, failed: homeFailed, reload, changed, say } = useAdmin();
  const [offer, setOffer] = useState<AdminPlan | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // What a switch shows while its answer is on the way
  const [pending, setPending] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let gone = false;
    void getOffer().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (!res.ok) return;
      setOffer(res.data);
      setPrice(res.data.priceEgp == null ? "" : String(Number(res.data.priceEgp)));
    });
    return () => {
      gone = true;
    };
  }, [attempt]);

  if (failed || (homeFailed && !home)) {
    return (
      <LoadFailed
        ar={ar}
        onRetry={() => {
          setAttempt((n) => n + 1);
          void reload();
        }}
      />
    );
  }
  if (!offer || !home) return <Loading />;

  const word = (k: FeatureKey) => (ar ? FEATURE_LABELS[k].ar : FEATURE_LABELS[k].en);
  const save = async (next: AdminPlan) => {
    const before = offer;
    setOffer(next);
    setBusy(true);
    const res = await saveOffer(next);
    setBusy(false);
    if (!res.ok) {
      setOffer(before);
      say(adminError(res.code, ar));
      return;
    }
    say(ar ? "اتحفظ" : "Saved");
    changed();
  };
  const typed = price.trim() === "" ? null : readAmount(price);
  const priceBad = price.trim() !== "" && typed === null;
  const priceNew = !priceBad && typed !== (offer.priceEgp == null ? null : Number(offer.priceEgp));

  const flip = async (ownerId: string, key: FeatureKey, on: boolean) => {
    const id = ownerId + key;
    setPending((p) => ({ ...p, [id]: on }));
    const res = await setShopFeature(ownerId, key, on);
    if (!res.ok) say(adminError(res.code, ar));
    else await reload();
    setPending(({ [id]: _, ...rest }) => rest);
  };

  const shops = home.shops.filter((s) => matchesSearch(s, query)).sort((a, b) => a.shopName.localeCompare(b.shopName, "ar"));
  const row = (key: FeatureKey, on: boolean, onClick: () => void, testId: string, disabled = false) => (
    <li key={key} className="flex min-h-15 items-center justify-between gap-4 py-2">
      <span className="text-base font-bold text-[var(--ink)]">{word(key)}</span>
      <Switch on={on} label={word(key)} onClick={onClick} testId={testId} disabled={disabled} />
    </li>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-8" data-testid="admin-offer">
      <PageTitle>{ar ? "العرض والإضافات" : "Offer and extras"}</PageTitle>

      <section className="!mt-0">
        <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">{ar ? "كل المحلات" : "All shops"}</h2>
        <div className={`${TILE} px-5 py-3`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (priceNew && !busy) void save({ ...offer, priceEgp: typed });
            }}
            className="flex min-h-15 items-center justify-between gap-3 border-b border-[var(--border)] pb-3"
          >
            <label htmlFor="offer-price" className="text-base font-bold text-[var(--ink)]">
              {ar ? "سعر الشهر" : "Monthly price"}
            </label>
            <span className="flex items-center gap-2">
              <input id="offer-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" autoComplete="off" maxLength={9} aria-invalid={priceBad} placeholder="—" className="field-input tnum h-12 w-24 !bg-[var(--bg-sheet)] px-2 text-center text-lg font-bold" />
              <span className="text-[15px] font-semibold text-[var(--ink-secondary)]">{ar ? "جنيه" : "EGP"}</span>
              {priceNew && (
                <button type="submit" disabled={busy} data-testid="offer-save" className="btn-primary h-12 px-4 text-[15px]">
                  {ar ? "احفظ" : "Save"}
                </button>
              )}
            </span>
          </form>
          <ul className="divide-y divide-[var(--border)]">
            {KEYS.map((k) => row(k, Boolean(offer.features[k]), () => void save({ ...offer, features: { ...offer.features, [k]: !offer.features[k] } as FeatureFlags }), `offer-${k}`, busy))}
          </ul>
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-xl font-bold text-[var(--ink)]">{ar ? "محل لوحده" : "One shop"}</h2>
        <p className="mb-3 text-base font-semibold text-[var(--ink-secondary)]">{ar ? "افتح أو اقفل حاجة لمحل واحد بس." : "Turn something on or off for one shop only."}</p>
        {home.shops.length > 6 && (
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={ar ? "اسم أو رقم" : "Name or number"} aria-label={ar ? "دوّر على محل" : "Find a shop"} className="field-input mb-3 h-13 w-full px-4 text-base font-semibold" />
        )}
        <ul className="space-y-2.5">
          {shops.map((s) => {
            const isOpen = open === s.ownerId;
            const on = (k: FeatureKey) => pending[s.ownerId + k] ?? Boolean(s.features?.[k]);
            const has = KEYS.filter(on).map(word);
            return (
              <li key={s.ownerId} data-testid="offer-shop" className={TILE}>
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.ownerId)} className="flex min-h-[68px] w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-start">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-bold text-[var(--ink)]">{s.shopName}</span>
                    {!isOpen && <span className="block truncate text-[15px] font-semibold text-[var(--ink-muted)]">{has.length === KEYS.length ? (ar ? "كله مفتوح" : "Everything on") : has.join(ar ? "، " : ", ") || (ar ? "كله مقفول" : "Everything off")}</span>}
                  </span>
                  <ChevronDown className={`h-5 w-5 shrink-0 text-[var(--ink-muted)] transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                {isOpen && <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] px-5 pb-2">{KEYS.map((k) => row(k, on(k), () => void flip(s.ownerId, k, !on(k)), `shop-${k}`, s.ownerId + k in pending))}</ul>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
