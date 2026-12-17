"use client";

import React, { useEffect, useState } from "react";
import { isRunningStandalone } from "@/lib/use-install";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, CheckCircle2, Clock, KeyRound, MessageCircle, RefreshCw } from "lucide-react";
import { CATEGORY_PRESETS } from "@/lib/domain";
import { springs } from "@/lib/motion";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { useAppState } from "@/lib/design-context";
import { IndustryEmblem } from "@/components/industry-icons";
import { WalaaMark } from "@/components/walaa-mark";
import type { BusinessCategory } from "@/lib/types";
import { isValidStaffUsername, normalizeStaffUsername, staffEmail } from "@/lib/staff";

const CATEGORIES: BusinessCategory[] = [
  "barbershop",
  "cafe",
  "car_wash",
  "restaurant",
  "salon",
  "other",
];

const WHATSAPP_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "201017201075";

interface GatedState {
  shopName: string;
  email: string;
  phoneWa: string;
  expired: boolean;
}

export default function OwnerLoginPage() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const { locale, isLiveSupabase, syncFromSupabase, signOutOwner } = useAppState();
  const isRtl = locale === "ar";

  const [mode, setMode] = useState<"signin" | "staff" | "signup">("signin");
  const [username, setUsername] = useState("");
  const [staffBlocked, setStaffBlocked] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [shopName, setShopName] = useState("");
  const [phoneWa, setPhoneWa] = useState("");
  const [category, setCategory] = useState<BusinessCategory>("barbershop");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inInstalledApp, setInInstalledApp] = useState(false);
  useEffect(() => setInInstalledApp(isRunningStandalone()), []);
  const [gated, setGated] = useState<GatedState | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [codeStatus, setCodeStatus] = useState<string | null>(null);

  const checkLiveAccessAndRoute = async (): Promise<boolean> => {
    const sb = getBrowserSupabase();
    if (!sb) return false;
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (!session?.user) return false;

    const { data } = await sb.rpc("owner_get_workspace");
    const profile = data?.profile as
      | {
          kind?: "owner" | "staff";
          role: string;
          access_expires_at: string | null;
          shop_name: string | null;
          email: string | null;
          phone_wa: string | null;
        }
      | undefined;

    if (!profile) return false;
    if (profile.kind === "staff") {
      const ok = profile.access_expires_at !== null && new Date(profile.access_expires_at).getTime() > Date.now();
      setPassword("");
      if (ok) {
        await syncFromSupabase();
        setUsername("");
        router.replace("/dashboard");
        return true;
      }
      await signOutOwner();
      setStaffBlocked(true);
      return false;
    }
    const isAdmin = profile.role === "admin";
    const active =
      isAdmin ||
      (profile.access_expires_at !== null &&
        new Date(profile.access_expires_at).getTime() > Date.now());

    if (active) {
      await syncFromSupabase();
      setEmail("");
      setPassword("");
      router.replace(isAdmin ? "/admin" : "/dashboard");
      return true;
    }

    setEmail("");
    setPassword("");
    setGated({
      shopName: profile.shop_name || shopName || "My Shop",
      email: profile.email || session.user.email || email,
      phoneWa: profile.phone_wa || phoneWa || "",
      expired:
        profile.access_expires_at !== null &&
        new Date(profile.access_expires_at).getTime() <= Date.now(),
    });
    return false;
  };

  useEffect(() => {
    if (isLiveSupabase) {
      void checkLiveAccessAndRoute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLiveSupabase]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password.trim()) {
      setError(isRtl ? "أدخل البريد الإلكتروني وكلمة المرور" : "Enter your email and password");
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) {
      router.push("/dashboard");
      return;
    }
    setBusy(true);
    try {
      const { error: authErr } = await sb.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) {
        setError(
          isRtl
            ? "بيانات الدخول غير صحيحة أو الحساب غير مؤكد"
            : authErr.message || "Invalid login credentials",
        );
        return;
      }
      await checkLiveAccessAndRoute();
    } finally {
      setBusy(false);
    }
  };

  const handleStaffSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStaffBlocked(false);
    const user = normalizeStaffUsername(username);
    if (!user || !password) {
      setError(isRtl ? "اكتب اسم المستخدم وكلمة المرور" : "Enter your username and password");
      return;
    }
    if (!isValidStaffUsername(user)) {
      setError(isRtl ? "اسم المستخدم غلط. اسأل صاحب المحل عليه." : "That username isn't valid. Ask the shop owner for it.");
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) {
      router.push("/dashboard");
      return;
    }
    setBusy(true);
    try {
      const { error: authErr } = await sb.auth.signInWithPassword({ email: staffEmail(user), password });
      if (authErr) {
        setError(isRtl ? "اسم المستخدم أو كلمة المرور غلط" : "Wrong username or password");
        return;
      }
      await checkLiveAccessAndRoute();
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!shopName.trim() || !email.trim() || !password.trim() || !phoneWa.trim()) {
      setError(
        isRtl
          ? "أكمل اسم المحل، رقم الواتساب، البريد الإلكتروني، وكلمة المرور"
          : "Fill in shop name, WhatsApp number, email, and password",
      );
      return;
    }
    if (password.length < 6) {
      setError(isRtl ? "كلمة المرور يجب أن تكون ٦ أحرف على الأقل" : "Password must be at least 6 characters");
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) {
      router.push("/dashboard");
      return;
    }
    setBusy(true);
    try {
      const { data: signUpData, error: signUpErr } = await sb.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: ownerName.trim() || shopName.trim(),
            shop_name: shopName.trim(),
            category,
            phone_wa: phoneWa.trim(),
          },
        },
      });
      if (signUpErr) {
        setError(signUpErr.message);
        return;
      }
      if (signUpData.session) {
        await checkLiveAccessAndRoute();
      } else {
        setEmail("");
        setPassword("");
        setGated({
          shopName: shopName.trim(),
          email: email.trim(),
          phoneWa: phoneWa.trim(),
          expired: false,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getBrowserSupabase();
    if (!sb || !codeInput.trim()) return;
    setCodeStatus(null);
    setBusy(true);
    try {
      const { error: rpcErr } = await sb.rpc("redeem_access_code", { p_code: codeInput.trim() });
      if (rpcErr) {
        setCodeStatus(isRtl ? "الكود غير صحيح أو مستخدم من قبل" : "Invalid or already used code");
        return;
      }
      await checkLiveAccessAndRoute();
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshAccess = async () => {
    setCodeStatus(null);
    setBusy(true);
    try {
      const unlocked = await checkLiveAccessAndRoute();
      if (!unlocked) {
        setCodeStatus(
          isRtl
            ? "لم يتم التفعيل بعد — تواصل معنا على واتساب للتفعيل الفوري"
            : "Still pending activation — message us on WhatsApp to activate",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (gated) {
    const waText = encodeURIComponent(
      isRtl
        ? `أهلاً، سجلت محلي "${gated.shopName}" في ولاء وأريد تفعيل الاشتراك.\nالبريد: ${gated.email}\nالواتساب: ${gated.phoneWa}`
        : `Hi, I signed up my shop "${gated.shopName}" on Walaa and would like to activate access.\nEmail: ${gated.email}\nWhatsApp: ${gated.phoneWa}`,
    );
    const waHref = `https://wa.me/${WHATSAPP_NUMBER}?text=${waText}`;

    return (
      <main className="mx-auto flex min-h-[calc(100dvh-88px)] max-w-[460px] flex-col justify-center px-4 py-8">
        <motion.div
          initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={springs.gentle}
          style={{
            backgroundColor: "var(--bg-sheet)",
            borderRadius: "var(--radius-sheet)",
            boxShadow: "var(--shadow-sheet)",
          }}
          className="p-7 text-center sm:p-8"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Clock className="h-7 w-7" />
          </div>

          <h1 className="mt-4 text-2xl font-bold text-[var(--ink)]">
            {gated.expired
              ? isRtl
                ? "انتهى اشتراك محلك"
                : "Subscription expired"
              : isRtl
                ? "حسابك في انتظار التفعيل"
                : "Waiting for activation"}
          </h1>

          <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-sm leading-relaxed">
            {isRtl
              ? `تم تسجيل "${gated.shopName}" بنجاح. تواصل معنا عبر واتساب لاختيار الباقة (شهر، شهرين، ٣ شهور أو سنة) وتفعيل لوحة التحكم فوراً.`
              : `"${gated.shopName}" is registered. Message us on WhatsApp to choose your plan (1, 2, 3 months or 1 year) and activate your dashboard immediately.`}
          </p>

          <div
            style={{ backgroundColor: "var(--bg-subtle)" }}
            className="mt-5 rounded-2xl p-3.5 text-start text-xs font-semibold text-[var(--ink-secondary)]"
          >
            <div className="flex justify-between gap-2 py-1">
              <span>{isRtl ? "المحل" : "Shop"}</span>
              <span className="font-bold text-[var(--ink)]">{gated.shopName}</span>
            </div>
            <div className="flex justify-between gap-2 py-1">
              <span>{isRtl ? "البريد" : "Email"}</span>
              <span dir="ltr" className="bidi-ltr font-bold text-[var(--ink)]">
                {gated.email}
              </span>
            </div>
          </div>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 flex h-13 w-full items-center justify-center gap-2.5 rounded-full bg-[#25D366] text-base font-bold text-[#0B2214] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            <MessageCircle className="h-5 w-5" />
            <span>{isRtl ? "تواصل عبر واتساب للتفعيل" : "Open WhatsApp to Activate"}</span>
          </a>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefreshAccess()}
            className="btn-secondary mt-3 h-11 w-full text-sm"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
            <span>{isRtl ? "تم التفعيل؟ تحديث الحالة" : "Activated? Refresh status"}</span>
          </button>

          <form onSubmit={(e) => void handleRedeemCode(e)} className="mt-6 border-t border-[var(--border)] pt-5">
            <label
              htmlFor="vip-code"
              className="mb-2 flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--ink-muted)]"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{isRtl ? "معاك كود تفعيل؟" : "Have an activation code?"}</span>
            </label>
            <div className="flex gap-2">
              <input
                id="vip-code"
                type="text"
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                className="field-input tnum h-11 flex-1 px-3.5 text-center text-sm font-bold uppercase"
              />
              <button type="submit" disabled={busy} className="btn-primary h-11 px-4 text-sm">
                <CheckCircle2 className="h-4 w-4" />
                <span>{isRtl ? "تفعيل" : "Apply"}</span>
              </button>
            </div>
            {codeStatus && (
              <p style={{ color: "var(--danger)" }} className="mt-2 text-xs font-semibold">
                {codeStatus}
              </p>
            )}
          </form>

          <div className="mt-5 flex items-center justify-center text-xs font-semibold text-[var(--ink-muted)]">
            <button
              type="button"
              onClick={() => {
                void signOutOwner();
                setGated(null);
              }}
              className="cursor-pointer hover:text-[var(--ink)]"
            >
              {isRtl ? "تسجيل خروج" : "Sign out"}
            </button>
          </div>
        </motion.div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-88px)] max-w-[480px] flex-col justify-center px-4 py-8">
      <motion.div
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.gentle}
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "var(--radius-sheet)",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="p-7 sm:p-8"
      >
        <div className="flex flex-col items-center text-center">
          <WalaaMark variant="auto" className="h-11 w-11" />
          <h1 className="mt-3 text-2xl font-bold text-[var(--ink)]">
            {mode === "signin"
              ? isRtl
                ? "تسجيل دخول صاحب المحل"
                : "Business Owner Sign In"
              : mode === "staff"
                ? isRtl
                  ? "دخول الموظفين"
                  : "Staff sign in"
                : isRtl
                ? "سجّل محلك في ولاء"
                : "Register your shop on Walaa"}
          </h1>
        </div>

        <div
          style={{ backgroundColor: "var(--bg-subtle)" }}
          className="mt-6 grid grid-cols-3 gap-1 rounded-full p-1"
        >
          {(["signin", "staff", "signup"] as const).map((tab) => {
            const active = mode === tab;
            return (
              <button
                key={tab}
                type="button"
                data-testid={`auth-tab-${tab}`}
                onClick={() => {
                  setMode(tab);
                  setError(null);
                  setStaffBlocked(false);
                }}
                style={{ color: active ? "#FFFFFF" : "var(--ink-muted)" }}
                className="relative h-10 cursor-pointer rounded-full text-sm font-bold transition-colors"
              >
                {active && (
                  <motion.span
                    layoutId="auth-mode-pill"
                    transition={springs.pill}
                    style={{ backgroundColor: "var(--bg-dock)" }}
                    className="absolute inset-0 rounded-full"
                  />
                )}
                <span className="relative z-10">
                  {tab === "signin"
                    ? isRtl
                      ? "صاحب المحل"
                      : "Owner"
                    : tab === "staff"
                      ? isRtl
                        ? "موظف"
                        : "Staff"
                      : isRtl
                      ? "حساب جديد"
                      : "Create Account"}
                </span>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {mode === "signin" ? (
            <motion.form
              key="signin"
              onSubmit={(e) => void handleSignIn(e)}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={springs.snappy}
              className="mt-6 space-y-4"
            >
              {inInstalledApp && (
                <p
                  data-testid="installed-app-note"
                  style={{ backgroundColor: "var(--tile-sky)", color: "var(--ink)" }}
                  className="rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed"
                >
                  {isRtl
                    ? "أول مرة تفتح التطبيق من الشاشة الرئيسية: سجّل دخول مرة واحدة وهتفضل مسجّل على طول."
                    : "First time opening the app from your home screen: sign in once and you'll stay signed in."}
                </p>
              )}
              <div>
                <label htmlFor="li-email" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "البريد الإلكتروني" : "Email"}
                </label>
                <input
                  id="li-email"
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>

              <div>
                <label htmlFor="li-pass" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "كلمة المرور" : "Password"}
                </label>
                <input
                  id="li-pass"
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
                <a
                  href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
                    isRtl
                      ? `أهلاً، نسيت كلمة المرور بتاعة حسابي في ولاء.\nالبريد: ${email.trim() || "—"}`
                      : `Hi, I forgot my Walaa password.\nEmail: ${email.trim() || "—"}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="forgot-password"
                  style={{ color: "var(--ink-secondary)" }}
                  className="mt-2 inline-block text-xs font-bold underline-offset-2 hover:underline"
                >
                  {isRtl ? "نسيت كلمة المرور؟ كلمنا على واتساب" : "Forgot password? Message us on WhatsApp"}
                </a>
              </div>

              {error && (
                <p
                  role="alert"
                  style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
                  className="rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed"
                >
                  {error}
                </p>
              )}

              <button type="submit" disabled={busy} className="btn-primary h-13 w-full text-base">
                <span>{isRtl ? "دخول للوحة التحكم" : "Sign In"}</span>
                <ArrowRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </motion.form>
          ) : mode === "staff" ? (
            <motion.form
              key="staff"
              data-testid="staff-login"
              onSubmit={(e) => void handleStaffSignIn(e)}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={springs.snappy}
              className="mt-6 space-y-4"
            >
              {staffBlocked && (
                <p
                  role="alert"
                  data-testid="staff-blocked"
                  style={{ backgroundColor: "var(--warning-soft)", color: "var(--warning)" }}
                  className="rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed"
                >
                  {isRtl
                    ? "حسابك متوقف دلوقتي، أو اشتراك المحل خلص. كلّم صاحب المحل."
                    : "Your account is switched off, or the shop's subscription ended. Talk to the shop owner."}
                </p>
              )}
              <div>
                <label htmlFor="li-user" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "اسم المستخدم" : "Username"}
                </label>
                <input
                  id="li-user"
                  type="text"
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>
              <div>
                <label htmlFor="li-staff-pass" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "كلمة المرور" : "Password"}
                </label>
                <input
                  id="li-staff-pass"
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
                <p style={{ color: "var(--ink-muted)" }} className="mt-2 text-xs font-semibold">
                  {isRtl ? "صاحب المحل هو اللي بيعمل حسابك وبيغيّر كلمة المرور." : "The shop owner creates your account and resets your password."}
                </p>
              </div>
              {error && (
                <p
                  role="alert"
                  style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
                  className="rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed"
                >
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="btn-primary h-13 w-full text-base">
                <span>{isRtl ? "دخول" : "Sign in"}</span>
                <ArrowRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </motion.form>
          ) : (
            <motion.form
              key="signup"
              onSubmit={(e) => void handleSignUp(e)}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={springs.snappy}
              className="mt-6 space-y-4"
            >
              <div>
                <p className="mb-2 text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "نوع النشاط" : "Business type"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {CATEGORIES.map((cat) => {
                    const p = CATEGORY_PRESETS[cat];
                    const active = cat === category;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        style={{
                          backgroundColor: active ? "var(--bg-dock)" : "var(--bg-subtle)",
                          color: active ? "#FFFFFF" : "var(--ink)",
                        }}
                        className="flex h-11 cursor-pointer items-center gap-2 rounded-2xl px-3 text-start text-xs font-bold transition-colors"
                      >
                        <IndustryEmblem category={cat} className="h-4 w-4 shrink-0" />
                        <span className="truncate">{isRtl ? p.labelAr : p.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="su-shop" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                    {isRtl ? "اسم المحل" : "Shop name"}
                  </label>
                  <input
                    id="su-shop"
                    type="text"
                    maxLength={50}
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="field-input h-12 w-full px-3.5 text-sm font-medium"
                  />
                </div>
                <div>
                  <label htmlFor="su-owner" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                    {isRtl ? "اسمك" : "Your name"}
                  </label>
                  <input
                    id="su-owner"
                    type="text"
                    maxLength={50}
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="field-input h-12 w-full px-3.5 text-sm font-medium"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="su-wa" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "رقم الواتساب" : "WhatsApp number"}
                </label>
                <input
                  id="su-wa"
                  type="tel"
                  inputMode="numeric"
                  dir="ltr"
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="field-input tnum h-12 w-full px-3.5 text-sm font-medium"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="su-email" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                    {isRtl ? "البريد الإلكتروني" : "Email"}
                  </label>
                  <input
                    id="su-email"
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="field-input h-12 w-full px-3.5 text-sm font-medium"
                  />
                </div>
                <div>
                  <label htmlFor="su-pass" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                    {isRtl ? "كلمة المرور" : "Password"}
                  </label>
                  <input
                    id="su-pass"
                    type="password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="field-input h-12 w-full px-3.5 text-sm font-medium"
                  />
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
                  className="rounded-2xl px-4 py-3 text-xs font-bold"
                >
                  {error}
                </p>
              )}

              <button type="submit" disabled={busy} className="btn-primary h-13 w-full text-base">
                <span>{isRtl ? "إنشاء الحساب وطلب التفعيل" : "Sign Up & Request Activation"}</span>
                <ArrowRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </motion.form>
          )}
        </AnimatePresence>
      </motion.div>
    </main>
  );
}
