"use client";

import React, { useState } from "react";
import { Undo2 } from "lucide-react";
import { undo } from "@/lib/api/staff";
import { counterError } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";

/** Staff may take back their last minutes; whoever manages the shop, any time (same rule as the database) */
export function useMayUndo() {
  const { can } = useAppState();
  return (e: { kind: string; at: string; reversedAt?: string | null }) =>
    !e.reversedAt &&
    (e.kind === "stamp" ? can("stamp") : e.kind === "redeem" && can("redeem")) &&
    (can("edit_settings") || Date.now() - new Date(e.at).getTime() < 10 * 60_000);
}

/** Takes back a stamp or a gift, after one more tap. */
export function UndoButton({ id, kind, small = false, onDone }: { id: string; kind: "stamp" | "redeem"; small?: boolean; onDone: () => void }) {
  const { locale, applyServerCard } = useAppState();
  const ar = locale === "ar";
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = kind === "stamp" ? (ar ? "رجّع الختم" : "Take back the stamp") : ar ? "رجّع الهدية" : "Take back the gift";

  const go = async () => {
    setBusy(true);
    const res = await undo(id);
    setBusy(false);
    setAsking(false);
    if (!res.ok) {
      setError(res.code === "NETWORK" ? (ar ? "مفيش نت، جرّب تاني" : "No connection, try again") : counterError(res.code, locale));
      return;
    }
    const card = res.data.card;
    if (card && typeof card === "object") applyServerCard(card as Record<string, unknown>);
    onDone();
  };

  if (asking) {
    return (
      <div className="flex w-full items-center gap-2">
        <button type="button" data-testid="undo-yes" disabled={busy} onClick={() => void go()} className="h-11 flex-1 cursor-pointer rounded-full bg-[var(--danger)] px-4 text-[15px] font-bold text-white disabled:opacity-60">
          {text}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className="btn-secondary h-11 px-5 text-[15px]">
          {ar ? "لأ" : "No"}
        </button>
      </div>
    );
  }
  return (
    <>
      {error && (
        <p role="alert" className="w-full text-sm font-bold text-[var(--danger)]">
          {error}
        </p>
      )}
      <button
        type="button"
        data-testid="undo"
        aria-label={text}
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={small ? "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]" : "btn-secondary h-11 px-4 text-[15px]"}
      >
        <Undo2 className="h-4.5 w-4.5" />
        {!small && text}
      </button>
    </>
  );
}
