"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase-live";
import { FEATURE_LABELS } from "@/lib/catalog";
import type { AdminPlan, FeatureKey, FeatureFlags } from "@/lib/types";

type Draft = AdminPlan & { isNew?: boolean; dirty?: boolean };

/** Admin: the plans shops can be on, and which features each one includes */
export function AdminPlans({
  isRtl,
  onChanged,
  onToast,
}: {
  isRtl: boolean;
  onChanged?: (plans: AdminPlan[]) => void;
  onToast: (msg: string) => void;
}) {
  const [plans, setPlans] = useState<Draft[]>([]);
  const [keys, setKeys] = useState<FeatureKey[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const { data, error } = await sb.rpc("admin_list_plans");
    if (error || !data) return;
    const list = (Array.isArray(data.plans) ? data.plans : []) as AdminPlan[];
    setPlans(list.map((p) => ({ ...p, priceEgp: p.priceEgp === null ? null : Number(p.priceEgp) })));
    setKeys((Array.isArray(data.featureKeys) ? data.featureKeys : []) as FeatureKey[]);
    onChanged?.(list);
  }, [onChanged]);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = (i: number, p: Partial<Draft>) =>
    setPlans((prev) => prev.map((x, idx) => (idx === i ? { ...x, ...p, dirty: true } : x)));

  const save = async (p: Draft) => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    setBusy(p.id);
    try {
      const { data, error } = await sb.rpc("admin_save_plan", {
        p_id: p.id,
        p_name: p.name,
        p_name_ar: p.nameAr,
        p_features: p.features,
        p_price: p.priceEgp,
      });
      if (error || !data?.ok) {
        onToast(
          data?.code === "INVALID_ID"
            ? isRtl
              ? "الكود: حروف إنجليزي صغيرة وأرقام (٢-٢٠)"
              : "ID: 2–20 lowercase letters, digits, - or _"
            : data?.code === "NAME_REQUIRED"
              ? isRtl
                ? "اكتب الاسم بالعربي والإنجليزي"
                : "Both names are required"
              : isRtl
                ? "ماتحفظش"
                : "Not saved",
        );
        return;
      }
      onToast(isRtl ? "اتحفظت الباقة" : "Plan saved");
      await load();
    } finally {
      setBusy(null);
    }
  };

  const remove = async (p: Draft) => {
    if (p.isNew) {
      setPlans((prev) => prev.filter((x) => x !== p));
      return;
    }
    if (!window.confirm(isRtl ? `مسح باقة ${p.nameAr}؟` : `Delete plan ${p.name}?`)) return;
    const sb = getBrowserSupabase();
    if (!sb) return;
    setBusy(p.id);
    try {
      const { data } = await sb.rpc("admin_delete_plan", { p_id: p.id });
      if (!data?.ok) {
        onToast(
          data?.code === "PLAN_IN_USE"
            ? isRtl
              ? "فيه محلات على الباقة دي، انقلهم الأول"
              : "Shops are on this plan; move them first"
            : data?.code === "LAST_PLAN"
              ? isRtl
                ? "لازم تفضل باقة واحدة على الأقل"
                : "Keep at least one plan"
              : isRtl
                ? "ماتمسحتش"
                : "Not deleted",
        );
        return;
      }
      await load();
    } finally {
      setBusy(null);
    }
  };

  const allKeys: FeatureKey[] = keys.length ? keys : (Object.keys(FEATURE_LABELS) as FeatureKey[]);

  return (
    <section className="space-y-3" data-testid="admin-plans">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold tracking-wider text-white/45 uppercase">{isRtl ? "الباقات" : "Plans"}</h2>
        <button
          type="button"
          onClick={() =>
            setPlans((prev) => [
              ...prev,
              {
                id: "",
                name: "",
                nameAr: "",
                priceEgp: null,
                features: Object.fromEntries(allKeys.map((k) => [k, k === "reminders"])) as unknown as FeatureFlags,
                shops: 0,
                isNew: true,
                dirty: true,
              },
            ])
          }
          className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/6 px-3.5 text-xs font-bold text-white/85"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{isRtl ? "باقة جديدة" : "New plan"}</span>
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {plans.map((p, i) => (
          <div key={p.isNew ? `new-${i}` : p.id} data-testid="plan-card" className="rounded-2xl border border-white/10 bg-[#12151C] p-4">
            <div className="grid grid-cols-2 gap-2">
              {p.isNew ? (
                <input
                  value={p.id}
                  placeholder={isRtl ? "الكود (مثلاً gold)" : "ID (e.g. gold)"}
                  onChange={(e) => patch(i, { id: e.target.value.toLowerCase() })}
                  dir="ltr"
                  data-testid="plan-id"
                  className="col-span-2 h-10 rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
                />
              ) : (
                <p dir="ltr" className="col-span-2 font-mono text-xs text-white/45">
                  {p.id} · {p.shops} {isRtl ? "محل" : "shops"}
                </p>
              )}
              <input
                value={p.nameAr}
                placeholder="الاسم"
                onChange={(e) => patch(i, { nameAr: e.target.value })}
                data-testid="plan-name-ar"
                className="h-10 rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
              />
              <input
                value={p.name}
                placeholder="Name"
                dir="ltr"
                onChange={(e) => patch(i, { name: e.target.value })}
                data-testid="plan-name"
                className="h-10 rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
              />
              <input
                value={p.priceEgp ?? ""}
                inputMode="decimal"
                placeholder={isRtl ? "السعر الشهري (ج.م)" : "Monthly price (EGP)"}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^\d.]/g, "");
                  patch(i, { priceEgp: v === "" ? null : Number(v) });
                }}
                className="tnum col-span-2 h-10 rounded-xl border border-white/12 bg-black/40 px-3 text-sm text-white"
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {allKeys.map((k) => {
                const on = Boolean(p.features[k]);
                return (
                  <button
                    key={k}
                    type="button"
                    data-testid={`plan-feature-${k}`}
                    aria-pressed={on}
                    onClick={() => patch(i, { features: { ...p.features, [k]: !on } })}
                    className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-bold ${
                      on ? "border-[#7AB3FF]/50 bg-[#7AB3FF]/20 text-[#CDE0FA]" : "border-white/12 bg-transparent text-white/45 line-through"
                    }`}
                  >
                    {isRtl ? FEATURE_LABELS[k]?.ar ?? k : FEATURE_LABELS[k]?.en ?? k}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={!p.dirty || busy !== null}
                onClick={() => void save(p)}
                data-testid="plan-save"
                className="h-9 flex-1 cursor-pointer rounded-xl bg-[#7AB3FF] text-sm font-bold text-[#0B1220] disabled:opacity-40"
              >
                {isRtl ? "احفظ" : "Save"}
              </button>
              <button
                type="button"
                aria-label={isRtl ? "امسح" : "Delete"}
                disabled={busy !== null}
                onClick={() => void remove(p)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-red-500/30 bg-red-500/12 text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
