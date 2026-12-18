"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  CalendarClock,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Store,
  X,
} from "lucide-react";
import { springs } from "@/lib/motion";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { useAppState } from "@/lib/design-context";
import { IndustryEmblem } from "@/components/industry-icons";
import { WalaaMark } from "@/components/walaa-mark";
import { AdminPlans } from "@/components/admin-plans";
import type { AdminPlan, BusinessCategory, PaymentMethod } from "@/lib/types";

const DAY_MS = 86_400_000;

interface RosterItem {
  ownerId: string;
  businessId: string | null;
  ownerName: string;
  shopName: string;
  category: BusinessCategory;
  email: string;
  phoneWa: string;
  accessExpiresAt: string | null;
  createdAt: string;
  clientCount: number;
  planId?: string | null;
}

function getAccessState(expiresAt: string | null) {
  if (!expiresAt) return { status: "pending" as const, daysLeft: 0 };
  const diff = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS);
  if (diff <= 0) return { status: "expired" as const, daysLeft: 0 };
  if (diff <= 7) return { status: "expiring" as const, daysLeft: diff };
  return { status: "active" as const, daysLeft: diff };
}

function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "20");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export default function AdminControlRoomPage() {
  const reduced = useReducedMotion();
  const { locale, setLocale, isAdminUser, authReady, syncFromSupabase, signOutOwner } = useAppState();
  const isRtl = locale === "ar";

  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("instapay");
  const [payAmount, setPayAmount] = useState<string>("350");
  const [toast, setToast] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<{ ownerId: string; value: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [plans, setPlans] = useState<AdminPlan[]>([]);

  // Built-in Admin Login form (empty by default, never pre-fills admin email)
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPass, setAdminPass] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadRoster = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    setLoading(true);
    try {
      const { data, error } = await sb.rpc("admin_get_roster");
      if (!error && Array.isArray(data)) {
        setRoster(data as RosterItem[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && isAdminUser) {
      void loadRoster();
    } else if (authReady) {
      setLoading(false);
    }
  }, [authReady, isAdminUser, loadRoster]);

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null);
    const sb = getBrowserSupabase();
    if (!sb) return;
    setLoginBusy(true);
    try {
      const { error } = await sb.auth.signInWithPassword({
        email: adminEmail.trim(),
        password: adminPass,
      });
      if (error) {
        setLoginErr(isRtl ? "بيانات الدخول غير صحيحة" : "Invalid login credentials");
        return;
      }
      const { data: ws } = await sb.rpc("owner_get_workspace");
      const role = (ws?.profile as { role?: string } | undefined)?.role;
      if (role !== "admin") {
        await sb.auth.signOut();
        setAdminPass("");
        setLoginErr(isRtl ? "غير مصرح — هذه الصفحة خاصة بالإدارة فقط" : "Unauthorized — admin account only");
        return;
      }
      setAdminEmail("");
      setAdminPass("");
      await syncFromSupabase();
      await loadRoster();
    } finally {
      setLoginBusy(false);
    }
  };

  const handleGrant = async (ownerId: string, days: number) => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const { error } = await sb.rpc("admin_grant_access", {
      p_owner_id: ownerId,
      p_days: days,
      p_method: payMethod,
      p_amount: Number(payAmount) || 0,
      p_ref: "",
    });
    if (error) {
      showToast(error.message);
      return;
    }
    await loadRoster();
    showToast(isRtl ? `تم التفعيل لمدة +${days} يوم ✓` : `Granted +${days} days ✓`);
  };

  // Forgot password: owner asks on WhatsApp, admin sets a temporary one and sends it back
  const handleTempPassword = async (ownerId: string) => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    const value = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    setPwBusy(true);
    try {
      const { data, error } = await sb.rpc("admin_set_owner_password", {
        p_owner_id: ownerId,
        p_password: value,
      });
      const res = data as { ok?: boolean; code?: string } | null;
      if (error || !res?.ok) {
        showToast(error?.message || res?.code || (isRtl ? "لم يتم التغيير" : "Not changed"));
        return;
      }
      setTempPassword({ ownerId, value });
      showToast(isRtl ? "تم تعيين كلمة مرور مؤقتة ✓" : "Temporary password set ✓");
    } finally {
      setPwBusy(false);
    }
  };

  const handleSetPlan = async (ownerId: string, planId: string) => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const { data, error } = await sb.rpc("admin_set_owner_plan", { p_owner_id: ownerId, p_plan_id: planId });
    if (error || !data?.ok) {
      showToast(isRtl ? "ماتغيّرتش الباقة" : "Plan not changed");
      return;
    }
    setRoster((prev) => prev.map((r) => (r.ownerId === ownerId ? { ...r, planId } : r)));
    showToast(isRtl ? "اتغيّرت الباقة" : "Plan changed");
  };

  const handleRevoke = async (ownerId: string) => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const { error } = await sb.rpc("admin_revoke_access", { p_owner_id: ownerId });
    if (error) {
      showToast(error.message);
      return;
    }
    await loadRoster();
    showToast(isRtl ? "تم إيقاف الاشتراك" : "Access revoked");
  };

  const enriched = useMemo(
    () => roster.map((item) => ({ ...item, access: getAccessState(item.accessExpiresAt) })),
    [roster],
  );

  const vitals = useMemo(() => {
    let active = 0;
    let expiring = 0;
    let pending = 0;
    let expired = 0;
    let totalClients = 0;
    for (const r of enriched) {
      totalClients += r.clientCount;
      if (r.access.status === "active") active++;
      else if (r.access.status === "expiring") expiring++;
      else if (r.access.status === "pending") pending++;
      else expired++;
    }
    return { total: enriched.length, active: active + expiring, expiring, pending, expired, totalClients };
  }, [enriched]);

  const attentionList = useMemo(
    () =>
      enriched.filter(
        (r) => r.access.status === "pending" || r.access.status === "expiring" || r.access.status === "expired",
      ),
    [enriched],
  );

  const selectedEntry = selectedId ? enriched.find((r) => r.ownerId === selectedId) ?? null : null;

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#0A0C10] text-white/60">
        {isRtl ? "جاري التحميل..." : "Loading..."}
      </div>
    );
  }

  if (!isAdminUser) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#0A0C10] px-4 text-[#F2F4F7]">
        <form
          onSubmit={(e) => void handleAdminSignIn(e)}
          className="w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#12151C] p-7"
        >
          <div className="flex items-center gap-3">
            <WalaaMark variant="light" className="h-9 w-9" />
            <div>
              <h1 className="text-lg font-extrabold">{isRtl ? "ولاء · الإدارة" : "Walaa · Control Room"}</h1>
              <p className="text-xs text-white/50">{isRtl ? "دخول الأدمن فقط" : "Admin sign in"}</p>
            </div>
          </div>

          <div>
            <label htmlFor="admin-email" className="mb-1 block text-xs font-bold text-white/60">
              {isRtl ? "البريد الإلكتروني" : "Email"}
            </label>
            <input
              id="admin-email"
              type="email"
              dir="ltr"
              autoComplete="off"
              required
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="admin-pass" className="mb-1 block text-xs font-bold text-white/60">
              {isRtl ? "كلمة المرور" : "Password"}
            </label>
            <input
              id="admin-pass"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={adminPass}
              onChange={(e) => setAdminPass(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
            />
          </div>

          {loginErr && (
            <p className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300">{loginErr}</p>
          )}

          <button
            type="submit"
            disabled={loginBusy}
            className="h-11 w-full cursor-pointer rounded-full bg-[#CDE0FA] text-sm font-extrabold text-[#111318]"
          >
            {isRtl ? "دخول لوحة الإدارة" : "Sign in to Control Room"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#0A0C10] text-[#F2F4F7]">
      <header
        style={{ paddingTop: "calc(var(--safe-top) + 0.875rem)" }}
        className="sticky top-0 z-30 border-b border-white/10 bg-[#0A0C10]/95 px-4 pb-3.5 backdrop-blur-md sm:px-6"
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WalaaMark variant="light" className="h-8 w-8" />
            <div>
              <h1 className="text-base font-extrabold leading-tight">
                {isRtl ? "ولاء · لوحة التحكم الإدارية" : "Walaa · Control Room"}
              </h1>
              <p className="text-xs text-white/50">
                {isRtl ? "متصل مباشرة بـ Supabase" : "Live Supabase Control Room"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadRoster()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 text-xs font-bold text-white/80 hover:bg-white/10"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{isRtl ? "تحديث" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => setLocale(isRtl ? "en" : "ar")}
              className="h-9 cursor-pointer rounded-xl border border-white/12 bg-white/5 px-3 text-xs font-bold text-white/80 hover:bg-white/10"
            >
              {isRtl ? "EN" : "عربي"}
            </button>
            <button
              type="button"
              onClick={() => void signOutOwner()}
              aria-label="Sign out"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/5 text-white/70 hover:bg-white/10"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 pb-20 sm:px-6">
        {/* Vitals Strip */}
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-6">
          {[
            { n: vitals.total, label: isRtl ? "إجمالي المحلات" : "Businesses", accent: false },
            { n: vitals.active, label: isRtl ? "نشط" : "Active", accent: true },
            { n: vitals.pending, label: isRtl ? "بانتظار التفعيل" : "Pending", accent: false },
            { n: vitals.expiring, label: isRtl ? "ينتهي قريباً" : "Expiring ≤7d", accent: false },
            { n: vitals.expired, label: isRtl ? "منتهي" : "Expired", accent: false },
            { n: vitals.totalClients, label: isRtl ? "عملاء المنصة" : "Clients", accent: false },
          ].map((v) => (
            <div key={v.label} className="bg-[#12151C] p-4">
              <p className={`tnum text-2xl font-extrabold leading-none ${v.accent ? "text-[#7AB3FF]" : "text-white"}`}>
                {v.n}
              </p>
              <p className="mt-1.5 text-[11px] font-bold text-white/50">{v.label}</p>
            </div>
          ))}
        </div>

        {/* Needs Attention Queue */}
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#12151C]">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-base font-bold text-white">{isRtl ? "تحتاج متابعة فورية" : "Needs Attention"}</h2>
                <p className="text-xs text-white/50">
                  {isRtl ? "محلات جديدة تنتظر التفعيل أو اشتراكات قاربت على الانتهاء" : "Pending sign-ups & expiring shops"}
                </p>
              </div>
            </div>
            <span className="tnum rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold">{attentionList.length}</span>
          </div>

          {attentionList.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-white/45">
              {isRtl ? "كل المحلات مفعّلة ونشطة ✓" : "All businesses are active and up to date ✓"}
            </p>
          ) : (
            <div className="divide-y divide-white/8">
              {attentionList.map((entry) => (
                <div key={entry.ownerId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() => setSelectedId(entry.ownerId)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-start"
                  >
                    <span className={`h-9 w-1 shrink-0 rounded-full ${entry.access.status === "expiring" ? "bg-amber-400" : "bg-red-500"}`} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">{entry.shopName}</p>
                      <p className="truncate text-xs text-white/55">
                        {entry.access.status === "pending"
                          ? isRtl ? "لم يتم التفعيل بعد — ينتظر رسالة الواتساب" : "Pending WhatsApp activation"
                          : entry.access.status === "expired"
                            ? isRtl ? "الاشتراك منتهي" : "Expired"
                            : isRtl ? `ينتهي خلال ${entry.access.daysLeft} أيام` : `Expires in ${entry.access.daysLeft}d`}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    {entry.phoneWa && (
                      <a
                        href={waLink(entry.phoneWa, isRtl ? `أهلاً ${entry.ownerName}، بخصوص تفعيل "${entry.shopName}" على ولاء...` : `Hi ${entry.ownerName}, regarding "${entry.shopName}" on Walaa...`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/15"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleGrant(entry.ownerId, 30)}
                      className="h-8 cursor-pointer rounded-lg bg-[#CDE0FA]/15 px-3 text-xs font-bold text-[#7AB3FF] hover:bg-[#CDE0FA]/25"
                    >
                      {isRtl ? "+ شهر" : "+30d"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {isAdminUser && <AdminPlans isRtl={isRtl} onChanged={setPlans} onToast={showToast} />}

        {/* All Registered Businesses */}
        <section className="space-y-3">
          <h2 className="text-xs font-bold tracking-wider text-white/45 uppercase">
            {isRtl ? "كل المحلات المسجلة" : "All Registered Businesses"}
          </h2>

          {enriched.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#12151C] p-10 text-center text-sm text-white/50">
              {isRtl
                ? "لا توجد محلات مسجلة بعد — عندما يسجل أي صاحب محل من /login سيظهر هنا فوراً"
                : "No businesses signed up yet — any shop signing up at /login appears here immediately"}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {enriched.map((entry) => {
                const pillStyle =
                  entry.access.status === "pending"
                    ? "bg-red-900/80 text-red-100 border-red-500/50"
                    : entry.access.status === "expired"
                      ? "bg-red-500/15 text-red-300 border-red-500/30"
                      : entry.access.status === "expiring"
                        ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                        : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
                const pillText =
                  entry.access.status === "pending"
                    ? isRtl ? "بانتظار التفعيل" : "PENDING"
                    : entry.access.status === "expired"
                      ? isRtl ? "منتهي" : "EXPIRED"
                      : isRtl ? `نشط · ${entry.access.daysLeft} يوم` : `ACTIVE · ${entry.access.daysLeft}d`;

                return (
                  <button
                    key={entry.ownerId}
                    type="button"
                    onClick={() => setSelectedId(entry.ownerId)}
                    className="flex cursor-pointer flex-col justify-between rounded-2xl border border-white/10 bg-[#12151C] p-4 text-start transition-colors hover:border-white/25 hover:bg-[#161A23]"
                  >
                    <div className="flex w-full items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-[#CDE0FA]">
                          {entry.category ? <IndustryEmblem category={entry.category} className="h-5 w-5" /> : <Store className="h-5 w-5" />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-base font-bold text-white">{entry.shopName}</p>
                          <p dir="ltr" className="bidi-ltr truncate text-xs text-white/50">{entry.email}</p>
                        </div>
                      </div>
                      <span className={`tnum shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${pillStyle}`}>
                        {pillText}
                      </span>
                    </div>
                    <div className="mt-4 flex w-full items-center justify-between text-xs text-white/55">
                      <span>{entry.ownerName} · {entry.phoneWa || "—"}</span>
                      <span className="tnum font-bold text-white/80">
                        {entry.clientCount} {isRtl ? "عميل" : "clients"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Slide-Over Subscription Grant Sheet */}
      <AnimatePresence>
        {selectedEntry && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedId(null)}
            style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
              transition={springs.snappy}
              className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/12 bg-[#141821] p-6 text-white shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold">{selectedEntry.shopName}</h2>
                  <p dir="ltr" className="bidi-ltr mt-0.5 text-xs text-white/55">
                    {selectedEntry.email} · {selectedEntry.phoneWa}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/8 text-white/70"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 flex items-center justify-between rounded-2xl border border-white/10 bg-black/30 p-4 text-sm">
                <span className="flex items-center gap-2 text-white/60">
                  <CalendarClock className="h-4 w-4 text-[#7AB3FF]" />
                  <span>{isRtl ? "صلاحية الاشتراك حتى" : "Access expires"}</span>
                </span>
                <span dir="ltr" className="bidi-ltr tnum font-bold text-white">
                  {selectedEntry.accessExpiresAt
                    ? new Date(selectedEntry.accessExpiresAt).toISOString().slice(0, 10)
                    : isRtl ? "غير مفعّل" : "Not granted"}
                </span>
              </div>

              {plans.length > 0 && (
                <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 p-4 text-sm">
                  <span className="text-white/60">{isRtl ? "الباقة" : "Plan"}</span>
                  <select
                    value={selectedEntry.planId ?? ""}
                    data-testid="owner-plan"
                    onChange={(e) => void handleSetPlan(selectedEntry.ownerId, e.target.value)}
                    className="h-10 rounded-xl border border-white/12 bg-black/40 px-3 text-sm font-bold text-white"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {isRtl ? p.nameAr || p.name : p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-5">
                <p className="mb-2.5 text-xs font-bold text-white/55">
                  {isRtl ? "تفعيل أو تمديد الاشتراك بضغطة واحدة" : "Grant or extend access (1 tap)"}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { days: 30, ar: "+ شهر (30 يوم)", en: "+1 Month" },
                    { days: 60, ar: "+ شهرين (60 يوم)", en: "+2 Months" },
                    { days: 90, ar: "+ ٣ شهور (90 يوم)", en: "+3 Months" },
                    { days: 180, ar: "+ ٦ شهور (180 يوم)", en: "+6 Months" },
                    { days: 365, ar: "+ سنة (365 يوم)", en: "+1 Year" },
                  ].map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => void handleGrant(selectedEntry.ownerId, opt.days)}
                      className="h-11 cursor-pointer rounded-xl border border-[#7AB3FF]/30 bg-[#7AB3FF]/12 px-2 text-xs font-bold text-[#CDE0FA] hover:bg-[#7AB3FF]/25"
                    >
                      {isRtl ? opt.ar : opt.en}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void handleRevoke(selectedEntry.ownerId)}
                    className="h-11 cursor-pointer rounded-xl border border-red-500/30 bg-red-500/12 px-2 text-xs font-bold text-red-300 hover:bg-red-500/25"
                  >
                    {isRtl ? "إيقاف التفعيل" : "Revoke"}
                  </button>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/10 pt-5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/50">
                    {isRtl ? "طريقة الدفع" : "Payment method"}
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="h-11 w-full rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
                  >
                    <option value="instapay">InstaPay</option>
                    <option value="vodafone_cash">Vodafone Cash</option>
                    <option value="cash">{isRtl ? "كاش" : "Cash"}</option>
                    <option value="free">{isRtl ? "مجاني" : "Free"}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/50">
                    {isRtl ? "المبلغ (جنيه)" : "Amount (EGP)"}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="tnum h-11 w-full rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
                  />
                </div>
              </div>

              <div className="mt-5 border-t border-white/10 pt-5">
                <p className="mb-2.5 text-xs font-bold text-white/55">
                  {isRtl ? "نسي كلمة المرور؟" : "Forgot password?"}
                </p>
                {tempPassword?.ownerId === selectedEntry.ownerId ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
                      <span className="text-xs text-white/55">{isRtl ? "كلمة المرور المؤقتة" : "Temporary password"}</span>
                      <span dir="ltr" data-testid="temp-password" className="bidi-ltr font-mono text-base font-bold tracking-wider text-white">
                        {tempPassword.value}
                      </span>
                    </div>
                    {selectedEntry.phoneWa && (
                      <a
                        href={waLink(
                          selectedEntry.phoneWa,
                          isRtl
                            ? `أهلاً ${selectedEntry.ownerName}، دي كلمة مرور مؤقتة لحسابك في ولاء:\n${tempPassword.value}\nادخل بيها وغيّرها من صفحة "البرنامج" ← "تغيير كلمة المرور".`
                            : `Hi ${selectedEntry.ownerName}, here is a temporary password for your Walaa account:\n${tempPassword.value}\nSign in with it, then change it under "Card" → "Change password".`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#25D366]/40 bg-[#25D366]/15 text-sm font-bold text-[#9BF0BC]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>{isRtl ? "إرسالها على واتساب" : "Send it on WhatsApp"}</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={pwBusy}
                    data-testid="make-temp-password"
                    onClick={() => void handleTempPassword(selectedEntry.ownerId)}
                    className="h-11 w-full cursor-pointer rounded-xl border border-white/15 bg-white/6 px-3 text-sm font-bold text-white/85 hover:bg-white/12 disabled:opacity-50"
                  >
                    {isRtl ? "عمل كلمة مرور مؤقتة" : "Make a temporary password"}
                  </button>
                )}
              </div>

              {selectedEntry.phoneWa && (
                <a
                  href={waLink(
                    selectedEntry.phoneWa,
                    isRtl
                      ? `أهلاً ${selectedEntry.ownerName}، تم تفعيل اشتراك "${selectedEntry.shopName}" على ولاء بنجاح! تقدر تدخل دلوقتي.`
                      : `Hi ${selectedEntry.ownerName}, your Walaa subscription for "${selectedEntry.shopName}" is now active!`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] text-sm font-extrabold text-[#0B2214]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{isRtl ? "إرسال تأكيد التفعيل على واتساب" : "Send activation on WhatsApp"}</span>
                </a>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#1B2130] px-5 py-2.5 text-sm font-bold text-white shadow-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
