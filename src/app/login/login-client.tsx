"use client";

import React, { useEffect, useRef, useState } from "react";
import { isRunningStandalone } from "@/lib/use-install";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AuthError } from "@supabase/supabase-js";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  MessageCircle,
  QrCode,
  RefreshCw,
  Store,
} from "lucide-react";
import { callRpc } from "@/lib/api/client";
import { cardPath, getLastCard } from "@/lib/card-storage";
import { endDateLabel } from "@/lib/subscription";
import { CATEGORY_PRESETS } from "@/lib/domain";
import { lastVisitId } from "@/lib/landing-visit";
import { passwordProblem, passwordProblemText } from "@/lib/password";
import { springs } from "@/lib/motion";
import { flushPushQueue } from "@/lib/push-client";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { useAppState } from "@/lib/design-context";
import { startRobotCheck } from "@/lib/robot-check";
import { ConfirmEmailNote } from "@/components/confirm-email-note";
import { IndustryEmblem } from "@/components/industry-icons";
import type { BusinessCategory } from "@/lib/types";
import { isValidEmail, isValidStaffUsername, normalizeStaffUsername, staffEmail } from "@/lib/staff";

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
  expiresAt?: string | null;
  /** We sent a message to their email and they haven't opened its link */
  emailWaiting: boolean;
}

type Screen = "signin" | "customer" | "signup-shop" | "signup-account";

const SCREEN_PATHS: Record<Screen, string> = {
  signin: "/login",
  customer: "/login?view=customer",
  "signup-shop": "/login?view=signup",
  "signup-account": "/login?view=signup&step=2",
};

/** Sign-in problems that aren't a wrong password; null when it's just wrong details. */
function authProblem(err: AuthError, isRtl: boolean): string | null {
  if (err.name === "AuthRetryableFetchError") {
    return isRtl ? "مفيش اتصال. اتأكد من النت وجرّب تاني." : "Can't connect. Check your internet and try again.";
  }
  if (err.code === "email_not_confirmed") {
    return isRtl
      ? "لسه ماأكدتش الإيميل. افتح الرسالة اللي وصلتلك ودوس على الرابط."
      : "Your email isn't confirmed yet. Open the message we sent you and tap the link.";
  }
  if (err.status === 429) {
    return isRtl ? "محاولات كتير. استنى شوية وجرّب تاني." : "Too many tries. Wait a little and try again.";
  }
  return null;
}

function signUpProblem(code: string, isRtl: boolean): string {
  switch (code) {
    case "EMAIL_TAKEN":
      return isRtl ? "الإيميل ده متسجل قبل كده. ارجع لصفحة الدخول وادخل بيه." : "This email already has an account. Go back to sign in and use it there.";
    case "INVALID_EMAIL":
      return isRtl ? "اكتب إيميل صحيح" : "Enter a valid email";
    case "WEAK_PASSWORD":
      return passwordProblemText("COMMON", isRtl);
    case "TOO_MANY":
      return isRtl ? "محاولات كتير. استنى شوية وجرّب تاني." : "Too many tries. Wait a little and try again.";
    case "ROBOT":
      return isRtl ? "ماقدرناش نكمّل التسجيل من هنا. كلّمنا على واتساب ونسجّلك." : "We couldn't register you from here. Message us on WhatsApp and we'll do it.";
    case "NETWORK":
      return isRtl ? "مفيش اتصال. اتأكد من النت وجرّب تاني." : "Can't connect. Check your internet and try again.";
    default:
      return isRtl ? "التسجيل ماكملش. راجع البيانات وجرّب تاني." : "That didn't work. Check your details and try again.";
  }
}

/**
 * The shop's front door. Owners and staff share one form; registering a shop and
 * finding a customer card are separate screens with their own address, so the
 * phone's back button works.
 */
