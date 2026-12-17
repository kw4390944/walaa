"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Lock } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { FEATURE_KEYS, FEATURE_LABELS } from "@/lib/catalog";
import type { FeatureKey } from "@/lib/types";

/** Owner-only: turn the shop's features on/off, within what the plan allows */
export function FeatureSwitches() {
  const { locale, switches, planInfo, setFeature, viewer, features } = useAppState();
  const isRtl = locale === "ar";
  const [busy, setBusy] = useState<FeatureKey | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (viewer.kind !== "owner") return null;

  const planAllows = (k: FeatureKey) => (planInfo ? planInfo.features[k] : true);

  const toggle = async (k: FeatureKey) => {
    if (busy || !planAllows(k) || k === "reminders") return;
    setBusy(k);
    setMsg(null);
    try {
      const res = await setFeature(k, !switches[k]);
      if (!res.ok)
        setMsg(
          res.code === "NEED_SERVICES"
            ? isRtl
              ? "أضف خدماتك في المنيو الأول، وبعدين شغّل الأختام حسب الخدمة."
              : "Add your services on the Menu page first, then turn this on."
            : res.code === "PLAN_LOCKED"
              ? isRtl
                ? "الميزة دي مش في باقتك."
                : "This feature isn't in your plan."
              : isRtl
                ? "ماقدرناش نغيّر الإعداد، جرّب تاني."
                : "Couldn't change it, try again.",
        );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      data-testid="feature-switches"
      style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
      className="p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-[var(--ink)]">{isRtl ? "مميزات المحل" : "Shop features"}</h2>
        {planInfo && (
          <span className="text-sm font-semibold text-[var(--ink-muted)]">
            {isRtl ? `باقتك: ${planInfo.nameAr || planInfo.name}` : `Your plan: ${planInfo.name}`}
          </span>
        )}
      </div>
      <ul className="mt-4 divide-y divide-[var(--border)]">
        {FEATURE_KEYS.map((k) => {
          const l = FEATURE_LABELS[k];
          const allowed = planAllows(k);
          // Reminders have their own settings page; the plan decides if they exist at all
          const fixed = k === "reminders";
          const on = allowed && (fixed ? true : switches[k]);
          return (
            <li key={k} className="flex items-center justify-between gap-4 py-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-base font-bold text-[var(--ink)]">
                  {!allowed && <Lock className="h-4 w-4 text-[var(--ink-muted)]" />}
                  {isRtl ? l.ar : l.en}
                </p>
                <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                  {!allowed ? (isRtl ? "مش في باقتك — كلّمنا لو عايزها" : "Not in your plan — contact us to add it") : isRtl ? l.hintAr : l.hintEn}
                </p>
              </div>
              {fixed ? (
                allowed && (
                  <Link href="/dashboard/reminders" className="btn-secondary h-9 shrink-0 px-3 text-sm">
                    <span>{isRtl ? "الإعدادات" : "Settings"}</span>
                    <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" />
                  </Link>
                )
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={isRtl ? l.ar : l.en}
                  data-testid={`feature-${k}`}
                  disabled={!allowed || busy !== null}
                  onClick={() => void toggle(k)}
                  style={{ backgroundColor: on ? "var(--positive)" : "var(--border-strong)" }}
                  className="relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
                    style={{ insetInlineStart: on ? "calc(100% - 1.75rem)" : "0.25rem" }}
                  />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {msg && (
        <p role="alert" style={{ color: "var(--danger)" }} className="mt-2 text-sm font-bold">
          {msg}
        </p>
      )}
      {(features.menu || features.service_stamps) && (
        <Link href="/dashboard/menu" className="btn-primary mt-3 inline-flex h-11 px-5 text-sm" data-testid="open-menu-editor">
          <span>{isRtl ? "عدّل المنيو والهدايا" : "Edit menu & gifts"}</span>
          <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" />
        </Link>
      )}
    </section>
  );
}
