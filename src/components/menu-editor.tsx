"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Gift, Plus, Trash2 } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { MenuList } from "./menu-list";
import type { ShopGift, ShopService } from "@/lib/types";

type DraftService = Omit<ShopService, "id" | "price"> & { id?: string; key: string; price: string };
type DraftGift = Omit<ShopGift, "id"> & { id?: string; key: string };

let keySeq = 0;
const newKey = () => `k${++keySeq}`;

function toDraftServices(list: ShopService[] | undefined): DraftService[] {
  return (list ?? []).map((s) => ({ ...s, key: newKey(), price: s.price === null ? "" : String(s.price) }));
}
function toDraftGifts(list: ShopGift[] | undefined): DraftGift[] {
  return (list ?? []).map((g) => ({ ...g, key: newKey() }));
}

function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) return arr;
  const next = arr.slice();
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}

/**
 * Owner's menu & gift editor. Services are what the shop sells (shown on the public page when
 * the menu is on); in "stamps per service" mode each one earns its own stamps and gifts cost stamps.
 */
export function MenuEditor() {
  const { activeBusiness, locale, saveCatalog, features } = useAppState();
  const isRtl = locale === "ar";
  const serviceMode = features.service_stamps;

  const [services, setServices] = useState<DraftService[]>(() => toDraftServices(activeBusiness.menu));
  const [gifts, setGifts] = useState<DraftGift[]>(() => toDraftGifts(activeBusiness.gifts));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load the server copy once it arrives (unless the owner already started editing)
  const serverKey = JSON.stringify([activeBusiness.menu, activeBusiness.gifts]);
  useEffect(() => {
    if (dirty) return;
    setServices(toDraftServices(activeBusiness.menu));
    setGifts(toDraftGifts(activeBusiness.gifts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const touch = () => {
    setDirty(true);
    setSaved(false);
    setError(null);
  };
  const patchService = (i: number, p: Partial<DraftService>) => {
    touch();
    setServices((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...p } : s)));
  };
  const patchGift = (i: number, p: Partial<DraftGift>) => {
    touch();
    setGifts((prev) => prev.map((g, idx) => (idx === i ? { ...g, ...p } : g)));
  };

  const sections = useMemo(
    () => Array.from(new Set(services.map((s) => s.section?.trim()).filter((x): x is string => Boolean(x)))),
    [services],
  );

  const preview: ShopService[] = services
    .filter((s) => s.name.trim())
    .map((s, i) => ({
      id: s.id ?? `draft-${i}`,
      name: s.name.trim(),
      section: s.section?.trim() || null,
      description: s.description?.trim() || null,
      price: s.price.trim() === "" ? null : Number(s.price),
      stamps: s.stamps,
      showInMenu: s.showInMenu,
    }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payloadServices = services.map((s) => ({
        id: s.id,
        name: s.name.trim(),
        section: s.section?.trim() || null,
        description: s.description?.trim() || null,
        price: s.price.trim() === "" ? null : Math.max(0, Number(s.price) || 0),
        stamps: s.stamps,
        showInMenu: s.showInMenu,
      }));
      const payloadGifts = serviceMode
        ? gifts.map((g) => ({ id: g.id, title: g.title.trim(), cost: g.cost }))
        : null;
      const res = await saveCatalog(payloadServices, payloadGifts);
      if (!res.ok) {
        setError(
          res.code === "NAME_REQUIRED"
            ? isRtl
              ? "كل خدمة وهدية لازم يكون ليها اسم"
              : "Every service and gift needs a name"
            : res.code === "NEED_SERVICES"
              ? isRtl
                ? "الأختام حسب الخدمة شغّالة: لازم خدمة واحدة على الأقل"
                : "Stamps per service is on: keep at least one service"
              : res.code?.startsWith("TOO_MANY")
                ? isRtl
                  ? "عدد كبير أوي، قلّل شوية"
                  : "Too many items"
                : isRtl
                  ? "ماقدرناش نحفظ، جرّب تاني"
                  : "Couldn't save, try again",
        );
        return;
      }
      setDirty(false);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } finally {
      setBusy(false);
    }
  };

  const label = "mb-1 block text-xs font-bold text-[var(--ink-secondary)]";

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-[var(--ink)]">{isRtl ? "المنيو والهدايا" : "Menu & gifts"}</h1>
          <p className="mt-1 text-sm font-medium text-[var(--ink-muted)]">
            {serviceMode
              ? isRtl
                ? "كل خدمة ليها عدد أختام، والهدايا بتتحسب بالأختام"
                : "Each service earns its own stamps; gifts are priced in stamps"
              : isRtl
                ? "خدماتك وأسعارك اللي العملاء يشوفوها"
                : "The services and prices your customers see"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || !dirty}
          data-testid="save-menu"
          className="btn-primary h-12 px-8 text-base disabled:opacity-50"
        >
          {saved && <Check className="h-4 w-4" />}
          <span>
            {saved ? (isRtl ? "اتحفظ" : "Saved") : busy ? (isRtl ? "بيحفظ…" : "Saving…") : isRtl ? "احفظ" : "Save"}
          </span>
        </button>
      </div>

      {error && (
        <p role="alert" style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }} className="rounded-2xl px-4 py-3 text-sm font-bold">
          {error}
        </p>
      )}

      <div className="grid gap-8 xl:grid-cols-12 xl:items-start">
        <div className="min-w-0 space-y-8 xl:col-span-7">
          {/* Services */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl font-bold text-[var(--ink)]">{isRtl ? "الخدمات" : "Services"}</h2>
              <span className="tnum text-sm font-semibold text-[var(--ink-muted)]">{services.length}</span>
            </div>
            <datalist id="menu-sections">
              {sections.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <div className="space-y-3">
              {services.map((s, i) => (
                <div
                  key={s.key}
                  data-testid="service-row"
                  style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
                  className="p-4"
                >
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label className={label}>{isRtl ? "اسم الخدمة" : "Service name"}</label>
                      <input
                        value={s.name}
                        maxLength={60}
                        onChange={(e) => patchService(i, { name: e.target.value })}
                        placeholder={isRtl ? "مثلاً: قص شعر" : "e.g. Haircut"}
                        className="field-input h-11 w-full px-3 text-sm font-semibold"
                        data-testid="service-name"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className={label}>{isRtl ? "القسم (اختياري)" : "Section (optional)"}</label>
                      <input
                        value={s.section ?? ""}
                        maxLength={40}
                        list="menu-sections"
                        onChange={(e) => patchService(i, { section: e.target.value })}
                        className="field-input h-11 w-full px-3 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className={label}>{isRtl ? "السعر (ج.م)" : "Price (EGP)"}</label>
                      <input
                        value={s.price}
                        inputMode="decimal"
                        onChange={(e) => patchService(i, { price: e.target.value.replace(/[^\d.]/g, "") })}
                        className="field-input tnum h-11 w-full px-3 text-sm"
                        data-testid="service-price"
                      />
                    </div>
                    <div className="sm:col-span-12">
                      <input
                        value={s.description ?? ""}
                        maxLength={160}
                        onChange={(e) => patchService(i, { description: e.target.value })}
                        placeholder={isRtl ? "وصف قصير (اختياري)" : "Short description (optional)"}
                        className="field-input h-10 w-full px-3 text-sm"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {serviceMode && (
                      <label className="flex items-center gap-2 rounded-full bg-[var(--bg-sheet)] px-3 py-1.5 text-sm font-bold text-[var(--ink)]">
                        <span>{isRtl ? "أختام" : "Stamps"}</span>
                        <button
                          type="button"
                          aria-label="-"
                          onClick={() => patchService(i, { stamps: Math.max(0, s.stamps - 1) })}
                          className="h-7 w-7 cursor-pointer rounded-full bg-[var(--bg-subtle)]"
                        >
                          −
                        </button>
                        <span className="tnum w-5 text-center" data-testid="service-stamps">{s.stamps}</span>
                        <button
                          type="button"
                          aria-label="+"
                          onClick={() => patchService(i, { stamps: Math.min(20, s.stamps + 1) })}
                          className="h-7 w-7 cursor-pointer rounded-full bg-[var(--bg-subtle)]"
                        >
                          +
                        </button>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => patchService(i, { showInMenu: !s.showInMenu })}
                      className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-sheet)] px-3 text-sm font-semibold text-[var(--ink-secondary)]"
                    >
                      {s.showInMenu ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                      <span>
                        {s.showInMenu
                          ? isRtl
                            ? "ظاهرة في المنيو"
                            : "Shown in menu"
                          : isRtl
                            ? "مخفية من المنيو"
                            : "Hidden from menu"}
                      </span>
                    </button>
                    <span className="flex-1" />
                    <button
                      type="button"
                      aria-label={isRtl ? "لفوق" : "Move up"}
                      onClick={() => {
                        touch();
                        setServices((p) => move(p, i, i - 1));
                      }}
                      disabled={i === 0}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-sheet)] disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={isRtl ? "لتحت" : "Move down"}
                      onClick={() => {
                        touch();
                        setServices((p) => move(p, i, i + 1));
                      }}
                      disabled={i === services.length - 1}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-sheet)] disabled:opacity-40"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={isRtl ? "امسح" : "Delete"}
                      onClick={() => {
                        touch();
                        setServices((p) => p.filter((_, idx) => idx !== i));
                      }}
                      style={{ color: "var(--danger)" }}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-sheet)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              data-testid="add-service"
              onClick={() => {
                touch();
                setServices((p) => [
                  ...p,
                  {
                    key: newKey(),
                    name: "",
                    section: p[p.length - 1]?.section ?? null,
                    description: null,
                    price: "",
                    stamps: 1,
                    showInMenu: true,
                  },
                ]);
              }}
              className="btn-secondary mt-3 h-11 px-5 text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>{isRtl ? "أضف خدمة" : "Add service"}</span>
            </button>
          </section>

          {/* Gifts (stamps per service only) */}
          {serviceMode ? (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xl font-bold text-[var(--ink)]">{isRtl ? "الهدايا" : "Gifts"}</h2>
                <span className="tnum text-sm font-semibold text-[var(--ink-muted)]">{gifts.length}</span>
              </div>
              <p className="mb-3 text-sm text-[var(--ink-muted)]">
                {isRtl
                  ? "العميل يختار أي هدية رصيده يغطيها، وتتخصم من الرصيد."
                  : "The customer picks any gift their balance covers; its cost comes off the balance."}
              </p>
              <div className="space-y-2.5">
                {gifts.map((g, i) => (
                  <div
                    key={g.key}
                    data-testid="gift-row"
                    style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
                    className="flex flex-wrap items-end gap-3 p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <label className={label}>{isRtl ? "الهدية" : "Gift"}</label>
                      <input
                        value={g.title}
                        maxLength={60}
                        onChange={(e) => patchGift(i, { title: e.target.value })}
                        placeholder={isRtl ? "مثلاً: قصة مجانية" : "e.g. Free haircut"}
                        className="field-input h-11 w-full px-3 text-sm font-semibold"
                        data-testid="gift-title"
                      />
                    </div>
                    <div className="w-28">
                      <label className={label}>{isRtl ? "بكام ختم" : "Stamps"}</label>
                      <input
                        value={g.cost}
                        inputMode="numeric"
                        onChange={(e) =>
                          patchGift(i, { cost: Math.max(1, Math.min(500, Number(e.target.value.replace(/\D/g, "")) || 1)) })
                        }
                        className="field-input tnum h-11 w-full px-3 text-sm font-bold"
                        data-testid="gift-cost"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={isRtl ? "امسح" : "Delete"}
                      onClick={() => {
                        touch();
                        setGifts((p) => p.filter((_, idx) => idx !== i));
                      }}
                      style={{ color: "var(--danger)" }}
                      className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-sheet)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                data-testid="add-gift"
                onClick={() => {
                  touch();
                  setGifts((p) => [...p, { key: newKey(), title: "", cost: (p[p.length - 1]?.cost ?? 0) + 5 }]);
                }}
                className="btn-secondary mt-3 h-11 px-5 text-sm"
              >
                <Gift className="h-4 w-4" />
                <span>{isRtl ? "أضف هدية" : "Add gift"}</span>
              </button>
            </section>
          ) : (
            <p className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-sm text-[var(--ink-secondary)]">
              {isRtl
                ? "عايز كل خدمة تاخد أختام مختلفة وهدايا بالأختام؟ شغّل «أختام حسب الخدمة» من صفحة البرنامج."
                : "Want each service to earn different stamps, with gifts priced in stamps? Turn on “Stamps per service” on the Card page."}
            </p>
          )}
        </div>

        {/* Live preview of what customers see */}
        <div className="min-w-0 xl:col-span-5">
          <p className="mb-2 text-sm font-bold text-[var(--ink-secondary)]">
            {isRtl ? "شكلها عند العميل" : "What customers see"}
          </p>
          <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="p-5">
            {features.menu ? (
              <MenuList services={preview} locale={locale} showStamps={serviceMode} />
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                {isRtl ? "المنيو مقفول، العملاء مش هيشوفوه." : "The menu is switched off; customers won't see it."}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
