"use client";

import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Problem } from "@/components/admin/ui";
import { adminError, readCode } from "@/lib/admin-text";

/** Six boxes' worth of digits in one field; goes by itself after the sixth. */
export function CodeField({ ar, onCode, label }: { ar: boolean; onCode: (code: string) => Promise<{ ok: true } | { ok: false; code: string }>; label: string }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (text: string) => {
    const digits = readCode(text);
    setCode(digits);
    setError(null);
    if (digits.length < 6 || busy) return;
    setBusy(true);
    const res = await onCode(digits);
    setBusy(false);
    if (!res.ok) {
      setCode("");
      setError(adminError(res.code, ar));
    }
  };
  return (
    <div className="space-y-4">
      <input
        value={code}
        onChange={(e) => void change(e.target.value)}
        readOnly={busy}
        aria-label={label}
        data-testid="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        dir="ltr"
        placeholder="000000"
        className={`field-input tnum h-16 w-full px-4 text-center text-3xl font-bold tracking-[0.3em] ${busy ? "opacity-60" : ""}`}
      />
      {error && <Problem>{error}</Problem>}
    </div>
  );
}

/** Signing in, second step */
export function CodeStep({ ar, onCode, onLeave }: { ar: boolean; onCode: (code: string) => Promise<{ ok: true } | { ok: false; code: string }>; onLeave: () => void }) {
  return (
    <main style={{ paddingTop: "calc(var(--safe-top) + 1rem)", paddingBottom: "calc(var(--safe-bottom) + 1rem)" }} className="flex min-h-dvh items-center justify-center bg-[var(--bg-stage)] px-4">
      <div data-testid="code-step" style={{ borderRadius: "var(--radius-sheet)", boxShadow: "var(--shadow-sheet)" }} className="w-full max-w-sm space-y-5 bg-[var(--bg-sheet)] p-7 text-center">
        <ShieldCheck className="mx-auto h-12 w-12 text-[var(--positive)]" />
        <div>
          <h1 className="text-2xl font-bold text-[var(--ink)]">{ar ? "اكتب الكود" : "Enter the code"}</h1>
          <p className="mt-1 text-base font-semibold text-[var(--ink-secondary)]">{ar ? "6 أرقام من Google Authenticator" : "6 digits from Google Authenticator"}</p>
        </div>
        <CodeField ar={ar} onCode={onCode} label={ar ? "الكود" : "Code"} />
        <button type="button" onClick={onLeave} data-testid="code-leave" className="min-h-11 cursor-pointer px-4 text-[15px] font-bold text-[var(--ink-muted)]">
          {ar ? "ادخل بحساب تاني" : "Use another account"}
        </button>
      </div>
    </main>
  );
}
