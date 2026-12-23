"use client";

import React, { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { getShopInfo, saveShopContact } from "@/lib/api/shop";
import { useAppState } from "@/lib/design-context";
import { linkFrom } from "@/lib/domain";

type Fields = { phone: string; hours: string; mapUrl: string; googleReviewUrl: string };

const ERROR_FIELD: Record<string, keyof Fields> = {
  INVALID_PHONE: "phone",
  INVALID_MAP_URL: "mapUrl",
  INVALID_REVIEW_URL: "googleReviewUrl",
};

/** What customers need to reach the shop; each filled field becomes a button or a line on their card. */
export function ShopContact() {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [form, setForm] = useState<Fields | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");
  const [wrong, setWrong] = useState<keyof Fields | null>(null);

  useEffect(() => {
    let gone = false;
    void getShopInfo().then((res) => {
      if (gone || !res.ok) return;
      const d = res.data;
      const phone = d.phone ?? "";
      setForm({
        // Shown the way people write it
        phone: /^\+201\d{9}$/.test(phone) ? `0${phone.slice(3)}` : phone,
        hours: (ar ? (d.openingHoursAr ?? d.openingHours) : (d.openingHours ?? d.openingHoursAr)) ?? "",
        mapUrl: d.mapUrl ?? "",
        googleReviewUrl: d.googleReviewUrl ?? "",
      });
    });
    return () => {
      gone = true;
    };
    // Switching language must not throw away what is being typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Not known yet, or no answer: empty boxes would wipe what is saved
  if (!form) return null;

  const set = (k: keyof Fields, v: string) => {
    setForm({ ...form, [k]: v });
    setState("idle");
    if (wrong === k) setWrong(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "busy") return;
    const clean = { ...form, mapUrl: linkFrom(form.mapUrl), googleReviewUrl: linkFrom(form.googleReviewUrl) };
    setForm(clean);
    setState("busy");
    setWrong(null);
    const res = await saveShopContact(clean, locale);
    if (res.ok) {
      setState("saved");
      return;
    }
    const field = ERROR_FIELD[res.code] ?? null;
    setWrong(field);
    setState(field ? "idle" : "failed");
  };

  const input = (k: keyof Fields, label: string, placeholder: string, error: string, o: { hint?: string; type?: string; rtl?: boolean } = {}) => (
    <div>
      <label htmlFor={`contact-${k}`} className="mb-2 block text-sm font-bold text-[var(--ink)]">
        {label}
      </label>
      <input
        id={`contact-${k}`}
        type={o.type ?? "text"}
        inputMode={o.type === "tel" ? "tel" : undefined}
        dir={o.rtl ? "auto" : "ltr"}
        maxLength={k === "hours" ? 200 : 600}
        placeholder={placeholder}
        value={form[k]}
        onChange={(e) => set(k, e.target.value)}
        aria-invalid={wrong === k}
        aria-describedby={wrong === k || o.hint ? `contact-${k}-note` : undefined}
        style={{ backgroundColor: "var(--bg-sheet)", ...(wrong === k ? { borderColor: "var(--danger)" } : {}) }}
        className={`field-input h-13 w-full px-4 text-base font-medium ${o.rtl || !ar ? "" : "text-right"}`}
      />
      {(wrong === k || o.hint) && (
        <p
          id={`contact-${k}-note`}
          role={wrong === k ? "alert" : undefined}
          className={`mt-1.5 text-sm font-medium ${wrong === k ? "text-[var(--danger)]" : "text-[var(--ink-muted)]"}`}
        >
          {wrong === k ? error : o.hint}
        </p>
      )}
    </div>
  );

  return (
    <form
      onSubmit={(e) => void save(e)}
      noValidate
      data-testid="shop-contact"
      style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
      className="space-y-4 p-5"
    >
      <div>
        <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "إزاي الزبون يوصلك" : "How customers reach you"}</h2>
        <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
          {ar ? "اللي تكتبه بس هو اللي يظهر على الكارت" : "Only what you fill in shows on the card"}
        </p>
      </div>
      {input("phone", ar ? "رقم المحل" : "Shop phone", "010 1234 5678", ar ? "الرقم مش مظبوط" : "That number isn't right", { type: "tel" })}
      {input("hours", ar ? "المواعيد" : "Opening hours", ar ? "كل يوم من 10 الصبح لـ 11 بالليل" : "Every day, 10 am to 11 pm", "", { rtl: true })}
      {input("mapUrl", ar ? "مكان المحل على الخريطة" : "Shop on the map", "https://maps.app.goo.gl/…", ar ? "الرابط ده مش مظبوط" : "That link isn't right", {
        hint: ar ? "افتح محلك على خرائط جوجل، دوس «مشاركة» وانسخ الرابط" : "Open your shop in Google Maps, tap Share and copy the link",
      })}
      {input("googleReviewUrl", ar ? "رابط تقييمك على جوجل" : "Your Google review link", "https://g.page/r/…", ar ? "لازم يكون رابط من جوجل" : "This must be a Google link", {
        hint: ar ? "الزبون يشوف زرار «قيّمنا على جوجل» بعد ما ياخد هديته" : "Customers see “Rate us on Google” after they take a gift",
      })}
      {form.mapUrl.trim() && !form.googleReviewUrl.trim() && (
        <button
          type="button"
          data-testid="same-link"
          onClick={() => set("googleReviewUrl", form.mapUrl)}
          className="min-h-11 cursor-pointer text-sm font-bold text-[var(--ink)] underline"
        >
          {ar ? "استخدم رابط الخريطة للتقييم" : "Use the map link for reviews"}
        </button>
      )}
      <button type="submit" disabled={state === "busy"} data-testid="save-contact" className="btn-primary h-12 px-8 text-base">
        {state === "saved" && <Check className="h-4 w-4" />}
        <span>{state === "saved" ? (ar ? "اتحفظ" : "Saved") : ar ? "احفظ" : "Save"}</span>
      </button>
      {state === "failed" && (
        <p role="alert" className="text-sm font-bold text-[var(--danger)]">
          {ar ? "ماتحفظش. جرّب تاني." : "Not saved. Try again."}
        </p>
      )}
    </form>
  );
}
