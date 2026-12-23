"use client";

import React, { useState } from "react";
import { Gift } from "lucide-react";
import { markSetup, saveShop } from "@/lib/api/shop";
import { saveError } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { giftPatch } from "@/lib/shop-form";

/** A shop whose gift we can't guess writes it before anything else. */
export function GiftFirst() {
  const { activeBusiness, updateBusiness, locale } = useAppState();
  const ar = locale === "ar";
  const [gift, setGift] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !gift.trim()) return;
    setBusy(true);
    setError(null);
    const patch = giftPatch(gift, locale, activeBusiness);
    const res = await saveShop(patch);
    setBusy(false);
    if (!res.ok) return setError(saveError(res.code, locale));
    void markSetup("gift");
    updateBusiness(activeBusiness.id, patch);
  };

  return (
    <form onSubmit={(e) => void save(e)} data-testid="gift-first" className="mx-auto max-w-md pt-8 text-center">
      <span style={{ backgroundColor: "#ffc629", color: "#2a1140" }} className="mx-auto flex h-20 w-20 items-center justify-center rounded-full">
        <Gift className="h-10 w-10" />
      </span>
      <h1 className="mt-5 text-3xl font-extrabold text-[var(--ink)]">
        <label htmlFor="first-gift">{ar ? "هدية زباينك إيه؟" : "What do your customers get?"}</label>
      </h1>
      <p className="mt-2 text-base font-medium text-[var(--ink-secondary)]">
        {ar ? "ياخدوها لما الكارت يكمل" : "They get it when their card is full"}
      </p>
      <input
        id="first-gift"
        type="text"
        maxLength={50}
        value={gift}
        onChange={(e) => setGift(e.target.value)}
        placeholder={ar ? "مثلًا: حصة مجانية" : "For example: a free class"}
        className="field-input mt-6 h-14 w-full px-4 text-center text-lg font-bold"
      />
      {error && <p role="alert" className="mt-3 text-sm font-bold text-[var(--danger)]">{error}</p>}
      <button type="submit" disabled={busy || !gift.trim()} className="btn-primary mt-4 h-14 w-full text-lg disabled:opacity-45">
        {ar ? "احفظ" : "Save"}
      </button>
    </form>
  );
}
