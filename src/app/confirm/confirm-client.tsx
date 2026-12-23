"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { useAppState } from "@/lib/design-context";

/** The owner opened the link in the message: the email is theirs. */
export function ConfirmClient() {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [state, setState] = useState<"busy" | "done" | "over" | "failed">("busy");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false;
    setState("busy");
    void fetch("/api/confirm-email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: window.location.hash.slice(1) }) })
      .then((res) => res.json() as Promise<{ ok: boolean; code?: string }>)
      .catch(() => ({ ok: false, code: "NETWORK" }))
      .then((res) => {
        if (!gone) setState(res.ok ? "done" : res.code === "LINK_OVER" ? "over" : "failed");
      });
    return () => {
      gone = true;
    };
  }, [attempt]);

  return (
    <main style={{ paddingTop: "calc(var(--safe-top) + 1rem)", paddingBottom: "calc(var(--safe-bottom) + 1rem)" }} className="flex min-h-dvh items-center justify-center bg-[var(--bg-stage)] px-4">
      <div data-testid="confirm-email" data-state={state} style={{ borderRadius: "var(--radius-sheet)", boxShadow: "var(--shadow-sheet)" }} className="w-full max-w-sm bg-[var(--bg-sheet)] p-7 text-center">
        {state === "done" ? <CheckCircle2 className="mx-auto h-14 w-14 text-[var(--positive)]" /> : <BrandMark className="mx-auto h-14 w-14" />}
        {state === "busy" ? (
          <div aria-hidden className="mt-6 h-28 animate-pulse rounded-2xl bg-[var(--bg-subtle)]" />
        ) : (
          <>
            <h1 className="mt-5 text-2xl font-bold text-[var(--ink)]">
              {state === "done" ? (ar ? "تمام، إيميلك اتأكد" : "Your email is confirmed") : state === "over" ? (ar ? "الرابط ده خلص" : "This link is over") : ar ? "مش قادر أفتح الرابط" : "Can't open the link"}
            </h1>
            {state === "over" && <p className="mt-2 text-base font-semibold text-[var(--ink-secondary)]">{ar ? "ادخل على حسابك واطلب رسالة جديدة." : "Sign in and ask for a new message."}</p>}
            {state === "failed" ? (
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-primary mt-6 h-14 w-full text-lg">
                {ar ? "جرّب تاني" : "Try again"}
              </button>
            ) : (
              <Link href="/login" className="btn-primary mt-6 h-14 w-full text-lg">
                {ar ? "ادخل" : "Continue"}
              </Link>
            )}
          </>
        )}
      </div>
    </main>
  );
}