export function LoginClient() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const { locale, isLiveSupabase, syncFromSupabase, signOutOwner } = useAppState();
  const isRtl = locale === "ar";

  const params = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [showForgot, setShowForgot] = useState(false);
  const [lastCard, setLastCard] = useState<{ slug: string; token: string } | null>(null);
  useEffect(() => setLastCard(getLastCard()), []);
  const [staffBlocked, setStaffBlocked] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [website, setWebsite] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [shopName, setShopName] = useState("");
  const [phoneWa, setPhoneWa] = useState("");
  const [category, setCategory] = useState<BusinessCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inInstalledApp, setInInstalledApp] = useState(false);
  useEffect(() => setInInstalledApp(isRunningStandalone()), []);
  const [gated, setGated] = useState<GatedState | null>(null);
  const [codeStatus, setCodeStatus] = useState<string | null>(null);

  const [shopStepDone, setShopStepDone] = useState(false);

  const view = params.get("view");
  const screen: Screen =
    view === "customer"
      ? "customer"
      : view === "signup"
        ? // Step 2 needs the shop details; a refresh there starts over at step 1
          params.get("step") === "2" && shopStepDone
          ? "signup-account"
          : "signup-shop"
        : "signin";

  const go = (next: Screen) => router.push(SCREEN_PATHS[next]);

  // Errors and typed passwords belong to their own screen, including after the back button
  useEffect(() => {
    setPassword("");
    setError(null);
    setStaffBlocked(false);
  }, [screen]);

  // The hidden robot check, only where a shop is registered. It must be there before the form is sent.
  const signingUp = screen === "signup-shop" || screen === "signup-account";
  useEffect(() => {
    if (signingUp) startRobotCheck();
  }, [signingUp]);

  const isGated = gated !== null;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen, isGated]);

  const checkLiveAccessAndRoute = async (): Promise<boolean> => {
    const sb = getBrowserSupabase();
    if (!sb) return false;
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (!session?.user) return false;

    const data = await syncFromSupabase();
    const profile = data?.profile;
    if (!profile) return false;
    if (profile.kind === "staff") {
      const ok = profile.access_expires_at !== null && new Date(profile.access_expires_at).getTime() > Date.now();
      setPassword("");
      if (ok) {
        setIdentifier("");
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
      setIdentifier("");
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
      expiresAt: profile.access_expires_at,
      emailWaiting: data?.emailWaiting === true,
    });
    return false;
  };

  useEffect(() => {
    if (isLiveSupabase) {
      void checkLiveAccessAndRoute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLiveSupabase]);

  /** Everyone signs in with an email. Staff made before that may still type their old username. */
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStaffBlocked(false);
    const id = identifier.trim();
    if (!id || !password) {
      setError(
        isRtl ? "اكتب الإيميل وكلمة المرور" : "Enter your email and password",
      );
      return;
    }
    const isEmail = id.includes("@");
    const wrongDetails = isEmail
      ? isRtl
        ? "الإيميل أو كلمة المرور غلط"
        : "Wrong email or password"
      : isRtl
        ? "البيانات غلط. اكتب الإيميل كامل وكلمة المرور."
        : "Wrong details. Type your full email and your password.";
    if (!isEmail && !isValidStaffUsername(normalizeStaffUsername(id))) {
      setError(wrongDetails);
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
        email: isEmail ? id : staffEmail(id),
        password,
      });
      if (authErr) {
        setError(authProblem(authErr, isRtl) ?? wrongDetails);
        return;
      }
      await checkLiveAccessAndRoute();
    } finally {
      setBusy(false);
    }
  };

  const handleShopStep = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!shopName.trim()) {
      setError(isRtl ? "اكتب اسم المحل" : "Enter your shop's name");
      return;
    }
    if (!category) {
      setError(isRtl ? "اختار نوع النشاط" : "Choose your business type");
      return;
    }
    if ((phoneWa.match(/\p{Nd}/gu) ?? []).length < 10) {
      setError(isRtl ? "اكتب رقم الواتساب كامل" : "Enter your full WhatsApp number");
      return;
    }
    setShopStepDone(true);
    go("signup-account");
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValidEmail(email.trim())) {
      setError(isRtl ? "اكتب إيميل صحيح" : "Enter a valid email");
      return;
    }
    const weak = passwordProblem(password, { email, phone: phoneWa, shopName });
    if (weak) {
      setError(passwordProblemText(weak, isRtl));
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) {
      router.push("/dashboard");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ shopName, category, phone: phoneWa, ownerName, email, password, website }),
      })
        .then((r) => r.json() as Promise<{ ok: boolean; code?: string }>)
        .catch(() => ({ ok: false, code: "NETWORK" }));
      if (!res.ok) {
        setError(signUpProblem(res.code ?? "", isRtl));
        return;
      }
      // The admin hears about the new shop now, not at the next round
      flushPushQueue();
      const { error: signInErr } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (signInErr) {
        // The shop is registered; only this sign-in failed
        setIdentifier(email.trim());
        go("signin");
        return;
      }
      const visit = lastVisitId();
      if (visit) void callRpc("owner_came_from", { p_visit: visit });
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
            ? "لسه ما اتفعّلش. كلّمنا على واتساب."
            : "Not activated yet. Message us on WhatsApp.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  // Renewed or activated while the phone was on WhatsApp: coming back opens the dashboard
  const checkRef = useRef(checkLiveAccessAndRoute);
  checkRef.current = checkLiveAccessAndRoute;
  useEffect(() => {
    if (!isGated) return;
    const back = () => {
      if (document.visibilityState === "visible") void checkRef.current();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [isGated]);

  if (gated) {
    const waText = encodeURIComponent(
      gated.expired
        ? isRtl
          ? `عايز أجدد اشتراك محلي "${gated.shopName}" في تاني.\nالإيميل: ${gated.email}`
          : `I'd like to renew Tany for my shop "${gated.shopName}".\nEmail: ${gated.email}`
        : isRtl
          ? `أهلاً، سجلت محلي "${gated.shopName}" في تاني وأريد تفعيل الاشتراك.\nالبريد: ${gated.email}\nالواتساب: ${gated.phoneWa}`
          : `Hi, I signed up my shop "${gated.shopName}" on Tany and would like to activate access.\nEmail: ${gated.email}\nWhatsApp: ${gated.phoneWa}`,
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

          <h1 className="mt-4 text-2xl font-bold leading-snug text-[var(--ink)]">
            {gated.expired
              ? isRtl
                ? `اشتراكك خلص${gated.expiresAt ? ` يوم ${endDateLabel(gated.expiresAt, "ar")}` : ""}`
                : `Your subscription ended${gated.expiresAt ? ` on ${endDateLabel(gated.expiresAt, "en")}` : ""}`
              : isRtl
                ? "حسابك مستني التفعيل"
                : "Waiting for activation"}
          </h1>

          <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-base font-medium leading-relaxed">
            {gated.expired
              ? isRtl
                ? "وزباينك وأختامهم محفوظين."
                : "Your customers and their stamps are safe."
              : isRtl
                ? `سجلنا "${gated.shopName}". كلّمنا على واتساب ونفعّله.`
                : `"${gated.shopName}" is registered. Message us on WhatsApp to activate it.`}
          </p>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 flex h-13 w-full items-center justify-center gap-2.5 rounded-full bg-[#25D366] text-base font-bold text-[#0B2214] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            <MessageCircle className="h-5 w-5" />
            <span>{gated.expired ? (isRtl ? "جدّد على واتساب" : "Renew on WhatsApp") : isRtl ? "فعّل على واتساب" : "Activate on WhatsApp"}</span>
          </a>

          {gated.emailWaiting && !gated.expired && <ConfirmEmailNote email={gated.email} ar={isRtl} />}

          {!gated.expired && (
            <button type="button" disabled={busy} onClick={() => void handleRefreshAccess()} className="btn-secondary mt-3 h-11 w-full text-sm">
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              <span>{isRtl ? "اتفعّل؟ ادخل" : "Activated? Come in"}</span>
            </button>
          )}
          {codeStatus && !gated.expired && (
            <p role="status" style={{ color: "var(--danger)" }} className="mt-2 text-xs font-semibold">
              {codeStatus}
            </p>
          )}

          <div className="mt-5 flex items-center justify-center text-xs font-semibold text-[var(--ink-muted)]">
            <button
              type="button"
              onClick={() => {
                void signOutOwner();
                setGated(null);
                router.replace("/login");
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

  const errorBox = error && (
    <p
      role="alert"
      style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
      className="rounded-2xl px-4 py-3 text-sm font-bold leading-relaxed"
    >
      {error}
    </p>
  );

  const backButton = (label: string, onClick: () => void) => (
    <button
      type="button"
      data-testid="login-back"
      onClick={onClick}
      style={{ color: "var(--ink-secondary)" }}
      className="-ms-2 mb-3 inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full px-2 text-sm font-bold hover:text-[var(--ink)]"
    >
      <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
      <span>{label}</span>
    </button>
  );

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-88px)] max-w-[480px] flex-col justify-center px-4 pb-4 pt-3">
      <motion.div
        key={screen}
        data-testid={`login-screen-${screen}`}
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.gentle}
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "var(--radius-sheet)",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="p-5 sm:p-8"
      >
        {screen === "signin" && (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-bold text-[var(--ink)]">
                {isRtl ? "ادخل على محلك" : "Sign in to your shop"}
              </h1>
              <p style={{ color: "var(--ink-secondary)" }} className="mt-1 text-sm font-semibold">
                {isRtl ? "لصاحب المحل والموظفين" : "For shop owners and staff"}
              </p>
            </div>

            <form onSubmit={(e) => void handleSignIn(e)} noValidate className="mt-5 space-y-3.5">
              {inInstalledApp && (
                <p
                  data-testid="installed-app-note"
                  style={{ backgroundColor: "var(--tile-sky)", color: "var(--ink)" }}
                  className="rounded-2xl px-4 py-3 text-sm font-semibold leading-relaxed"
                >
                  {isRtl
                    ? "سجّل دخول مرة واحدة هنا وهتفضل مسجّل على طول."
                    : "Sign in once here and you'll stay signed in."}
                </p>
              )}
              {staffBlocked && (
                <p
                  role="alert"
                  data-testid="staff-blocked"
                  style={{ backgroundColor: "var(--warning-soft)", color: "var(--warning)" }}
                  className="rounded-2xl px-4 py-3 text-sm font-bold leading-relaxed"
                >
                  {isRtl
                    ? "حسابك متوقف دلوقتي، أو اشتراك المحل خلص. كلّم صاحب المحل."
                    : "Your account is switched off, or the shop's subscription ended. Talk to the shop owner."}
                </p>
              )}
              <div>
                <label htmlFor="li-id" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "الإيميل" : "Email"}
                </label>
                <input
                  id="li-id"
                  name="username"
                  type="text"
                  inputMode="email"
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>

              <PasswordField
                id="li-pass"
                autoComplete="current-password"
                value={password}
                onChange={setPassword}
                isRtl={isRtl}
              />

              {errorBox}

              <button type="submit" disabled={busy} className="btn-primary h-13 w-full text-base">
                <span>{busy ? (isRtl ? "ثانية واحدة…" : "One moment…") : isRtl ? "دخول" : "Sign in"}</span>
              </button>
            </form>

            <div className="-mb-3 mt-1 text-center">
              <button
                type="button"
                data-testid="forgot-password"
                aria-expanded={showForgot}
                aria-controls="forgot-help"
                onClick={() => setShowForgot((v) => !v)}
                style={{ color: "var(--ink-secondary)" }}
                className="h-11 cursor-pointer px-3 text-sm font-bold underline-offset-4 hover:underline"
              >
                {isRtl ? "نسيت كلمة المرور؟" : "Forgot your password?"}
              </button>
              {showForgot && (
                <div
                  id="forgot-help"
                  style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink)" }}
                  className="mb-3 mt-1 space-y-3 rounded-2xl p-4 text-start text-sm font-semibold leading-relaxed"
                >
                  <p>
                    {isRtl
                      ? "لو انت موظف: صاحب المحل يقدر يغيّرهالك."
                      : "Staff: the shop owner can set a new one for you."}
                  </p>
                  <p>
                    {isRtl
                      ? "لو انت صاحب المحل: ابعتلنا وهنديك كلمة مرور جديدة."
                      : "Owners: message us and we'll give you a new one."}
                  </p>
                  <a
                    href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
                      isRtl
                        ? `أهلاً، نسيت كلمة المرور بتاعة حسابي في تاني.\nالبريد: ${identifier.trim() || "—"}`
                        : `Hi, I forgot my Tany password.\nEmail: ${identifier.trim() || "—"}`,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] text-sm font-bold text-[#0B2214]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>{isRtl ? "كلمنا على واتساب" : "Message us on WhatsApp"}</span>
                  </a>
                </div>
              )}
            </div>
          </>
        )}

        {screen === "customer" && (
          <>
            {backButton(isRtl ? "رجوع" : "Back", () => go("signin"))}
            <h1 className="text-2xl font-bold text-[var(--ink)]">
              {isRtl ? "افتح كارتك" : "Open your card"}
            </h1>
            {lastCard ? (
              <>
                <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-base font-medium leading-relaxed">
                  {isRtl ? "لقينا كارتك محفوظ على الموبايل ده." : "Your card is saved on this phone."}
                </p>
                <Link
                  href={cardPath(lastCard.slug, lastCard.token)}
                  data-testid="open-saved-card"
                  className="btn-primary mt-5 h-13 w-full text-base"
                >
                  {isRtl ? "افتح كارتي" : "Open my card"}
                </Link>
              </>
            ) : (
              <>
                <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-base font-medium leading-relaxed">
                  {isRtl
                    ? "الكارت بيتفتح من عند المحل نفسه، من غير إيميل ولا كلمة مرور."
                    : "Your card opens from the shop itself, with no email or password."}
                </p>
                <ul className="mt-5 space-y-3">
                  {[
                    {
                      icon: QrCode,
                      title: isRtl ? "أول مرة؟" : "First time?",
                      text: isRtl
                        ? "افتح كاميرا الموبايل ووجّهها على كود المحل."
                        : "Point your phone's camera at the shop's code.",
                    },
                    {
                      icon: MessageCircle,
                      title: isRtl ? "عندك كارت قبل كده؟" : "Already have a card?",
                      text: isRtl
                        ? "افتح الرابط اللي المحل بعتهولك، أو اطلبه منهم على واتساب."
                        : "Open the link the shop sent you, or ask them for it on WhatsApp.",
                    },
                  ].map(({ icon: Icon, title, text }) => (
                    <li
                      key={title}
                      style={{ backgroundColor: "var(--bg-subtle)" }}
                      className="flex items-start gap-3 rounded-2xl p-4"
                    >
                      <Icon className="mt-0.5 h-6 w-6 shrink-0 text-[var(--ink)]" />
                      <div>
                        <p className="text-base font-bold text-[var(--ink)]">{title}</p>
                        <p style={{ color: "var(--ink-secondary)" }} className="text-sm font-medium leading-relaxed">
                          {text}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}

        {screen === "signup-shop" && (
          <>
            {backButton(isRtl ? "رجوع لتسجيل الدخول" : "Back to sign in", () => go("signin"))}
            <p style={{ color: "var(--ink-muted)" }} className="text-sm font-bold">
              {isRtl ? "خطوة ١ من ٢" : "Step 1 of 2"}
            </p>
            <h1 className="mt-0.5 text-2xl font-bold text-[var(--ink)]">
              {isRtl ? "عرّفنا على محلك" : "Tell us about your shop"}
            </h1>
            <form onSubmit={handleShopStep} noValidate className="mt-5 space-y-4">
              <div>
                <label htmlFor="su-shop" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "اسم المحل" : "Shop name"}
                </label>
                <input
                  id="su-shop"
                  type="text"
                  autoComplete="organization"
                  maxLength={50}
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>
              <fieldset>
                <legend className="mb-1.5 text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "نوع النشاط" : "Business type"}
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {CATEGORIES.map((cat) => {
                    const p = CATEGORY_PRESETS[cat];
                    const active = cat === category;
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setCategory(cat)}
                        style={{
                          backgroundColor: active ? "var(--accent)" : "var(--bg-subtle)",
                          color: active ? "var(--accent-fg)" : "var(--ink)",
                        }}
                        className="flex min-h-12 cursor-pointer items-center gap-2 rounded-2xl px-3 py-1.5 text-start text-sm font-bold transition-colors"
                      >
                        <IndustryEmblem category={cat} className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 leading-tight">{isRtl ? p.labelAr : p.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <div>
                <label htmlFor="su-wa" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "رقم الواتساب" : "WhatsApp number"}
                </label>
                <input
                  id="su-wa"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  dir="ltr"
                  aria-describedby="su-wa-hint"
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="field-input tnum h-13 w-full px-4 text-base font-medium"
                />
                <p id="su-wa-hint" style={{ color: "var(--ink-muted)" }} className="mt-1.5 text-xs font-semibold">
                  {isRtl ? "هنكلمك عليه عشان نفعّل المحل." : "We'll use it to activate your shop."}
                </p>
              </div>
              {errorBox}
              <button type="submit" className="btn-primary h-13 w-full text-base">
                <span>{isRtl ? "التالي" : "Next"}</span>
                <ArrowRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </form>
          </>
        )}

        {screen === "signup-account" && (
          <>
            {backButton(isRtl ? "رجوع لبيانات المحل" : "Back to shop details", () => go("signup-shop"))}
            <p style={{ color: "var(--ink-muted)" }} className="text-sm font-bold">
              {isRtl ? "خطوة ٢ من ٢" : "Step 2 of 2"}
            </p>
            <h1 className="mt-0.5 text-2xl font-bold text-[var(--ink)]">
              {isRtl ? "اعمل حساب الدخول" : "Create your sign-in"}
            </h1>
            <p style={{ color: "var(--ink-secondary)" }} className="mt-1 text-sm font-semibold">
              {isRtl ? `هتدخل بيهم على لوحة «${shopName.trim()}».` : `You'll use these to open “${shopName.trim()}”.`}
            </p>
            <form onSubmit={(e) => void handleSignUp(e)} noValidate className="mt-5 space-y-4">
              <div>
                <label htmlFor="su-owner" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "اسمك (اختياري)" : "Your name (optional)"}
                </label>
                <input
                  id="su-owner"
                  type="text"
                  autoComplete="name"
                  maxLength={50}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>
              <div>
                <label htmlFor="su-email" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                  {isRtl ? "الإيميل" : "Email"}
                </label>
                <input
                  id="su-email"
                  type="email"
                  autoComplete="username"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
              </div>
              <PasswordField
                id="su-pass"
                autoComplete="new-password"
                hint={isRtl ? "8 حروف أو أرقام على الأقل." : "At least 8 characters."}
                value={password}
                onChange={setPassword}
                isRtl={isRtl}
              />
              {/* Nobody sees this box, so only a program fills it */}
              <div aria-hidden className="absolute h-px w-px overflow-hidden opacity-0" style={{ insetInlineStart: 0 }}>
                <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>
              {errorBox}
              <button type="submit" disabled={busy} className="btn-primary h-13 w-full text-base">
                <span>
                  {busy ? (isRtl ? "ثانية واحدة…" : "One moment…") : isRtl ? "سجّل المحل" : "Register my shop"}
                </span>
              </button>
              <p style={{ color: "var(--ink-muted)" }} className="text-center text-xs font-semibold">
                {isRtl ? "بعدها هتكلمنا على واتساب ونفعّلهولك." : "Next, message us on WhatsApp and we'll activate it."}
              </p>
            </form>
          </>
        )}
      </motion.div>

      {screen === "signin" && (
        <nav aria-label={isRtl ? "اختيارات تانية" : "Other options"} className="mt-3 space-y-2">
          {[
            {
              view: "signup-shop" as const,
              icon: Store,
              title: isRtl ? "محل جديد؟" : "New shop?",
              text: isRtl ? "سجّل محلك" : "Register your shop",
            },
            {
              view: "customer" as const,
              icon: CreditCard,
              title: isRtl ? "انت زبون؟" : "Are you a customer?",
              text: isRtl ? "افتح كارتك" : "Open your card",
            },
          ].map(({ view, icon: Icon, title, text }) => (
            <button
              key={view}
              type="button"
              data-testid={`go-${view}`}
              onClick={() => go(view)}
              style={{ backgroundColor: "var(--bg-sheet)" }}
              className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-2xl px-4 py-2 text-start transition-transform active:scale-[0.98]"
            >
              <Icon className="h-5 w-5 shrink-0 text-[var(--ink)]" />
              <span className="flex-1 text-sm">
                <span style={{ color: "var(--ink-secondary)" }} className="font-medium">
                  {title}
                </span>{" "}
                <span className="font-bold text-[var(--ink)]">{text}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-[var(--ink-muted)] rtl:rotate-180" />
            </button>
          ))}
        </nav>
      )}
    </main>
  );
}

function PasswordField({
  id,
  value,
  onChange,
  autoComplete,
  hint,
  isRtl,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  hint?: string;
  isRtl: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? (isRtl ? "اخفي كلمة المرور" : "Hide password") : isRtl ? "اظهر كلمة المرور" : "Show password";
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
        {isRtl ? "كلمة المرور" : "Password"}
      </label>
      {/* Typed text runs left to right, so the eye always sits on the right */}
      <div dir="ltr" className="relative">
        <input
          id={id}
          name="password"
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete={autoComplete}
          aria-describedby={hint ? `${id}-hint` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="field-input h-13 w-full ps-4 pe-13 text-base font-medium"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={toggleLabel}
          title={toggleLabel}
          className="absolute inset-y-0 end-0 flex w-13 cursor-pointer items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
      {hint && (
        <p id={`${id}-hint`} style={{ color: "var(--ink-muted)" }} className="mt-1.5 text-xs font-semibold">
          {hint}
        </p>
      )}
    </div>
  );
}
