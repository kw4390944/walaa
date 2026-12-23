"use client";

import React, { useState } from "react";
import { Check, ChevronDown, Store } from "lucide-react";
import { Sheet } from "@/components/counter/sheet";
import { setMyBranch } from "@/lib/api/branches";
import { useAppState } from "@/lib/design-context";
import { useBranches } from "@/lib/use-branches";

/** The owner's stamps count for the branch they are standing in: shown on the stamp page, one tap to change. */
export function MyBranch() {
  const { locale, viewer } = useAppState();
  const ar = locale === "ar";
  const { branches, mine, setMine } = useBranches();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (viewer.kind !== "owner" || branches.length === 0) return null;
  const here = branches.find((b) => b.id === mine) ?? branches[0];

  const choose = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setFailed(false);
    const res = await setMyBranch(id);
    setBusy(null);
    if (!res.ok) return setFailed(true);
    setMine(id);
    setOpen(false);
  };

  return (
    <>
      <button type="button" data-testid="my-branch" onClick={() => setOpen(true)} className="btn-secondary h-11 max-w-full self-center px-4 text-[15px]">
        <Store className="h-4.5 w-4.5 shrink-0" />
        <bdi className="min-w-0 truncate">{here.name}</bdi>
        <ChevronDown className="h-4 w-4 shrink-0" />
      </button>
      {open && (
        <Sheet title={ar ? "إنت في أنهي فرع؟" : "Which branch are you in?"} onClose={() => setOpen(false)} closeLabel={ar ? "إغلاق" : "Close"} testId="sheet-branch">
          <div className="space-y-2">
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={b.id === here.id}
                disabled={busy !== null}
                onClick={() => void choose(b.id)}
                className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-4 text-start text-lg font-bold text-[var(--ink)] disabled:opacity-60"
              >
                <bdi className="min-w-0 flex-1 truncate text-start">{b.name}</bdi>
                {b.id === here.id && <Check className="h-5 w-5 shrink-0 text-[var(--positive)]" />}
              </button>
            ))}
          </div>
          {failed && (
            <p role="alert" className="mt-3 text-center text-[15px] font-bold text-[var(--danger)]">
              {ar ? "ماتغيّرش. شوف النت وجرّب تاني." : "Not changed. Check your connection and try again."}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
