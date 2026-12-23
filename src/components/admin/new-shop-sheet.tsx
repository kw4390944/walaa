"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useAdmin } from "@/components/admin/admin-context";
import { LinkBox } from "@/components/admin/link-box";
import { Choice, Label, Problem } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { adminError } from "@/lib/admin-text";
import { addShop } from "@/lib/api/admin";
import { CATEGORY_PRESETS, normalizeEgyptPhone } from "@/lib/domain";
import { isValidEmail, normalizeEmail } from "@/lib/staff";
import type { BusinessCategory } from "@/lib/types";

/** Opens a shop for an owner who didn't sign up: they only choose a password from the link. */
export function NewShopSheet({ onClose }: { onClose: () => void }) {
  const { ar, changed } = useAdmin();
  const [shopName, setShopName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState<BusinessCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ ownerId: string; token: string | null } | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const number = phone.trim() ? normalizeEgyptPhone(phone) : "";
    const problem = !shopName.trim() ? "NAME_REQUIRED" : !isValidEmail(normalizeEmail(email)) ? "INVALID_EMAIL" : number === null ? "INVALID_PHONE" : null;
    if (problem || !category) {
      setError(problem ? adminError(problem, ar) : ar ? "اختار نوع المحل" : "Choose the type of shop");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await addShop({ shopName: shopName.trim(), ownerName: ownerName.trim(), email: normalizeEmail(email), phone: number ?? "", category });
    setBusy(false);
    if (!res.ok) {
      setError(adminError(res.code, ar));
      return;
    }
    setMade(res.data);
    changed();
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <input id={id} value={value} onChange={(e) => set(e.target.value)} autoComplete="off" className="field-input h-13 w-full px-4 text-lg font-bold rtl:text-right" {...more} />
    </div>
  );

  return (
    <Sheet title={made ? shopName.trim() : ar ? "محل جديد" : "New shop"} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="new-shop">
      {made ? (
        <div className="space-y-5" data-testid="shop-made">
          {made.token ? (
            <LinkBox token={made.token} days={7} shopName={shopName.trim()} phone={normalizeEgyptPhone(phone)} isNew ar={ar} />
          ) : (
            <p className="text-base font-bold text-[var(--ink)]">{ar ? "المحل اتعمل. اعمل رابط الدخول من صفحته." : "The shop is made. Make its link from its page."}</p>
          )}
          <Link href={`/admin/shops/${made.ownerId}`} onClick={onClose} data-testid="open-made" className="btn-primary min-h-14 w-full text-lg">
            {ar ? "افتح صفحته وفعّله" : "Open its page to activate it"}
          </Link>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-5">
          {field("shop-name", ar ? "اسم المحل" : "Shop name", shopName, setShopName, { maxLength: 60 })}
          <div>
            <Label>{ar ? "النوع" : "Type"}</Label>
            <Choice
              label={ar ? "النوع" : "Type"}
              testId="shop-category"
              columns={2}
              value={category}
              options={(["barbershop", "salon", "cafe", "restaurant", "car_wash", "other"] as const).map((c) => ({ value: c, label: ar ? CATEGORY_PRESETS[c].labelAr : CATEGORY_PRESETS[c].labelEn }))}
              onPick={setCategory}
            />
          </div>
          {field("shop-email", ar ? "إيميل صاحبه" : "Owner's email", email, setEmail, { type: "email", dir: "ltr", inputMode: "email", autoCapitalize: "none", maxLength: 120 })}
          {field("shop-phone", ar ? "رقم الواتساب" : "WhatsApp number", phone, setPhone, { type: "tel", dir: "ltr", inputMode: "tel", maxLength: 20 })}
          {field("shop-owner", ar ? "اسم صاحبه" : "Owner's name", ownerName, setOwnerName, { maxLength: 60 })}
          {error && <Problem>{error}</Problem>}
          <button type="submit" disabled={busy} data-testid="shop-save" className="btn-primary min-h-[60px] w-full text-lg">
            {busy ? (ar ? "بيتعمل…" : "Making it…") : ar ? "اعمل المحل" : "Make the shop"}
          </button>
        </form>
      )}
    </Sheet>
  );
}
