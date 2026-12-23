"use client";

import React, { useState } from "react";
import { Check } from "lucide-react";
import { updateCustomer } from "@/lib/api/customers";
import type { Locale } from "@/lib/types";

/** What the shop wants to remember about someone. The customer never sees it. */
export function CustomerNote({ cardId, note, locale }: { cardId: string; note: string; locale: Locale }) {
  const ar = locale === "ar";
  const [saved, setSaved] = useState(note);
  const [text, setText] = useState(note);
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const dirty = text.trim() !== saved.trim();

  const save = async () => {
    setState("busy");
    const res = await updateCustomer(cardId, { note: text.trim() });
    if (res.ok) setSaved(text);
    setState(res.ok ? "done" : "failed");
  };

  return (
    <section>
      <label className="block">
        <span className="mb-2 block text-xl font-bold text-[var(--ink)]">{ar ? "ملاحظات" : "Notes"}</span>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setState("idle");
          }}
          maxLength={500}
          rows={3}
          data-testid="customer-note"
          placeholder={ar ? "مثلاً: بيحب الشعر قصير من الجنب" : "For example: likes it short on the sides"}
          className="field-input w-full resize-none px-4 py-3 text-base font-semibold leading-relaxed"
        />
      </label>
      {dirty && (
        <button type="button" onClick={() => void save()} disabled={state === "busy"} data-testid="note-save" className="btn-primary mt-2 h-12 w-full text-base">
          {state === "busy" ? (ar ? "بيتحفظ…" : "Saving…") : ar ? "احفظ" : "Save"}
        </button>
      )}
      {!dirty && state === "done" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-[15px] font-bold text-[var(--positive)]">
          <Check className="h-4 w-4" />
          {ar ? "اتحفظت" : "Saved"}
        </p>
      )}
      {state === "failed" && (
        <p role="alert" className="mt-2 text-[15px] font-bold text-[var(--danger)]">
          {ar ? "ماتحفظتش، جرّب تاني" : "Not saved, try again"}
        </p>
      )}
    </section>
  );
}
