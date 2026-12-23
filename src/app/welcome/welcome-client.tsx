"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { whatsappLink } from "@/lib/contact";
import { useAppState } from "@/lib/design-context";
import { passwordProblem, passwordProblemText } from "@/lib/password";
import { getBrowserSupabase } from "@/lib/supabase-live";

type Answer = { ok: true; shopName: string; email: string } | { ok: false; code: string };

async function ask(body: Record<string, string>): Promise<Answer> {
  try {
    const res = await fetch("/api/welcome", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as Answer;
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}

/** An owner opens the link from WhatsApp, chooses a password and is inside. */
export function WelcomeClient() {
  const router = useRouter();
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [token, setToken] = useState<string | null>(null);
  const [who, setWho] = useState<{ shopName: string; email: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false;
    const t = window.location.hash.slice(1);
    setToken(t);
    setProblem(null);
    void ask({ token: t }).then((res) => {
      if (gone) return;
      if (res.ok) setWho({ shopName: res.shopName, email: res.email });
      else setProblem(res.code);
    });
    return () => {
      gone = true;
    };
  }, [attempt]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!who || !token || busy) return;
    const weak = passwordProblem(password, who);
    if (weak) {
      setError(passwordProblemText(weak, ar));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await ask({ token, password });
    if (!res.ok) {
      setBusy(false);
      if (res.code === "LINK_OVER") setProblem(res.code);
      else setError(ar ? "ماتمش، جرّب تاني" : "That didn't work, try again");
      return;
    }
    await getBrowserSupabase()?.auth.signInWithPassword({ email: who.email, password });
    // The sign-in page sends them in, or says the shop is waiting for activation
    router.replace("/login");
  };

  return (
    <main style={{ paddingTop: "calc(var(--safe-top) + 1rem)", paddingBottom: "calc(var(--safe-bottom) + 1rem)" }} className="flex min-h-dvh items-center justify-center bg-[var(--bg-stage)] px-4">
      <div style={{ borderRadius: "var(--radius-sheet)", boxShadow: "var(--shadow-sheet)" }} className="w-full max-w-sm bg-[var(--bg-sheet)] p-7" data-testid="welcome">
        <BrandMark className="mx-auto h-14 w-14" />
        {problem ? (
          <div className="mt-5 space-y-5 text-center">
            <h1 className="text-2xl font-bold text-[var(--ink)]">
              {problem === "LINK_OVER" ? (ar ? "الرابط ده خلص" : "This link is over") : ar ? "مش قادر أفتح الرابط" : "Can't open the link"}
            </h1>
            {problem === "LINK_OVER" ? (
              <a href={whatsappLink(ar ? "صباح الخير\nالرابط بتاعي خلص، محتاج رابط جديد." : "Good morning\nMy link is over, I need a new one.")} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center justify-center rounded-full bg-[#25D366] text-base font-bold text-[#0B2214]">
                {ar ? "اطلب رابط جديد" : "Ask for a new link"}
              </a>
            ) : (
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-primary h-14 w-full text-lg">
                {ar ? "جرّب تاني" : "Try again"}
              </button>
            )}
          </div>
        ) : !who ? (
          <div aria-hidden className="mt-6 h-48 animate-pulse rounded-2xl bg-[var(--bg-subtle)]" />
        ) : (
          <form onSubmit={(e) => void save(e)} noValidate className="mt-4 space-y-5">
            <div className="text-center">
              <h1 className="text-2xl font-bold text-[var(--ink)]">{who.shopName}</h1>
              <p dir="ltr" className="mt-1 break-all text-base font-semibold text-[var(--ink-secondary)]">
                {who.email}
              </p>
            </div>
            {/* So the phone saves the password under the right name */}
            <input type="email" name="email" autoComplete="username" value={who.email} readOnly hidden />
            <div>
              <label htmlFor="new-password" className="mb-1.5 block text-base font-bold text-[var(--ink)]">
                {ar ? "اختار كلمة مرور" : "Choose a password"}
              </label>
              <div className="relative">
                <input id="new-password" type={show ? "text" : "password"} dir="ltr" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="field-input h-14 w-full pl-4 pr-14 text-lg font-semibold" />
                <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? (ar ? "اخفيها" : "Hide") : ar ? "وريني" : "Show"} className="absolute right-1.5 top-1.5 flex h-11 w-11 cursor-pointer items-center justify-center text-[var(--ink-muted)]">
                  {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              <p className="mt-2 text-[15px] font-semibold text-[var(--ink-muted)]">{ar ? "8 حروف أو أرقام على الأقل" : "At least 8 characters"}</p>
            </div>
            {error && (
              <p role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-[15px] font-bold text-[var(--danger)]">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy || !password} data-testid="welcome-save" className="btn-primary min-h-[60px] w-full text-lg">
              {busy ? (ar ? "ثانية واحدة…" : "One second…") : ar ? "ادخل" : "Continue"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
