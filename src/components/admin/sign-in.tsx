"use client";

import React, { useState } from "react";
import { Label, Problem } from "@/components/admin/ui";
import { BrandMark } from "@/components/brand-mark";
import { adminError } from "@/lib/admin-text";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase } from "@/lib/supabase-live";

export function AdminSignIn() {
  const { locale, syncFromSupabase } = useAppState();
  const ar = locale === "ar";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getBrowserSupabase();
    if (!sb || busy) return;
    setError(null);
    setBusy(true);
    try {
      const { error: wrong } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (wrong) {
        setError(wrong.code === "invalid_credentials" ? (ar ? "الإيميل أو كلمة المرور غلط" : "Wrong email or password") : adminError("NETWORK", ar));
        return;
      }
      const { data, error: failed } = await sb.rpc("owner_get_workspace");
      if (failed || (data?.profile as { role?: string } | undefined)?.role !== "admin") {
        await sb.auth.signOut();
        setPassword("");
        setError(failed ? adminError("NETWORK", ar) : ar ? "الحساب ده مش حساب الإدارة" : "This isn't the admin account");
        return;
      }
      await syncFromSupabase();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ paddingTop: "calc(var(--safe-top) + 1rem)", paddingBottom: "calc(var(--safe-bottom) + 1rem)" }} className="flex min-h-dvh items-center justify-center bg-[var(--bg-stage)] px-4">
      <form
        onSubmit={(e) => void signIn(e)}
        style={{ borderRadius: "var(--radius-sheet)", boxShadow: "var(--shadow-sheet)" }}
        className="w-full max-w-sm space-y-5 bg-[var(--bg-sheet)] p-7"
      >
        <div className="flex items-center gap-3">
          <BrandMark className="h-11 w-11" />
          <h1 className="text-2xl font-bold text-[var(--ink)]">{ar ? "إدارة تاني" : "Tany admin"}</h1>
        </div>
        <div>
          <Label htmlFor="admin-email">{ar ? "الإيميل" : "Email"}</Label>
          <input id="admin-email" type="email" dir="ltr" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="field-input h-13 w-full px-4 text-base font-semibold" />
        </div>
        <div>
          <Label htmlFor="admin-pass">{ar ? "كلمة المرور" : "Password"}</Label>
          <input id="admin-pass" type="password" dir="ltr" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="field-input h-13 w-full px-4 text-base font-semibold" />
        </div>
        {error && <Problem>{error}</Problem>}
        <button type="submit" disabled={busy} className="btn-primary h-14 w-full text-lg">
          {ar ? "ادخل" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
