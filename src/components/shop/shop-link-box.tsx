"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { getSlug, setSlug, type SlugAnswer } from "@/lib/api/shop";
import { saveError } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";

/** The shop's address: copy it, or change its last part. Old links and printed codes keep working. */
export function ShopLinkBox() {
  const { locale, syncFromSupabase } = useAppState();
  const ar = locale === "ar";
  const [info, setInfo] = useState<SlugAnswer | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<"copied" | "saved" | null>(null);

  useEffect(() => {
    void getSlug().then((res) => res.ok && setInfo(res.data));
  }, []);
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(timer);
  }, [flash]);

  if (!info) return null;
  const host = `${window.location.host}/join/`;
  const clean = (typed ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-").replace(/^-|-$/g, "");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await setSlug(clean);
    if (!res.ok) {
      setBusy(false);
      setError(
        res.code === "INVALID_SLUG"
          ? ar ? "حروف إنجليزي وأرقام بس، من 3 لـ 40" : "English letters and numbers only, 3 to 40"
          : res.code === "SLUG_TAKEN"
            ? ar ? "الاسم ده محجوز. جرّب غيره." : "That one is taken. Try another."
            : res.code === "SLUG_LIMIT"
              ? ar ? "غيّرته 3 مرات السنة دي" : "You changed it 3 times this year"
              : saveError(res.code, locale),
      );
      return;
    }
    const fresh = await getSlug();
    setInfo(fresh.ok ? fresh.data : { slug: res.data.slug, suggestion: null, changesLeft: Math.max(0, info.changesLeft - 1) });
    setBusy(false);
    setTyped(null);
    setFlash("saved");
    // The whole dashboard finds the shop by its address
    void syncFromSupabase();
  };

  return (
    <section data-testid="shop-link" style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="space-y-3 p-5">
      <h2 className="text-xl font-bold text-[var(--ink)]">{ar ? "رابط محلك" : "Your shop's link"}</h2>
      {typed === null ? (
        <>
          <p dir="ltr" data-testid="shop-link-text" style={{ backgroundColor: "var(--bg-sheet)" }} className="rounded-2xl px-4 py-3.5 text-left text-base font-medium text-[var(--ink-muted)] [overflow-wrap:anywhere]">
            {host}<b className="text-[var(--ink)]">{info.slug}</b>
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/join/${info.slug}`).then(() => setFlash("copied"))}
              className="btn-primary h-12 flex-1 text-base"
            >
              {flash ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span role="status">{flash === "copied" ? (ar ? "اتنسخ" : "Copied") : flash === "saved" ? (ar ? "اتحفظ" : "Saved") : ar ? "انسخه" : "Copy"}</span>
            </button>
            {info.changesLeft > 0 && (
              <button type="button" data-testid="change-link" onClick={() => setTyped(info.suggestion ?? info.slug)} style={{ backgroundColor: "var(--bg-sheet)" }} className="btn-secondary h-12 flex-1 text-base">
                {ar ? "غيّره" : "Change"}
              </button>
            )}
          </div>
        </>
      ) : (
        <form onSubmit={(e) => void save(e)} className="space-y-3">
          <label htmlFor="shop-slug" dir="ltr" className="block text-left text-sm font-medium text-[var(--ink-muted)]">{host}</label>
          <input
            id="shop-slug"
            dir="ltr"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={40}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError(null);
            }}
            aria-invalid={error !== null}
            style={{ backgroundColor: "var(--bg-sheet)" }}
            className="field-input h-13 w-full px-4 text-left text-lg font-bold"
          />
          <p className="text-sm font-medium text-[var(--ink-muted)]">
            {ar ? "الرابط القديم والكود المطبوع هيفضلوا شغالين" : "The old link and printed codes keep working"}
          </p>
          {error && <p role="alert" className="text-sm font-bold text-[var(--danger)]">{error}</p>}
          <div className="flex gap-2.5">
            <button type="submit" data-testid="save-link" disabled={busy || !clean || clean === info.slug} className="btn-primary h-12 flex-1 text-base disabled:opacity-45">{ar ? "احفظ" : "Save"}</button>
            <button type="button" onClick={() => { setTyped(null); setError(null); }} style={{ backgroundColor: "var(--bg-sheet)" }} className="btn-secondary h-12 flex-1 text-base">{ar ? "رجوع" : "Back"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
