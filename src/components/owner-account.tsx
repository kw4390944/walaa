"use client";

import React, { useState } from "react";
import { Check, Download, KeyRound, Share, Smartphone } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { passwordProblem, passwordProblemText } from "@/lib/password";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { useInstallPrompt } from "@/lib/use-install";

/** Owner account box: change password + install the dashboard on this phone. */
export function OwnerAccount() {
  const { locale, isLiveSupabase, activeBusiness } = useAppState();
  const isRtl = locale === "ar";
  const { canPrompt, promptInstall, isStandalone, isIos } = useInstallPrompt();

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const weak = passwordProblem(next, { shopName: activeBusiness.nameAr });
    if (weak) {
      setMessage({ tone: "error", text: passwordProblemText(weak, isRtl) });
      return;
    }
    if (next !== confirm) {
      setMessage({ tone: "error", text: isRtl ? "كلمتين المرور مش متطابقين" : "Passwords don't match" });
      return;
    }
    if (!isLiveSupabase) {
      setMessage({ tone: "ok", text: isRtl ? "تم التغيير (نسخة تجريبية)" : "Changed (demo)" });
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) return;
    setBusy(true);
    try {
      const { data } = await sb.auth.getSession();
      const email = data.session?.user.email;
      if (!email) {
        setMessage({ tone: "error", text: isRtl ? "سجّل دخول الأول" : "Please sign in first" });
        return;
      }
      const personal = passwordProblem(next, { email });
      if (personal) {
        setMessage({ tone: "error", text: passwordProblemText(personal, isRtl) });
        return;
      }
      // Check the current password first so an unlocked phone can't change it
      const check = await sb.auth.signInWithPassword({ email, password: current });
      if (check.error) {
        setMessage({ tone: "error", text: isRtl ? "كلمة المرور الحالية غلط" : "Current password is wrong" });
        return;
      }
      const { error } = await sb.auth.updateUser({ password: next });
      if (error) {
        setMessage({ tone: "error", text: error.message });
        return;
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ tone: "ok", text: isRtl ? "تم تغيير كلمة المرور ✓" : "Password changed ✓" });
    } catch {
      setMessage({ tone: "error", text: isRtl ? "مشكلة في الاتصال، جرّب تاني" : "Connection problem, try again" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-5 xl:grid-cols-2">
      <form
        onSubmit={(e) => void changePassword(e)}
        style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "var(--radius-tile)" }}
        className="space-y-3 p-5"
        data-testid="change-password"
      >
        <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
          <KeyRound className="h-5 w-5" />
          <span>{isRtl ? "تغيير كلمة المرور" : "Change password"}</span>
        </h2>
        <input
          type="password"
          dir="ltr"
          autoComplete="current-password"
          placeholder={isRtl ? "كلمة المرور الحالية" : "Current password"}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className="field-input h-12 w-full px-4 text-base"
          aria-label={isRtl ? "كلمة المرور الحالية" : "Current password"}
        />
        <input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          placeholder={isRtl ? "كلمة المرور الجديدة (٨ حروف على الأقل)" : "New password (8+ characters)"}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          className="field-input h-12 w-full px-4 text-base"
          aria-label={isRtl ? "كلمة المرور الجديدة" : "New password"}
        />
        <input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          placeholder={isRtl ? "اكتبها تاني" : "Repeat new password"}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="field-input h-12 w-full px-4 text-base"
          aria-label={isRtl ? "تأكيد كلمة المرور" : "Repeat new password"}
        />
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            style={{
              backgroundColor: message.tone === "ok" ? "var(--positive-soft)" : "var(--danger-soft)",
              color: message.tone === "ok" ? "var(--positive)" : "var(--danger)",
            }}
            className="rounded-2xl px-4 py-2.5 text-xs font-bold"
          >
            {message.text}
          </p>
        )}
        <button type="submit" disabled={busy || !current || !next} className="btn-primary h-11 px-6 text-sm disabled:opacity-50">
          <Check className="h-4 w-4" />
          <span>{isRtl ? "حفظ كلمة المرور" : "Save password"}</span>
        </button>
      </form>

      {!isStandalone && (
        <div
          style={{ backgroundColor: "var(--tile-sky)", borderRadius: "var(--radius-tile)" }}
          className="space-y-3 p-5"
          data-testid="install-dashboard"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
            <Smartphone className="h-5 w-5" />
            <span>{isRtl ? "ثبّت لوحة المحل على موبايلك" : "Install the shop dashboard"}</span>
          </h2>
          <p style={{ color: "var(--ink-secondary)" }} className="text-sm font-medium leading-relaxed">
            {isRtl
              ? "هتظهر أيقونة «تاني للمحل» على الشاشة الرئيسية وتفتح اللوحة على طول."
              : "A “تاني للمحل” icon on your home screen that opens straight into the dashboard."}
          </p>
          {canPrompt ? (
            <button type="button" onClick={() => void promptInstall()} className="btn-primary h-11 px-6 text-sm">
              <Download className="h-4 w-4" />
              <span>{isRtl ? "تثبيت" : "Install"}</span>
            </button>
          ) : (
            <p
              style={{ color: "var(--ink-secondary)", backgroundColor: "var(--bg-sheet)" }}
              className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium leading-relaxed"
            >
              <Share className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {isIos
                  ? isRtl
                    ? "في Safari: اضغط زر المشاركة ⬆︎ ثم «إضافة إلى الشاشة الرئيسية». أول مرة تفتح الأيقونة هتسجل دخول مرة واحدة بس."
                    : "In Safari: tap Share ⬆︎ then “Add to Home Screen”. The first time you open the icon, sign in once."
                  : isRtl
                    ? "من قائمة المتصفح ⋮ اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»."
                    : "From the browser menu ⋮ choose “Install app” or “Add to Home screen”."}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
