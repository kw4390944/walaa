"use client";

import React, { useState } from "react";
import { Mail } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase-live";

/** While a new shop waits for activation: open the message we sent, or ask for another one. */
export function ConfirmEmailNote({ email, ar }: { email: string; ar: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "wait" | "failed" | "done">("idle");

  const resend = async () => {
    setState("busy");
    const session = (await getBrowserSupabase()?.auth.getSession())?.data.session;
    const res = await fetch("/api/confirm-email", { method: "POST", headers: { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }, body: "{}" })
      .then((r) => r.json() as Promise<{ ok: boolean; code?: string }>)
      .catch(() => ({ ok: false, code: "NETWORK" }));
    setState(res.ok ? "sent" : res.code === "CONFIRMED" ? "done" : res.code === "TOO_MANY" ? "wait" : "failed");
  };

  if (state === "done") return null;
  return (
    <div data-testid="confirm-note" className="mt-5 rounded-2xl bg-[var(--bg-subtle)] p-4 text-start">
      <p className="flex items-start gap-3 text-base font-bold text-[var(--ink)]">
        <Mail className="mt-0.5 h-5 w-5 shrink-0" />
        <span className="min-w-0">
          {ar ? "افتح إيميلك وأكّده" : "Open your email and confirm it"}
          <span dir="ltr" className="block break-all text-sm font-semibold text-[var(--ink-secondary)] rtl:text-right">
            {email}
          </span>
        </span>
      </p>
      <button type="button" data-testid="confirm-resend" disabled={state === "busy" || state === "sent"} onClick={() => void resend()} className="mt-1 min-h-11 cursor-pointer ps-8 text-sm font-bold text-[var(--ink)] underline underline-offset-4 disabled:no-underline">
        {state === "sent" ? (ar ? "بعتنالك رسالة تانية" : "We sent another message") : ar ? "ماوصلتش؟ ابعتها تاني" : "Didn't get it? Send again"}
      </button>
      {(state === "wait" || state === "failed") && (
        <p role="alert" className="ps-8 text-sm font-semibold text-[var(--danger)]">
          {state === "wait" ? (ar ? "استنى شوية وجرّب تاني" : "Wait a little and try again") : ar ? "ماتبعتتش، جرّب تاني" : "It wasn't sent, try again"}
        </p>
      )}
    </div>
  );
}
