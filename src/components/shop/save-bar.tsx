"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Sheet } from "@/components/counter/sheet";
import { useAppState } from "@/lib/design-context";

/** true: saved. A text: why not. null: they were asked something first and nothing is wrong. */
export type SaveResult = true | string | null;

/**
 * The one save button of a settings page. It stays in sight while something isn't saved,
 * says when it is, and asks before the page is left with changes on it.
 */
export function SaveBar({ dirty, onSave, notice }: { dirty: boolean; onSave: () => Promise<SaveResult>; notice?: string | null }) {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => void (timer.current !== null && window.clearTimeout(timer.current)), []);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== window.location.origin || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(a.pathname + a.search + a.hash);
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const save = async (): Promise<SaveResult> => {
    if (busy) return null;
    setBusy(true);
    setError(null);
    const res = await onSave();
    setBusy(false);
    if (typeof res === "string") setError(res);
    if (res === true) {
      setSaved(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setSaved(false), 2500);
    }
    return res;
  };

  const done = saved && !dirty;
  return (
    <div
      className={dirty ? "sticky z-30 bottom-[calc(var(--tabbar-space)+0.25rem)] lg:bottom-4" : ""}
      data-testid="save-bar"
    >
      <div
        style={dirty ? { backgroundColor: "var(--bg-sheet)", boxShadow: "0 8px 28px rgb(42 17 64 / 0.22)", borderRadius: "22px" } : undefined}
        className={dirty ? "p-2.5" : ""}
      >
        {(error || (dirty && notice)) && (
          <p role={error ? "alert" : undefined} className={`px-2 pb-2 pt-0.5 text-sm font-bold ${error ? "text-[var(--danger)]" : "text-[var(--ink-secondary)]"}`}>
            {error ?? notice}
          </p>
        )}
        <button
          type="button"
          data-testid="save"
          disabled={!dirty || busy}
          onClick={() => void save()}
          style={done ? { backgroundColor: "var(--positive)", color: "#fff", opacity: 1 } : undefined}
          className="btn-primary h-13 w-full px-8 text-base disabled:opacity-45"
        >
          {done && <Check className="h-5 w-5" />}
          <span role="status">{done ? (ar ? "اتحفظ" : "Saved") : ar ? "احفظ" : "Save"}</span>
        </button>
      </div>

      {leaveTo && (
        <Sheet title={ar ? "تحفظ التعديل؟" : "Save your changes?"} closeLabel={ar ? "إغلاق" : "Close"} onClose={() => setLeaveTo(null)} testId="leave-sheet">
          <div className="space-y-2.5">
            <button
              type="button"
              data-testid="leave-save"
              disabled={busy}
              onClick={async () => {
                const to = leaveTo;
                const res = await save();
                setLeaveTo(null);
                if (res === true) router.push(to);
              }}
              className="btn-primary h-13 w-full text-base"
            >
              {ar ? "احفظ" : "Save"}
            </button>
            <button type="button" data-testid="leave-drop" onClick={() => router.push(leaveTo)} className="btn-secondary h-13 w-full text-base">
              {ar ? "اخرج من غير حفظ" : "Leave without saving"}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
