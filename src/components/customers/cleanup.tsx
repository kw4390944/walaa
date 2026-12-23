"use client";

import React, { useState } from "react";
import { Eraser, X } from "lucide-react";
import { useAppState } from "@/lib/design-context";

/** Undo a flood of fake sign-ups: clients who joined recently and never got a stamp. */
export function CleanupRecentSignups() {
  const { locale, deleteRecentCustomers } = useAppState();
  const isRtl = locale === "ar";
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(24);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const check = async (h: number) => {
    setBusy(true);
    setDone(null);
    try {
      setCount(await deleteRecentCustomers(h, true));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const n = await deleteRecentCustomers(hours, false);
      if (n !== null) {
        setDone(n);
        setCount(null);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="pt-4 text-center">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void check(hours);
          }}
          style={{ color: "var(--ink-muted)" }}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold hover:text-[var(--ink)]"
          data-testid="open-cleanup"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span>{isRtl ? "امسح تسجيلات وهمية" : "Remove recent fake sign-ups"}</span>
        </button>
      </div>
    );
  }

  return (
    <section
      style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
      className="space-y-3 p-5"
      data-testid="cleanup-panel"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--ink)]">
            {isRtl ? "امسح تسجيلات وهمية" : "Remove fake sign-ups"}
          </h2>
          <p style={{ color: "var(--ink-secondary)" }} className="mt-1 text-xs font-medium leading-relaxed">
            {isRtl
              ? "بيحذف بس اللي سجّلوا في الفترة دي وماخدوش ولا ختم. الزباين اللي عندهم أختام مش هيتأثروا."
              : "Only removes people who signed up in this period and never got a stamp. Customers with stamps are not touched."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={isRtl ? "إغلاق" : "Close"}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-sheet)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[1, 6, 24, 72].map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => {
              setHours(h);
              void check(h);
            }}
            style={{
              backgroundColor: hours === h ? "var(--bg-dock)" : "var(--bg-sheet)",
              color: hours === h ? "#FFFFFF" : "var(--ink)",
            }}
            className="h-9 cursor-pointer rounded-full px-4 text-xs font-bold"
          >
            {isRtl
              ? h === 1 ? "آخر ساعة" : h === 24 ? "آخر يوم" : h === 72 ? "آخر 3 أيام" : `آخر ${h} ساعات`
              : h === 1 ? "Last hour" : h === 24 ? "Last day" : h === 72 ? "Last 3 days" : `Last ${h} hours`}
          </button>
        ))}
      </div>

      {done !== null ? (
        <p role="status" style={{ color: "var(--positive)" }} className="text-sm font-bold">
          {isRtl ? `اتمسح ${done}` : `Removed ${done}`}
        </p>
      ) : count === null ? (
        <p style={{ color: "var(--ink-muted)" }} className="text-sm font-medium">
          {busy ? (isRtl ? "بنعدّ…" : "Counting…") : ""}
        </p>
      ) : count === 0 ? (
        <p style={{ color: "var(--ink-muted)" }} className="text-sm font-medium" data-testid="cleanup-count">
          {isRtl ? "مفيش تسجيلات بدون أختام في الفترة دي" : "No sign-ups without stamps in this period"}
        </p>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          style={{ backgroundColor: "var(--danger)", color: "#FFFFFF" }}
          className="h-11 cursor-pointer rounded-full px-5 text-sm font-bold disabled:opacity-50"
          data-testid="cleanup-delete"
        >
          {isRtl ? `امسح ${count}` : `Delete ${count}`}
        </button>
      )}
    </section>
  );
}
