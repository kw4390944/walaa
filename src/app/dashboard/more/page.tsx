"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, LogOut } from "lucide-react";
import { useDashboardNav } from "@/components/shop/use-nav";
import { useAppState } from "@/lib/design-context";

export default function MorePage() {
  const { locale, signOutOwner } = useAppState();
  const router = useRouter();
  const ar = locale === "ar";
  const { rest } = useDashboardNav();
  const Chevron = ar ? ChevronLeft : ChevronRight;
  const row = "flex min-h-[60px] w-full items-center gap-3 px-4 text-start text-base font-bold text-[var(--ink)]";

  return (
    <div className="mx-auto max-w-lg space-y-4" data-testid="more">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "المزيد" : "More"}</h1>
      <ul style={{ borderRadius: "var(--radius-tile)" }} className="divide-y divide-[var(--border)] bg-[var(--bg-subtle)]">
        {rest.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className={row}>
              <Icon className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">{label}</span>
              <Chevron className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void signOutOwner().then(() => router.replace("/login"))}
        style={{ borderRadius: "var(--radius-tile)" }}
        className={`${row} cursor-pointer bg-[var(--bg-subtle)]`}
      >
        <LogOut className="h-5 w-5 shrink-0" />
        {ar ? "تسجيل خروج" : "Sign out"}
      </button>
    </div>
  );
}
