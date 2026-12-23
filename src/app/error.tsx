"use client";

import React, { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { BrandMark } from "@/components/brand-mark";
import { reportError } from "@/lib/report-error";

/** Shown when a page breaks. The rest of the app (and the sign-in) is still there. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { locale } = useAppState();
  const ar = locale === "ar";
  useEffect(() => reportError(error, { detail: error.digest ? `digest ${error.digest}` : undefined }), [error]);

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-96px)] max-w-md flex-col items-center justify-center px-4 py-12 text-center">
      <div
        role="alert"
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "var(--radius-sheet)",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="flex w-full flex-col items-center p-8 sm:p-10"
      >
        <BrandMark className="h-12 w-12" />
        <h1 className="mt-5 text-2xl font-bold text-[var(--ink)]">{ar ? "حصلت مشكلة عندنا" : "Something went wrong"}</h1>
        <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-base font-medium">
          {ar ? "وصلنا خبر بيها. جرّب تاني." : "We've been told about it. Try again."}
        </p>
        <button type="button" onClick={reset} className="btn-primary mt-6 h-13 w-full text-base">
          <RefreshCw className="h-5 w-5" />
          <span>{ar ? "جرّب تاني" : "Try again"}</span>
        </button>
        {/* A full reload on purpose: it also clears whatever broke */}
        <a href="/" className="mt-2 flex h-11 items-center px-4 text-sm font-bold text-[var(--ink-secondary)]">
          {ar ? "الصفحة الرئيسية" : "Home"}
        </a>
      </div>
    </main>
  );
}
