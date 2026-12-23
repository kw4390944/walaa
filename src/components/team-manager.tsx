"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Copy, KeyRound, Loader2, MessageCircle, Plus, Power, RefreshCw, ShieldCheck, UserRound, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { moveStaff } from "@/lib/api/branches";
import { useAppState } from "@/lib/design-context";
import { passwordProblem, passwordProblemText } from "@/lib/password";
import { PERMISSION_LABELS, STAFF_PERMISSIONS, isValidEmail, normalizeEmail } from "@/lib/staff";
import { formatDayTime } from "@/lib/time-format";
import { useBranches } from "@/lib/use-branches";
import type { Branch, Locale, StaffPermission, StaffRole, TeamList, TeamMember } from "@/lib/types";

const ROLE_LABEL: Record<StaffRole, { ar: string; en: string; hintAr: string; hintEn: string }> = {
  cashier: { ar: "كاشير", en: "Cashier", hintAr: "يختم ويسلّم الهدايا ويسجّل زباين", hintEn: "Stamps, gifts and new customers" },
  manager: { ar: "مدير", en: "Manager", hintAr: "كل حاجة ما عدا إدارة الفريق", hintEn: "Everything except managing the team" },
};

const ERRORS: Record<string, { ar: string; en: string }> = {
  EMAIL_TAKEN: { ar: "الإيميل ده عليه حساب في تاني قبل كده. استخدم إيميل غيره.", en: "This email already has a Tany account. Use a different one." },
  INVALID_EMAIL: { ar: "اكتب إيميل صحيح للموظف.", en: "Enter a valid email for the staff member." },
  WEAK_PASSWORD: { ar: "كلمة المرور سهلة أو قصيرة، اختار واحدة تانية.", en: "That password is too easy or short. Choose another." },
  INVALID_NAME: { ar: "اكتب اسم الموظف.", en: "Enter the staff member's name." },
  TOO_MANY_STAFF: { ar: "وصلت للحد الأقصى (٣٠ موظف).", en: "You reached the limit (30 staff)." },
  ACCESS_REQUIRED: { ar: "اشتراك المحل مش مفعّل.", en: "The shop's subscription isn't active." },
  NOT_CONFIGURED: { ar: "إضافة الموظفين مش متفعّلة على السيرفر لسه.", en: "Staff accounts aren't set up on the server yet." },
  NETWORK: { ar: "مفيش نت. جرّب تاني.", en: "No connection. Try again." },
};

function errorText(code: string, locale: Locale) {
  const e = ERRORS[code];
  if (e) return locale === "ar" ? e.ar : e.en;
  return locale === "ar" ? "حصل خطأ، جرّب تاني." : "Something went wrong. Try again.";
}

/** Easy to read aloud and type on a phone: no 0/O, 1/l */
function makePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function loginUrl() {
  return typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
}

