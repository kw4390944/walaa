"use client";

import React, { useState } from "react";
import { Sheet } from "@/components/counter/sheet";
import { removeBranch, saveBranch } from "@/lib/api/branches";
import { saveError } from "@/lib/counter-text";
import { linkFrom } from "@/lib/domain";
import type { Branch, Locale } from "@/lib/types";

type Field = "mainName" | "name" | "phone" | "mapUrl";

const WRONG: Record<string, { field: Field; ar: string; en: string }> = {
  MAIN_NAME_REQUIRED: { field: "mainName", ar: "اكتب اسم الفرع الأول", en: "Name the first branch" },
  NAME_REQUIRED: { field: "name", ar: "اكتب اسم الفرع", en: "Name the branch" },
  NAME_TAKEN: { field: "name", ar: "عندك فرع بالاسم ده", en: "You already have a branch with this name" },
  INVALID_PHONE: { field: "phone", ar: "رقم التليفون مش مظبوط", en: "The phone number isn't right" },
  INVALID_MAP_URL: { field: "mapUrl", ar: "رابط الخريطة مش مظبوط", en: "The map link isn't right" },
};

/** Shown the way people write it */
const localPhone = (p: string | null) => (p && /^\+201\d{9}$/.test(p) ? `0${p.slice(3)}` : (p ?? ""));

/** Adds a branch or changes one. `firstName` is given when the shop itself has to be named too. */
export function BranchForm({
  branch,
  firstName,
  locale,
  onClose,
  onSaved,
}: {
  branch: Branch | null;
  firstName: string | null;
  locale: Locale;
  onClose: () => void;
  onSaved: (branches: Branch[]) => void;
}) {
  const ar = locale === "ar";
  const [form, setForm] = useState({
    mainName: firstName ?? "",
    name: branch?.name ?? "",
    phone: localPhone(branch?.phone ?? null),
    mapUrl: branch?.mapUrl ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<{ field: Field | null; text: string } | null>(null);

  const fail = (code: string) => {
    const w = WRONG[code];
    if (w) return setError({ field: w.field, text: ar ? w.ar : w.en });
    if (code === "TOO_MANY_BRANCHES") return setError({ field: null, text: ar ? "آخرك 20 فرع" : "20 branches is the most" });
    setError({ field: null, text: saveError(code, locale) });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (firstName !== null && !form.mainName.trim()) return fail("MAIN_NAME_REQUIRED");
    if (!form.name.trim()) return fail("NAME_REQUIRED");
    setBusy(true);
    const res = await saveBranch({
      id: branch?.id,
      name: form.name,
      phone: form.phone,
      mapUrl: linkFrom(form.mapUrl),
      mainName: firstName === null ? undefined : form.mainName,
    });
    setBusy(false);
    if (!res.ok) return fail(res.code);
    onSaved(res.data.branches);
  };

  const remove = async () => {
    if (!branch || busy) return;
    setBusy(true);
    setError(null);
    const res = await removeBranch(branch.id);
    setBusy(false);
    if (!res.ok) return fail(res.code);
    onSaved(res.data.branches);
  };

  const input = (k: Field, label: string, placeholder: string, o: { ltr?: boolean; tel?: boolean; max: number }) => (
    <div>
      <label htmlFor={`branch-${k}`} className="mb-1.5 block text-base font-bold text-[var(--ink)]">
        {label}
      </label>
      <input
        id={`branch-${k}`}
        type={o.tel ? "tel" : "text"}
        dir={o.ltr ? "ltr" : "auto"}
        maxLength={o.max}
        placeholder={placeholder}
        value={form[k]}
        onChange={(e) => {
          setForm({ ...form, [k]: e.target.value });
          if (error?.field === k) setError(null);
        }}
        aria-invalid={error?.field === k}
        style={error?.field === k ? { borderColor: "var(--danger)" } : undefined}
        className={`field-input h-13 w-full px-4 text-base font-medium ${ar ? "text-right" : ""}`}
      />
    </div>
  );

  return (
    <Sheet title={branch ? (ar ? "تعديل الفرع" : "Edit branch") : ar ? "فرع جديد" : "New branch"} onClose={onClose} closeLabel={ar ? "إغلاق" : "Close"} testId="branch-form">
      {sure && branch ? (
        <div className="text-center">
          <p className="text-xl font-bold text-[var(--ink)]">{ar ? <>تقفل فرع «<bdi>{branch.name}</bdi>»؟</> : <>Close “<bdi>{branch.name}</bdi>”?</>}</p>
          <p className="mt-2 text-base font-medium text-[var(--ink-secondary)]">
            {ar ? "الزباين وكروتهم زي ما هم، والموظفين يتنقلوا للفرع الأول." : "Customers and cards stay. Helpers move to the first branch."}
          </p>
          {error && <p role="alert" className="mt-3 text-[15px] font-bold text-[var(--danger)]">{error.text}</p>}
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setSure(false)} disabled={busy} className="btn-secondary min-h-[56px] text-lg">
              {ar ? "لأ" : "No"}
            </button>
            <button type="button" data-testid="branch-remove-yes" onClick={() => void remove()} disabled={busy} className="min-h-[56px] cursor-pointer rounded-full bg-[var(--danger)] text-lg font-bold text-white disabled:opacity-60">
              {ar ? "اقفله" : "Close it"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          {firstName !== null && input("mainName", ar ? "الفرع اللي عندك دلوقتي" : "The branch you have now", ar ? "مثلًا: المعادي" : "For example: Maadi", { max: 40 })}
          {input("name", firstName !== null ? (ar ? "الفرع الجديد" : "The new branch") : ar ? "اسم الفرع" : "Branch name", ar ? "مثلًا: مدينة نصر" : "For example: Nasr City", { max: 40 })}
          {input("phone", ar ? "تليفون الفرع" : "Branch phone", "010 1234 5678", { tel: true, ltr: true, max: 30 })}
          {input("mapUrl", ar ? "مكانه على الخريطة" : "Its place on the map", "https://maps.app.goo.gl/…", { ltr: true, max: 600 })}
          {error && <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">{error.text}</p>}
          <button type="submit" data-testid="branch-save" disabled={busy} className="btn-primary min-h-[56px] w-full text-lg">
            {busy ? (ar ? "بيتحفظ…" : "Saving…") : ar ? "احفظ" : "Save"}
          </button>
          {branch && !branch.main && (
            <button type="button" data-testid="branch-remove" onClick={() => { setError(null); setSure(true); }} className="min-h-11 w-full cursor-pointer text-base font-bold text-[var(--danger)]">
              {ar ? "اقفل الفرع" : "Close this branch"}
            </button>
          )}
        </form>
      )}
    </Sheet>
  );
}
