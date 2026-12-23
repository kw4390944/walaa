"use client";

import React, { useState } from "react";
import { Gift, Stamp, Undo2 } from "lucide-react";
import type { MyDay } from "@/lib/api/staff";
import { stampWord } from "@/lib/counter-text";
import { cairoDay, formatDayLabel, formatTime } from "@/lib/time-format";
import type { Locale } from "@/lib/types";

/** The last 10 things this person did, newest first, each one can be taken back. */
export function MyDayList({
  day,
  failed,
  locale,
  onUndo,
  onReload,
}: {
  day: MyDay | null;
  failed: boolean;
  locale: Locale;
  onUndo: (txId: string) => Promise<void>;
  onReload: () => void;
}) {
  const ar = locale === "ar";
  const [sureId, setSureId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!day) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-3">
        {failed ? (
          <>
            <p style={{ color: "var(--danger)" }} className="text-base font-bold">
              {ar ? "النت مش واصل" : "No connection"}
            </p>
            <button type="button" onClick={onReload} className="btn-secondary h-11 px-5 text-[15px]">
              {ar ? "جرّب تاني" : "Try again"}
            </button>
          </>
        ) : (
          <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-[var(--border-strong)] border-t-[var(--ink)]" />
        )}
      </div>
    );
  }
  if (day.last.length === 0) {
    return (
      <p className="py-16 text-center text-base font-semibold text-[var(--ink-muted)]">
        {ar ? "لسه ماختمتش لحد" : "You haven't stamped anyone yet"}
      </p>
    );
  }
  return (
    <ul className="space-y-2" data-testid="my-day-list">
      {day.last.map((t) => {
        const today = cairoDay(t.at) === cairoDay(new Date());
        const what =
          t.type === "reward_redeem" ? t.gift || (ar ? "هدية" : "Gift") : stampWord(Math.max(1, t.delta), locale);
        return (
          <li key={t.id} className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] py-2 pe-2 ps-3">
            <span
              style={
                t.type === "reward_redeem"
                  ? { backgroundColor: "var(--brand-yellow)", color: "#2a1140" }
                  : { backgroundColor: "var(--tile-mint)", color: "var(--tile-mint-ink)" }
              }
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${t.reversed ? "opacity-40" : ""}`}
            >
              {t.type === "reward_redeem" ? <Gift className="h-[18px] w-[18px]" /> : <Stamp className="h-[18px] w-[18px]" />}
            </span>
            <span className={`min-w-0 flex-1 ${t.reversed ? "opacity-55" : ""}`}>
              <span className={`block truncate text-base font-extrabold text-[var(--ink)] ${t.reversed ? "line-through" : ""}`}>
                <bdi>{t.name}</bdi>
              </span>
              <span className="tnum block truncate text-sm font-semibold text-[var(--ink-muted)]">
                <bdi>{what}</bdi> · {today ? formatTime(t.at, locale) : formatDayLabel(t.at, locale)}
              </span>
            </span>
            {t.reversed ? (
              <span className="shrink-0 px-3 text-sm font-bold text-[var(--ink-muted)]">{ar ? "رجع" : "Undone"}</span>
            ) : t.canUndo ? (
              <button
                type="button"
                disabled={busyId !== null}
                data-testid="day-undo"
                onClick={() => {
                  if (sureId !== t.id) {
                    setSureId(t.id);
                    return;
                  }
                  setBusyId(t.id);
                  void onUndo(t.id).finally(() => {
                    setBusyId(null);
                    setSureId(null);
                  });
                }}
                style={sureId === t.id ? { backgroundColor: "var(--danger)", color: "#fff" } : { backgroundColor: "var(--bg-sheet)", color: "var(--ink)" }}
                className="flex h-11 min-w-[88px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-[15px] font-bold disabled:opacity-50"
              >
                {busyId === t.id ? (
                  "…"
                ) : sureId === t.id ? (
                  ar ? "متأكد؟" : "Sure?"
                ) : (
                  <>
                    <Undo2 className="h-4 w-4" />
                    {ar ? "رجوع" : "Undo"}
                  </>
                )}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
