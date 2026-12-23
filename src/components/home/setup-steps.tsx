"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { getSetup, markSetup, type SetupAnswer } from "@/lib/api/shop";
import { useAppState } from "@/lib/design-context";

/** A new shop's first steps. Gone for good once they are all done. */
export function SetupSteps() {
  const { locale, viewer, isLiveSupabase, activeBusiness } = useAppState();
  const ar = locale === "ar";
  const [setup, setSetup] = useState<SetupAnswer | null>(null);
  const owner = viewer.kind === "owner";

  useEffect(() => {
    if (!owner || !isLiveSupabase) return;
    let gone = false;
    void getSetup().then((res) => {
      if (!gone && res.ok) setSetup(res.data);
    });
    return () => {
      gone = true;
    };
  }, [owner, isLiveSupabase, activeBusiness.id]);

  const steps = setup
    ? [
        { key: "gift", done: setup.gift, href: "/dashboard/program", text: ar ? "اختار الهدية" : "Choose the gift" },
        { key: "poster", done: setup.poster, href: "/dashboard/program#poster", text: ar ? "اطبع الكود" : "Print your code" },
        ...(setup.staff === null ? [] : [{ key: "staff", done: setup.staff, href: "/dashboard/team", text: ar ? "ضيف موظف" : "Add a helper" }]),
        { key: "stamp", done: setup.stamp, href: "/dashboard/stamp", text: ar ? "اختم أول ختم" : "Give the first stamp" },
      ]
    : [];
  const left = steps.filter((s) => !s.done).length;
  const finished = setup !== null && !setup.done && left === 0;

  useEffect(() => {
    if (finished) void markSetup("done");
  }, [finished]);

  if (!setup || setup.done || left === 0) return null;
  const Chevron = ar ? ChevronLeft : ChevronRight;

  return (
    <section data-testid="setup-steps" style={{ borderRadius: "var(--radius-tile)" }} className="bg-[var(--bg-subtle)] p-4">
      <h2 className="text-lg font-bold text-[var(--ink)]">
        {ar ? "ابدأ من هنا" : "Start here"}
        <span className="tnum ms-2 text-sm text-[var(--ink-muted)]">{steps.length - left}/{steps.length}</span>
      </h2>
      <ol className="mt-2 divide-y divide-[var(--border)]">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link href={s.href} data-testid={`setup-${s.key}`} data-done={s.done} className="flex min-h-[52px] items-center gap-3">
              <span
                style={s.done ? { backgroundColor: "var(--positive)", color: "#fff" } : { backgroundColor: "var(--bg-sheet)", color: "var(--ink)" }}
                className="tnum flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
              >
                {s.done ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className={`min-w-0 flex-1 text-base font-bold ${s.done ? "text-[var(--ink-muted)] line-through" : "text-[var(--ink)]"}`}>{s.text}</span>
              {!s.done && <Chevron className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
