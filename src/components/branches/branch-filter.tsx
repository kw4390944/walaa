"use client";

import React from "react";
import { cn } from "@/lib/cn";
import { useAppState } from "@/lib/design-context";
import { useBranches } from "@/lib/use-branches";

/** Whose numbers to show: the whole shop or one branch. Nothing for a shop with one place. */
export function BranchFilter() {
  const { locale } = useAppState();
  const { branches, view, setView } = useBranches();
  if (branches.length === 0) return null;
  const all = [{ id: null, name: locale === "ar" ? "كل الفروع" : "All branches" }, ...branches];
  return (
    <div data-testid="branch-filter" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {all.map((b) => (
        <button
          key={b.id ?? "all"}
          type="button"
          aria-pressed={view === b.id}
          onClick={(e) => {
            setView(b.id);
            e.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
          }}
          className={cn("btn-secondary h-11 shrink-0 px-4 text-[15px]", view === b.id && "!bg-[var(--bg-dock)] !text-white")}
        >
          <bdi className="max-w-48 truncate">{b.name}</bdi>
        </button>
      ))}
    </div>
  );
}
