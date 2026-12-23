"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, MessageCircle } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { HELP_STEPS } from "@/lib/help-steps";

const TILE = { borderRadius: "var(--radius-tile)" } as const;

/** "How to": one short video of the real screen for each job, only the jobs this person may do. */
export default function HelpPage() {
  const { locale, viewer, can, features } = useAppState();
  const ar = locale === "ar";
  const Back = ar ? ChevronRight : ChevronLeft;
  const [open, setOpen] = useState<string | null>(null);
  const steps = HELP_STEPS.filter((s) => (s.needs === "team" ? viewer.kind === "owner" && features.staff : can(s.needs)));
  const phone = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER;

  // Someone who only stamps has no bar to leave this page with
  const noBar = viewer.kind === "staff" && !can("view_reports") && !can("view_customers") && !can("edit_settings");

  return (
    <div className="mx-auto max-w-lg space-y-4" data-testid="help">
      {noBar && (
        <Link href="/dashboard/stamp" data-testid="help-back" className="btn-secondary inline-flex h-11 items-center gap-1.5 px-4 text-[15px]">
          <Back className="h-4 w-4" />
          {ar ? "رجوع للختم" : "Back to stamping"}
        </Link>
      )}
      <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "إزاي؟" : "How to"}</h1>
      <ul style={TILE} className="divide-y divide-[var(--border)] overflow-hidden bg-[var(--bg-subtle)]">
        {steps.map((step) => {
          const shown = open === step.id;
          const video = `/help/${step.id}-${ar ? "ar" : "en"}`;
          return (
            <li key={step.id}>
              <button
                type="button"
                data-testid={`help-${step.id}`}
                aria-expanded={shown}
                onClick={() => setOpen(shown ? null : step.id)}
                className="flex min-h-[64px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-start text-base font-bold text-[var(--ink)]"
              >
                <span className="min-w-0 flex-1">{ar ? step.title.ar : step.title.en}</span>
                <ChevronDown className={`h-5 w-5 shrink-0 text-[var(--ink-muted)] transition-transform ${shown ? "rotate-180" : ""}`} />
              </button>
              {shown && (
                <div className="space-y-4 px-4 pb-5">
                  {/* Downloaded only when opened: shop phones are often on mobile data */}
                  <video
                    key={video}
                    src={`${video}.mp4`}
                    poster={`${video}.jpg`}
                    controls
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    aria-label={ar ? step.title.ar : step.title.en}
                    className="mx-auto aspect-[390/844] w-full max-w-[270px] rounded-2xl border border-[var(--border)] bg-[var(--bg-sheet)]"
                  />
                  <ol className="space-y-2 text-[15px] font-semibold text-[var(--ink)]">
                    {step.lines.map((line, i) => (
                      <li key={line.en} className="flex gap-2.5">
                        <span className="tnum shrink-0 text-[var(--ink-muted)]">{i + 1}.</span>
                        <span>{ar ? line.ar : line.en}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {phone && viewer.kind === "owner" && (
        <a
          href={`https://wa.me/${phone}?text=${encodeURIComponent(ar ? "عندي سؤال عن تاني" : "I have a question about Tany")}`}
          target="_blank"
          rel="noreferrer"
          className="btn-secondary flex h-14 w-full items-center justify-center gap-2 text-base"
        >
          <MessageCircle className="h-5 w-5" />
          {ar ? "لسه عندك سؤال؟ ابعتلنا" : "Still stuck? Write to us"}
        </a>
      )}
    </div>
  );
}
