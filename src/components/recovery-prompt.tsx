"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Smartphone } from "lucide-react";
import { answerRecovery } from "@/lib/api/staff";
import { counterError } from "@/lib/counter-text";
import type { Locale } from "@/lib/types";

export interface RecoveryQuestion {
  id: string;
  /** The counter code this customer scanned */
  token: string;
  name: string | null;
  phoneLast4: string;
}

export function readQuestion(raw: unknown): RecoveryQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  if (!q.id) return null;
  return {
    id: String(q.id),
    token: String(q.token ?? ""),
    name: q.name ? String(q.name) : null,
    phoneLast4: String(q.phoneLast4 ?? ""),
  };
}

/** A customer with a new phone is standing here: may they have their old card back? */
export function RecoveryPrompt({
  question,
  locale,
  onDone,
}: {
  question: RecoveryQuestion;
  locale: Locale;
  /** stamped: the same yes also gave today's stamp */
  onDone: (question: RecoveryQuestion, stamped: boolean) => void;
}) {
  const ar = locale === "ar";
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returned, setReturned] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  // Stamped a moment ago, so there is no stamp to celebrate: say that the card went back, then leave
  useEffect(() => {
    if (!returned) return;
    const timer = window.setTimeout(() => doneRef.current(question, false), 2200);
    return () => window.clearTimeout(timer);
  }, [returned, question]);

  const answer = async (yes: boolean) => {
    if (busy) return;
    setBusy(yes ? "yes" : "no");
    setError(null);
    const res = await answerRecovery(question.id, yes);
    setBusy(null);
    if (res.ok) {
      if (yes && !res.data.stamped) setReturned(true);
      else onDone(question, yes);
    } else if (res.code === "ALREADY_ANSWERED" || res.code === "NOT_FOUND" || res.code === "EXPIRED") {
      // Ran out, or the first try did get through
      onDone(question, yes);
    } else {
      setError(res.code === "NETWORK" ? (ar ? "النت مش واصل. جرّب تاني." : "No connection. Try again.") : counterError(res.code, locale));
    }
  };

  return createPortal(
    <div
      style={{ paddingTop: "calc(var(--safe-top) + 1rem)", paddingBottom: "calc(var(--safe-bottom) + 1rem)" }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 px-5"
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="recovery-title"
        data-counter-sheet
        data-testid="recovery-prompt"
        style={{ backgroundColor: "var(--bg-sheet)" }}
        className="w-full max-w-sm rounded-[28px] p-6 text-center outline-none"
      >
        <span
          style={{ backgroundColor: returned ? "var(--positive)" : "var(--brand-yellow)", color: returned ? "#fff" : "#2a1140" }}
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-full"
        >
          {returned ? <Check className="h-8 w-8" strokeWidth={3} /> : <Smartphone className="h-8 w-8" />}
        </span>
        <h2 id="recovery-title" className="mt-4 text-xl font-extrabold leading-snug text-[var(--ink)]">
          {returned ? (ar ? "كارته رجعله" : "They have their card back") : ar ? "زبون غيّر موبايله" : "Customer with a new phone"}
        </h2>
        {returned ? (
          <p className="mt-2 text-base font-semibold text-[var(--ink-secondary)]">{ar ? "وكان مختوم من شوية" : "Already stamped a moment ago"}</p>
        ) : (
          <>
            <div className="mt-4 rounded-2xl bg-[var(--bg-subtle)] px-4 py-3">
              {question.name && <p className="break-words text-lg font-extrabold text-[var(--ink)]">{question.name}</p>}
              <p className="text-base font-bold text-[var(--ink-secondary)]">
                {ar ? "رقمه آخره " : "Number ends in "}
                <span dir="ltr" className="tnum">
                  {question.phoneLast4}
                </span>
              </p>
            </div>
            <p className="mt-4 text-base font-semibold text-[var(--ink-secondary)]">{ar ? "هو اللي واقف قدامك؟" : "Is this the person in front of you?"}</p>
            {error && (
              <p role="alert" className="mt-3 text-[15px] font-bold text-[var(--danger)]">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void answer(true)}
              disabled={busy !== null}
              data-testid="recovery-yes"
              className="btn-primary mt-4 min-h-14 w-full text-lg"
            >
              {busy === "yes" ? "…" : ar ? "أيوه، رجّعله كارته" : "Yes, give the card back"}
            </button>
            <button
              type="button"
              onClick={() => void answer(false)}
              disabled={busy !== null}
              data-testid="recovery-no"
              className="btn-secondary mt-2.5 min-h-[52px] w-full text-base"
            >
              {busy === "no" ? "…" : ar ? "لأ، مش هو" : "No, it isn't"}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