function CredentialsCard({
  name,
  login,
  password,
  locale,
  onClose,
}: {
  name: string;
  /** Email, or the username of older staff */
  login: string;
  password: string;
  locale: Locale;
  onClose: () => void;
}) {
  const ar = locale === "ar";
  const [copied, setCopied] = useState(false);
  const loginLabel = login.includes("@") ? (ar ? "الإيميل" : "Email") : ar ? "اسم المستخدم" : "Username";
  const text = ar
    ? `أهلاً ${name}، ده حسابك في تاني:\nالرابط: ${loginUrl()}\n${loginLabel}: ${login}\nكلمة المرور: ${password}`
    : `Hi ${name}, here's your Tany account:\nLink: ${loginUrl()}\n${loginLabel}: ${login}\nPassword: ${password}`;
  return (
    <div data-testid="staff-credentials" style={{ backgroundColor: "var(--tile-mint)" }} className="rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-extrabold text-[var(--ink)]">
          {ar ? "ابعت البيانات دي للموظف — مش هتظهر تاني" : "Send these to the staff member — they won't show again"}
        </p>
        <button type="button" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"} className="shrink-0 text-[var(--ink-muted)]">
          <X className="h-4 w-4" />
        </button>
      </div>
      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex gap-2">
          <dt className="font-semibold text-[var(--ink-secondary)]">{loginLabel}:</dt>
          <dd dir="ltr" data-testid="cred-login" className="min-w-0 break-all font-extrabold text-[var(--ink)]">{login}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="font-semibold text-[var(--ink-secondary)]">{ar ? "كلمة المرور:" : "Password:"}</dt>
          <dd dir="ltr" data-testid="cred-password" className="tnum font-extrabold text-[var(--ink)]">{password}</dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#25D366] px-4 text-sm font-bold text-[#0B2214]"
        >
          <MessageCircle className="h-4 w-4" />
          <span>{ar ? "ابعت على واتساب" : "Send on WhatsApp"}</span>
        </a>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="btn-secondary h-10 px-4 text-sm"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخ" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}

function PermissionList({
  value,
  onChange,
  locale,
  disabled,
}: {
  value: Record<StaffPermission, boolean>;
  onChange?: (next: Record<StaffPermission, boolean>) => void;
  locale: Locale;
  disabled?: boolean;
}) {
  const ar = locale === "ar";
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2" data-testid="permission-list">
      {STAFF_PERMISSIONS.map((p) => {
        const l = PERMISSION_LABELS[p];
        const on = value[p];
        return (
          <li key={p}>
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-xl p-2.5 transition-colors",
                on ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-hover)]",
                disabled && "cursor-default opacity-70",
              )}
            >
              <input
                type="checkbox"
                data-perm={p}
                checked={on}
                disabled={disabled}
                onChange={(e) => onChange?.({ ...value, [p]: e.target.checked })}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--bg-dock)]"
              />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-[var(--ink)]">{ar ? l.ar : l.en}</span>
                {(ar ? l.hintAr : l.hintEn) && (
                  <span style={{ color: "var(--ink-muted)" }} className="block text-[11px] font-semibold">
                    {ar ? l.hintAr : l.hintEn}
                  </span>
                )}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function RolePicker({ value, onChange, locale }: { value: StaffRole; onChange: (r: StaffRole) => void; locale: Locale }) {
  const ar = locale === "ar";
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup">
      {(["cashier", "manager"] as const).map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={value === r}
          data-role={r}
          onClick={() => onChange(r)}
          style={value === r ? { backgroundColor: "var(--bg-dock)", color: "#fff" } : { backgroundColor: "var(--bg-subtle)" }}
          className="rounded-2xl p-3 text-start transition-colors"
        >
          <span className="block text-sm font-extrabold">{ar ? ROLE_LABEL[r].ar : ROLE_LABEL[r].en}</span>
          <span className={cn("block text-[11px] font-semibold", value === r ? "text-white/70" : "text-[var(--ink-muted)]")}>
            {ar ? ROLE_LABEL[r].hintAr : ROLE_LABEL[r].hintEn}
          </span>
        </button>
      ))}
    </div>
  );
}

function BranchPicker({ id, branches, value, disabled, onChange, locale }: { id: string; branches: Branch[]; value: string; disabled?: boolean; onChange: (branch: string) => void; locale: Locale }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-[var(--ink)]">{locale === "ar" ? "الفرع" : "Branch"}</label>
      <select id={id} data-testid="staff-branch" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="field-input h-12 w-full px-4 text-base font-bold">
        {branches.map((b) => (
          <option key={b.id} value={b.id}>{b.name}</option>
        ))}
      </select>
    </div>
  );
}

function samePerms(a: Record<StaffPermission, boolean>, b: Record<StaffPermission, boolean>) {
  return STAFF_PERMISSIONS.every((p) => a[p] === b[p]);
}

