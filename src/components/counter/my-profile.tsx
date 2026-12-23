"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleHelp, Eye, EyeOff, KeyRound, Volume2, VolumeX } from "lucide-react";
import { changeMyPassword } from "@/lib/api/staff";
import { passwordProblem, passwordProblemText } from "@/lib/password";
import type { Locale, Viewer } from "@/lib/types";
import { feedback, feedbackOn, setFeedbackOn } from "./feedback";

/** Staff: who I am, the sound of this phone, and my own password. */
export function MyProfile({ viewer, shopName, locale }: { viewer: Viewer; shopName: string; locale: Locale }) {
  const ar = locale === "ar";
  const [sound, setSound] = useState(feedbackOn);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(false);
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = passwordProblem(newPass, { shopName });
    if (problem) {
      setError(passwordProblemText(problem, ar));
      return;
    }
    if (newPass === oldPass) {
      setError(ar ? "اكتب كلمة مرور جديدة غير القديمة" : "Choose one that's different from the old one");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await changeMyPassword(oldPass, newPass);
    setBusy(false);
    if (res === "OK") {
      setDone(true);
      setOpen(false);
      setOldPass("");
      setNewPass("");
      return;
    }
    setError(
      res === "WRONG"
        ? ar
          ? "كلمة المرور القديمة غلط"
          : "The old password is wrong"
        : res === "SAME"
          ? ar
            ? "اكتب كلمة مرور جديدة غير القديمة"
            : "Choose one that's different from the old one"
          : ar
            ? "ماتغيّرتش، جرّب تاني"
            : "Not changed, try again",
    );
  };

  const field = "field-input h-14 w-full px-4 text-lg font-bold";
  return (
    <div>
      <div className="mb-5 text-center">
        <span
          style={{ backgroundColor: "var(--brand-yellow)", color: "#2a1140" }}
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-2xl font-extrabold"
        >
          {(viewer.name || "؟").trim().charAt(0)}
        </span>
        <p className="mt-2.5 text-2xl font-extrabold text-[var(--ink)]">{viewer.name}</p>
        <p className="text-[15px] font-semibold text-[var(--ink-muted)]">
          {viewer.staffRole === "manager" ? (ar ? "مدير" : "Manager") : ar ? "كاشير" : "Cashier"} · {shopName}
        </p>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={sound}
        data-testid="sound-switch"
        onClick={() => {
          setFeedbackOn(!sound);
          setSound(!sound);
          if (!sound) feedback("ok");
        }}
        className="mb-3 flex min-h-[56px] w-full cursor-pointer items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-4 text-start text-base font-bold text-[var(--ink)]"
      >
        {sound ? <Volume2 className="h-5 w-5 shrink-0" /> : <VolumeX className="h-5 w-5 shrink-0" />}
        <span className="min-w-0 flex-1">{ar ? "صوت واهتزاز" : "Sound and vibration"}</span>
        <span
          aria-hidden
          style={{ backgroundColor: sound ? "var(--positive)" : "var(--border-strong)" }}
          className="flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors"
        >
          <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${sound ? "ltr:translate-x-5 rtl:-translate-x-5" : ""}`} />
        </span>
      </button>

      {done && (
        <p role="status" style={{ backgroundColor: "var(--positive-soft)", color: "var(--positive)" }} className="mb-3 flex items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-[15px] font-bold">
          <CheckCircle2 className="h-5 w-5" />
          {ar ? "كلمة المرور اتغيّرت" : "Password changed"}
        </p>
      )}

      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setDone(false);
          }}
          data-testid="open-password"
          className="btn-secondary min-h-[56px] w-full text-base"
        >
          <KeyRound className="h-5 w-5" />
          {ar ? "غيّر كلمة المرور" : "Change password"}
        </button>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">{ar ? "القديمة" : "Old password"}</span>
            <input
              autoFocus
              type={show ? "text" : "password"}
              autoComplete="current-password"
              dir="ltr"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              data-testid="old-password"
              className={field}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[15px] font-bold text-[var(--ink)]">{ar ? "الجديدة" : "New password"}</span>
            <span dir="ltr" className="relative block">
              <input
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                data-testid="new-password"
                className={`${field} pe-14`}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? (ar ? "خبّي" : "Hide") : ar ? "ورّيني" : "Show"}
                className="absolute end-1.5 top-1.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)]"
              >
                {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </span>
            <span className="mt-1.5 block text-sm font-semibold text-[var(--ink-muted)]">{ar ? "8 حروف أو أرقام على الأقل" : "At least 8 characters"}</span>
          </label>
          {error && (
            <p role="alert" style={{ color: "var(--danger)" }} className="text-[15px] font-bold">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !oldPass || !newPass} data-testid="save-password" className="btn-primary !mt-5 min-h-[56px] w-full text-base">
            {busy ? (ar ? "بيتسجّل…" : "Saving…") : ar ? "غيّرها" : "Change it"}
          </button>
        </form>
      )}

      <Link href="/dashboard/help" data-testid="to-help" className="btn-secondary mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 text-base">
        <CircleHelp className="h-5 w-5" />
        {ar ? "إزاي أشتغل على الصفحة؟" : "How do I use this?"}
      </Link>
    </div>
  );
}
