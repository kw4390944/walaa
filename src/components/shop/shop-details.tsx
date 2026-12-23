"use client";

import React, { useEffect, useState } from "react";
import { getShopInfo, saveShop } from "@/lib/api/shop";
import { saveError } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { linkFrom } from "@/lib/domain";
import { inBothLanguages } from "@/lib/shop-form";
import { useDraft } from "@/lib/use-draft";
import { SaveBar, type SaveResult } from "@/components/shop/save-bar";

type Contact = { phone: string; hours: string; mapUrl: string; googleReviewUrl: string };
type Field = keyof Contact | "name" | "place";

const WRONG: Record<string, { field: Field; ar: string; en: string }> = {
  INVALID_PHONE: { field: "phone", ar: "رقم المحل مش مظبوط", en: "The shop's number isn't right" },
  INVALID_MAP_URL: { field: "mapUrl", ar: "رابط الخريطة مش مظبوط", en: "The map link isn't right" },
  INVALID_REVIEW_URL: { field: "googleReviewUrl", ar: "رابط التقييم لازم يكون من جوجل", en: "The review link must be a Google link" },
};

/** The shop's name, place and how customers reach it; each filled field shows on their card. */
export function ShopDetails() {
  const { locale, activeBusiness, updateBusiness, isLiveSupabase } = useAppState();
  const ar = locale === "ar";
  const [contact, setContact] = useState<Contact | null>(isLiveSupabase ? null : { phone: "", hours: "", mapUrl: "", googleReviewUrl: "" });
  const [loadFailed, setLoadFailed] = useState(false);
  const [wrong, setWrong] = useState<Field | null>(null);

  const load = () => {
    setLoadFailed(false);
    void getShopInfo().then((res) => {
      if (!res.ok) return setLoadFailed(res.code !== "DEMO");
      const d = res.data;
      const phone = d.phone ?? "";
      setContact({
        // Shown the way people write it
        phone: /^\+201\d{9}$/.test(phone) ? `0${phone.slice(3)}` : phone,
        hours: (ar ? (d.openingHoursAr ?? d.openingHours) : (d.openingHours ?? d.openingHoursAr)) ?? "",
        mapUrl: d.mapUrl ?? "",
        googleReviewUrl: d.googleReviewUrl ?? "",
      });
    });
  };
  // Hours are in one language at a time: read them again when it changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [locale]);

  const { draft, changed, dirty, set, reset } = useDraft({
    name: ar ? activeBusiness.nameAr : activeBusiness.name,
    place: ar ? activeBusiness.neighborhoodAr : activeBusiness.neighborhood,
    ...(contact ?? { phone: "", hours: "", mapUrl: "", googleReviewUrl: "" }),
  });

  if (loadFailed)
    return (
      <div style={{ borderRadius: "var(--radius-tile)" }} className="flex items-center justify-between gap-3 bg-[var(--bg-subtle)] p-5">
        <p role="alert" className="text-base font-bold text-[var(--ink)]">{ar ? "بيانات المحل ماجاتش" : "The shop's details didn't load"}</p>
        <button type="button" onClick={load} className="btn-primary h-11 shrink-0 px-5 text-sm">{ar ? "جرّب تاني" : "Try again"}</button>
      </div>
    );
  // Not known yet: empty boxes would wipe what is saved
  if (!contact) return <div aria-hidden style={{ borderRadius: "var(--radius-tile)" }} className="h-96 animate-pulse bg-[var(--bg-subtle)]" />;

  const save = async (): Promise<SaveResult> => {
    setWrong(null);
    if (!draft.name.trim()) {
      setWrong("name");
      return ar ? "اكتب اسم المحل" : "Write the shop's name";
    }
    const b = activeBusiness;
    const names = changed.name === undefined ? null : inBothLanguages(changed.name, locale, { ar: b.nameAr, en: b.name });
    const places = changed.place === undefined ? null : inBothLanguages(changed.place, locale, { ar: b.neighborhoodAr, en: b.neighborhood });
    const shop = {
      ...(names ? { name: names.en, nameAr: names.ar } : {}),
      ...(places ? { neighborhood: places.en, neighborhoodAr: places.ar } : {}),
    };
    const links = {
      ...(changed.mapUrl === undefined ? {} : { mapUrl: linkFrom(changed.mapUrl) }),
      ...(changed.googleReviewUrl === undefined ? {} : { googleReviewUrl: linkFrom(changed.googleReviewUrl) }),
    };
    const res = await saveShop({
      ...shop,
      ...links,
      ...(changed.phone === undefined ? {} : { phone: changed.phone }),
      ...(changed.hours === undefined ? {} : ar ? { openingHoursAr: changed.hours } : { openingHours: changed.hours }),
    });
    if (!res.ok) {
      const w = WRONG[res.code];
      if (!w) return saveError(res.code, locale);
      setWrong(w.field);
      return ar ? w.ar : w.en;
    }
    updateBusiness(b.id, shop);
    setContact({ phone: draft.phone, hours: draft.hours, mapUrl: links.mapUrl ?? draft.mapUrl, googleReviewUrl: links.googleReviewUrl ?? draft.googleReviewUrl });
    reset();
    return true;
  };

  const input = (k: Field, label: string, placeholder: string, o: { hint?: string; tel?: boolean; ltr?: boolean; max: number }) => (
    <div>
      <label htmlFor={`shop-${k}`} className="mb-2 block text-base font-bold text-[var(--ink)]">{label}</label>
      <input
        id={`shop-${k}`}
        type={o.tel ? "tel" : "text"}
        inputMode={o.tel ? "tel" : undefined}
        dir={o.ltr ? "ltr" : "auto"}
        maxLength={o.max}
        placeholder={placeholder}
        value={draft[k]}
        onChange={(e) => {
          set({ [k]: e.target.value });
          if (wrong === k) setWrong(null);
        }}
        aria-invalid={wrong === k}
        aria-describedby={o.hint ? `shop-${k}-note` : undefined}
        style={{ backgroundColor: "var(--bg-sheet)", ...(wrong === k ? { borderColor: "var(--danger)" } : {}) }}
        className={`field-input h-13 w-full px-4 text-base font-medium ${ar ? "text-right" : ""}`}
      />
      {o.hint && <p id={`shop-${k}-note`} className="mt-1.5 text-sm font-medium text-[var(--ink-muted)]">{o.hint}</p>}
    </div>
  );

  return (
    <section data-testid="shop-details" className="space-y-3">
      <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="space-y-4 p-5">
        <h2 className="text-xl font-bold text-[var(--ink)]">{ar ? "بيانات المحل" : "Shop details"}</h2>
        {input("name", ar ? "اسم المحل" : "Shop name", "", { max: 50 })}
        {input("place", ar ? "المنطقة / الفرع" : "Neighborhood", ar ? "مثلًا: المعادي" : "For example: Maadi", { max: 50 })}
        {input("phone", ar ? "رقم المحل" : "Shop phone", "010 1234 5678", { tel: true, ltr: true, max: 30 })}
        {input("hours", ar ? "المواعيد" : "Opening hours", ar ? "كل يوم من 10 الصبح لـ 11 بالليل" : "Every day, 10 am to 11 pm", { max: 200 })}
        {input("mapUrl", ar ? "مكان المحل على الخريطة" : "Shop on the map", "https://maps.app.goo.gl/…", {
          ltr: true,
          max: 600,
          hint: ar ? "افتح محلك على خرائط جوجل، دوس «مشاركة» وانسخ الرابط" : "Open your shop in Google Maps, tap Share and copy the link",
        })}
        {input("googleReviewUrl", ar ? "رابط تقييمك على جوجل" : "Your Google review link", "https://g.page/r/…", {
          ltr: true,
          max: 600,
          hint: ar ? "الزبون يشوف زرار «قيّمنا على جوجل» بعد ما ياخد هديته" : "Customers see “Rate us on Google” after they take a gift",
        })}
        {draft.mapUrl.trim() && !draft.googleReviewUrl.trim() && (
          <button type="button" data-testid="same-link" onClick={() => set({ googleReviewUrl: draft.mapUrl })} className="min-h-11 cursor-pointer text-sm font-bold text-[var(--ink)] underline">
            {ar ? "استخدم رابط الخريطة للتقييم" : "Use the map link for reviews"}
          </button>
        )}
      </div>
      <SaveBar dirty={dirty} onSave={save} />
    </section>
  );
}