function MemberRow({
  m,
  presets,
  locale,
  onChanged,
}: {
  m: TeamMember;
  presets: TeamList["presets"];
  locale: Locale;
  onChanged: (m: TeamMember) => void;
}) {
  const state = useAppState();
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<StaffRole>(m.staffRole ?? "cashier");
  const [perms, setPerms] = useState(m.permissions);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState<string | null>(null);
  const [email, setEmail] = useState(m.email ?? "");
  const [emailSaved, setEmailSaved] = useState(false);
  const login = m.email ?? m.username;
  const { branches } = useBranches();
  const branch = branches.find((b) => b.id === m.branchId) ?? branches[0];
  const isOwner = m.role === "owner";
  const dirty = role !== (m.staffRole ?? "cashier") || !samePerms(perms, m.permissions);
  const custom = !isOwner && !samePerms(m.permissions, presets[m.staffRole ?? "cashier"]);

  const move = async (to: string) => {
    setBusy("branch");
    setError(null);
    const r = await moveStaff(m.id, to);
    setBusy(null);
    if (!r.ok) return setError(errorText(r.code, locale));
    onChanged({ ...m, branchId: to });
  };
  const save = async () => {
    setBusy("save");
    setError(null);
    const r = await state.updateStaff(m.id, { staffRole: role, permissions: perms });
    setBusy(null);
    if (!r.ok) return setError(errorText(r.code, locale));
    onChanged(r.member);
  };
  const toggleActive = async () => {
    setBusy("active");
    setError(null);
    const r = await state.updateStaff(m.id, { active: !m.active });
    setBusy(null);
    if (!r.ok) return setError(errorText(r.code, locale));
    onChanged(r.member);
  };
  const resetPassword = async () => {
    const pw = makePassword();
    setBusy("password");
    setError(null);
    const r = await state.resetStaffPassword(m.id, pw);
    setBusy(null);
    if (!r.ok) return setError(errorText(r.code ?? "", locale));
    setNewPassword(pw);
  };

  const saveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = normalizeEmail(email);
    setError(null);
    setEmailSaved(false);
    if (!isValidEmail(next)) return setError(errorText("INVALID_EMAIL", locale));
    setBusy("email");
    const r = await state.setStaffEmail(m.id, next);
    setBusy(null);
    if (!r.ok) return setError(errorText(r.code ?? "", locale));
    setEmail(next);
    setEmailSaved(true);
    setNewPassword(null);
    onChanged({ ...m, email: next });
  };

  return (
    <li data-testid="team-member" data-login={login ?? ""} className="py-3">
      <div className="flex items-center gap-3">
        <span
          style={{ backgroundColor: isOwner ? "var(--accent-soft)" : "var(--bg-dock)", color: isOwner ? "var(--accent-soft-ink)" : "#fff" }}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
        >
          {isOwner ? <ShieldCheck className="h-5 w-5" /> : <UserRound className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-base font-bold", m.active ? "text-[var(--ink)]" : "text-[var(--ink-muted)] line-through")}>
            {m.name}
          </p>
          <p style={{ color: "var(--ink-muted)" }} className="truncate text-xs font-semibold">
            {isOwner
              ? ar ? "صاحب المحل · كل الصلاحيات" : "Owner · full access"
              : [
                  login ? <span key="u" dir="ltr">{login}</span> : null,
                  `${login ? " · " : ""}${ar ? ROLE_LABEL[m.staffRole ?? "cashier"].ar : ROLE_LABEL[m.staffRole ?? "cashier"].en}`,
                  custom ? (ar ? " (معدّل)" : " (custom)") : "",
                  branch ? ` · ${branch.name}` : "",
                  !m.active ? (ar ? " · متوقف" : " · off") : "",
                ]}
          </p>
        </div>
        <div className="hidden text-end sm:block">
          <p className="tnum text-sm font-extrabold text-[var(--ink)]">{m.stampsToday}</p>
          <p style={{ color: "var(--ink-muted)" }} className="text-[11px] font-semibold">{ar ? "ختم النهارده" : "stamps today"}</p>
        </div>
        {!isOwner && (
          <button
            type="button"
            aria-expanded={open}
            data-testid="member-edit"
            onClick={() => setOpen((o) => !o)}
            className="btn-secondary h-9 px-3 text-xs"
          >
            <span>{ar ? "تعديل" : "Edit"}</span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>

      {open && !isOwner && (
        <div className="mt-3 space-y-4 rounded-2xl border border-[var(--border)] p-4">
          {m.lastActionAt && (
            <p style={{ color: "var(--ink-muted)" }} className="text-xs font-semibold">
              {ar ? "آخر ختم: " : "Last stamp: "}
              {formatDayTime(m.lastActionAt, locale)}
            </p>
          )}
          {branch && (
            <BranchPicker id={`staff-branch-${m.id}`} branches={branches} value={branch.id} disabled={busy !== null} onChange={(to) => void move(to)} locale={locale} />
          )}
          {m.hasLogin && (
            <form onSubmit={(e) => void saveEmail(e)} noValidate>
              <label htmlFor={`staff-email-${m.id}`} className="mb-1.5 block text-sm font-bold text-[var(--ink)]">
                {ar ? "إيميل الدخول" : "Sign-in email"}
              </label>
              <div className="flex gap-2">
                <input
                  id={`staff-email-${m.id}`}
                  data-testid="member-email"
                  type="email"
                  dir="ltr"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailSaved(false);
                  }}
                  className="field-input h-11 min-w-0 flex-1 px-4 text-base"
                />
                <button
                  type="submit"
                  data-testid="member-email-save"
                  disabled={busy !== null || !email.trim() || normalizeEmail(email) === (m.email ?? "")}
                  className="btn-secondary h-11 shrink-0 px-4 text-sm"
                >
                  {busy === "email" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>{ar ? "حفظ" : "Save"}</span>
                </button>
              </div>
              {(emailSaved || !m.email) && (
                <p
                  role={emailSaved ? "status" : undefined}
                  style={{ color: emailSaved ? "var(--positive)" : "var(--ink-muted)" }}
                  className="mt-1.5 text-xs font-semibold"
                >
                  {emailSaved
                    ? ar ? "اتحفظ. من دلوقتي يدخل بالإيميل ده ونفس كلمة المرور." : "Saved. They now sign in with this email and the same password."
                    : ar ? `لسه بيدخل بـ «${m.username}». اكتب إيميله عشان يدخل بيه.` : `Still signs in as “${m.username}”. Add their email to switch.`}
                </p>
              )}
            </form>
          )}
          <RolePicker
            value={role}
            onChange={(r) => {
              setRole(r);
              setPerms(presets[r]);
            }}
            locale={locale}
          />
          <PermissionList value={perms} onChange={setPerms} locale={locale} />
          {error && (
            <p role="alert" style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }} className="rounded-xl px-3 py-2 text-xs font-bold">
              {error}
            </p>
          )}
          {newPassword && login && (
            <CredentialsCard name={m.name} login={login} password={newPassword} locale={locale} onClose={() => setNewPassword(null)} />
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="member-save" disabled={!dirty || busy !== null} onClick={() => void save()} className="btn-primary h-10 px-5 text-sm">
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              <span>{ar ? "حفظ الصلاحيات" : "Save permissions"}</span>
            </button>
            {m.hasLogin && (
              <button type="button" data-testid="member-reset-password" disabled={busy !== null} onClick={() => void resetPassword()} className="btn-secondary h-10 px-4 text-sm">
                {busy === "password" ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                <span>{ar ? "كلمة مرور جديدة" : "New password"}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="member-toggle"
              disabled={busy !== null}
              onClick={() => void toggleActive()}
              style={m.active ? { color: "var(--danger)" } : undefined}
              className="btn-secondary h-10 px-4 text-sm"
            >
              {busy === "active" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              <span>{m.active ? (ar ? "إيقاف الحساب" : "Switch off") : ar ? "تشغيل الحساب" : "Switch on"}</span>
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function AddStaffForm({
  presets,
  locale,
  onAdded,
  onCancel,
}: {
  presets: TeamList["presets"];
  locale: Locale;
  onAdded: (m: TeamMember, password: string) => void;
  onCancel: () => void;
}) {
  const state = useAppState();
  const ar = locale === "ar";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(makePassword);
  const [role, setRole] = useState<StaffRole>("cashier");
  const [perms, setPerms] = useState(presets.cashier);
  const { branches } = useBranches();
  const [branch, setBranch] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const login = normalizeEmail(email);
    if (!name.trim()) return setError(errorText("INVALID_NAME", locale));
    if (!isValidEmail(login)) return setError(errorText("INVALID_EMAIL", locale));
    const weak = passwordProblem(password, { email: login });
    if (weak) return setError(passwordProblemText(weak, locale === "ar"));
    setBusy(true);
    const r = await state.createStaff({ name: name.trim(), email: login, password, staffRole: role, permissions: perms });
    if (!r.ok) {
      setBusy(false);
      return setError(errorText(r.code, locale));
    }
    // New people start in the first branch; if the move fails, the list shows where they are
    const moved = branch && branch !== branches[0]?.id ? await moveStaff(r.member.id, branch) : null;
    onAdded({ ...r.member, branchId: moved?.ok ? branch : (branches[0]?.id ?? null) }, password);
  };

  return (
    <form data-testid="add-staff-form" onSubmit={(e) => void submit(e)} noValidate className="space-y-4 rounded-2xl border border-[var(--border)] p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="staff-name" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">{ar ? "اسم الموظف" : "Name"}</label>
          <input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="field-input h-12 w-full px-4 text-base" />
        </div>
        <div>
          <label htmlFor="staff-email" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">{ar ? "إيميل الموظف" : "Staff member's email"}</label>
          <input
            id="staff-email"
            type="email"
            dir="ltr"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            className="field-input h-12 w-full px-4 text-base"
          />
        </div>
      </div>
      <div>
        <label htmlFor="staff-password" className="mb-1.5 block text-sm font-bold text-[var(--ink)]">{ar ? "كلمة المرور" : "Password"}</label>
        <div className="flex gap-2">
          <input id="staff-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className="field-input tnum h-12 min-w-0 flex-1 px-4 text-base" />
          <button type="button" onClick={() => setPassword(makePassword())} className="btn-secondary h-12 px-3" aria-label={ar ? "كلمة مرور تانية" : "Another password"}>
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>
      {branches.length > 0 && <BranchPicker id="staff-branch" branches={branches} value={branch ?? branches[0].id} onChange={setBranch} locale={locale} />}
      <div>
        <p className="mb-1.5 text-sm font-bold text-[var(--ink)]">{ar ? "الدور" : "Role"}</p>
        <RolePicker value={role} onChange={(r) => { setRole(r); setPerms(presets[r]); }} locale={locale} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-bold text-[var(--ink)]">{ar ? "يقدر يعمل إيه" : "What they can do"}</p>
        <PermissionList value={perms} onChange={setPerms} locale={locale} />
      </div>
      {error && (
        <p role="alert" style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }} className="rounded-xl px-3 py-2 text-xs font-bold">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" data-testid="add-staff-submit" disabled={busy} className="btn-primary h-11 px-6 text-sm">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          <span>{ar ? "أضف الموظف" : "Add staff member"}</span>
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary h-11 px-5 text-sm">{ar ? "إلغاء" : "Cancel"}</button>
      </div>
    </form>
  );
}

export function TeamManager() {
  const state = useAppState();
  const locale = state.locale;
  const ar = locale === "ar";
  const [team, setTeam] = useState<TeamList | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ name: string; login: string; password: string } | null>(null);

  const { listTeam } = state;
  const load = useCallback(async () => {
    const t = await listTeam();
    setFailed(!t);
    if (t) setTeam(t);
  }, [listTeam]);
  useEffect(() => {
    void load();
  }, [load]);

  const replace = (m: TeamMember) =>
    setTeam((t) => (t ? { ...t, staff: t.staff.map((x) => (x.id === m.id ? m : x)) } : t));

  const staffCount = team?.staff.filter((m) => m.role === "staff").length ?? 0;

  return (
    <div className="space-y-6" data-testid="team-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "الفريق" : "Team"}</h1>
          <p style={{ color: "var(--ink-muted)" }} className="mt-1 text-sm font-semibold">
            {ar
              ? "كل موظف بيدخل بإيميله وكلمة مرور، وكل ختم بيتسجّل باسمه في سجل النشاط."
              : "Each staff member signs in with their email and a password; every stamp is logged under their name."}
          </p>
        </div>
        {!adding && (
          <button type="button" data-testid="add-staff" onClick={() => { setAdding(true); setCreated(null); }} className="btn-primary h-11 px-5 text-sm">
            <Plus className="h-4 w-4" />
            <span>{ar ? "موظف جديد" : "New staff member"}</span>
          </button>
        )}
      </div>

      {created && (
        <CredentialsCard {...created} locale={locale} onClose={() => setCreated(null)} />
      )}

      {adding && team && (
        <AddStaffForm
          presets={team.presets}
          locale={locale}
          onCancel={() => setAdding(false)}
          onAdded={(m, password) => {
            setTeam((t) => (t ? { ...t, staff: [...t.staff, m] } : t));
            setAdding(false);
            setCreated({ name: m.name, login: m.email ?? "", password });
          }}
        />
      )}

      {failed && !team ? (
        <p style={{ color: "var(--ink-muted)" }} className="py-8 text-center text-sm font-semibold">
          {ar ? "معرفناش نجيب الفريق. جرّب تاني." : "Couldn't load the team. Try again."}
        </p>
      ) : !team ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-[var(--ink-muted)]" /></div>
      ) : (
        <section>
          <h2 className="mb-1 text-lg font-bold text-[var(--ink)]">
            {ar ? "الموظفين" : "Staff"} <span className="tnum text-sm text-[var(--ink-muted)]">({staffCount})</span>
          </h2>
          {staffCount === 0 && (
            <p style={{ color: "var(--ink-muted)" }} className="text-sm font-semibold">
              {ar ? "لسه مفيش موظفين. دوس «موظف جديد» وابعتله بياناته على واتساب." : "No staff yet. Tap “New staff member” and send them their details on WhatsApp."}
            </p>
          )}
          <ul className="max-w-3xl divide-y divide-[var(--border)]">
            {team.staff.map((m) => (
              <MemberRow key={m.id} m={m} presets={team.presets} locale={locale} onChanged={replace} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
