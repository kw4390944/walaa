"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { WalaaMark } from "@/components/walaa-mark";

export default function NotFound() {
  const { locale } = useAppState();
  const isRtl = locale === "ar";

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-96px)] max-w-md flex-col items-center justify-center px-4 py-12 text-center">
      <div
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "var(--radius-sheet)",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="flex w-full flex-col items-center p-8 sm:p-10"
      >
        <WalaaMark variant="auto" className="h-12 w-12" />
        <p style={{ color: "var(--ink-muted)" }} className="tnum mt-5 text-sm font-bold">
          404
        </p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--ink)]">
          {isRtl ? "الصفحة غير موجودة" : "Page not found"}
        </h1>
        <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-sm font-medium">
          {isRtl
            ? "تأكد من رابط المحل أو ارجع إلى لوحة التحكم."
            : "Check the shop link or return to your dashboard."}
        </p>
        <Link href="/dashboard" className="btn-primary mt-6 h-12 px-6 text-sm">
          <span>{isRtl ? "العودة للوحة التحكم" : "Back to dashboard"}</span>
          <ArrowRight className="h-4 w-4 rtl:rotate-180" />
        </Link>
      </div>
    </main>
  );
}
