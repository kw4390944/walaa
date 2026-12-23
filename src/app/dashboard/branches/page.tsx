"use client";

import React, { useState } from "react";
import { Pencil, Plus, Store } from "lucide-react";
import { BranchForm } from "@/components/branches/branch-form";
import { useAppState } from "@/lib/design-context";
import type { Branch } from "@/lib/types";
import { useBranches } from "@/lib/use-branches";

export default function BranchesPage() {
  const { locale, activeBusiness } = useAppState();
  const ar = locale === "ar";
  const { branches, ready, failed, reload, setBranches } = useBranches();
  const [form, setForm] = useState<{ branch: Branch | null } | null>(null);
  const one = branches.length === 0;
  const tile = { backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" };
  const add = (
    <button type="button" data-testid="branch-add" onClick={() => setForm({ branch: null })} className="btn-primary min-h-[56px] w-full text-lg">
      <Plus className="h-5 w-5" />
      {ar ? "ضيف فرع" : "Add a branch"}
    </button>
  );

  return (
    <div className="mx-auto max-w-lg space-y-4" data-testid="branches-page">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "الفروع" : "Branches"}</h1>
      {failed ? (
        <div style={tile} className="flex items-center justify-between gap-3 p-5">
          <p role="alert" className="text-base font-bold text-[var(--ink)]">{ar ? "الفروع ماجاتش" : "The branches didn't load"}</p>
          <button type="button" onClick={() => void reload()} className="btn-primary h-11 shrink-0 px-5 text-sm">{ar ? "جرّب تاني" : "Try again"}</button>
        </div>
      ) : !ready ? (
        <div aria-hidden style={tile} className="h-56 animate-pulse" />
      ) : one ? (
        <div style={tile} className="space-y-5 p-6 text-center">
          <span style={{ backgroundColor: "#ffc629", color: "#2a1140" }} className="mx-auto flex h-16 w-16 items-center justify-center rounded-full">
            <Store className="h-8 w-8" />
          </span>
          <p className="text-xl font-bold leading-relaxed text-[var(--ink)]">{ar ? "عندك أكتر من فرع؟" : "More than one branch?"}</p>
          <p className="text-base font-medium text-[var(--ink-secondary)]">
            {ar ? "ضيفهم هنا. كارت الزبون يشتغل فيهم كلهم." : "Add them here. Customers use one card in all of them."}
          </p>
          {add}
        </div>
      ) : (
        <>
          <ul style={tile} className="divide-y divide-[var(--border)]">
            {branches.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  data-testid="branch-row"
                  onClick={() => setForm({ branch: b })}
                  className="flex min-h-[68px] w-full cursor-pointer items-center gap-3 px-4 text-start text-[var(--ink)]"
                >
                  <Store className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold"><bdi>{b.name}</bdi></span>
                    {b.phone && <span dir="ltr" className="tnum block text-sm font-semibold text-[var(--ink-muted)] rtl:text-right">{b.phone.replace(/^\+20/, "0")}</span>}
                  </span>
                  <Pencil aria-label={ar ? "تعديل" : "Edit"} className="h-4.5 w-4.5 shrink-0 text-[var(--ink-muted)]" />
                </button>
              </li>
            ))}
          </ul>
          {add}
        </>
      )}
      {form && (
        <BranchForm
          branch={form.branch}
          firstName={one ? (ar ? activeBusiness.neighborhoodAr : activeBusiness.neighborhood) : null}
          locale={locale}
          onClose={() => setForm(null)}
          onSaved={(list) => {
            setBranches(list);
            setForm(null);
            // The owner has just been placed in the first branch
            void reload();
          }}
        />
      )}
    </div>
  );
}
