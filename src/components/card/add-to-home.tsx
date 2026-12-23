"use client";

import React, { useState } from "react";
import { Download, Share, Smartphone } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { useInstallPrompt } from "@/lib/use-install";
import type { Locale } from "@/lib/types";

/** One-tap install on Android, steps on iPhone; gone once the card is on the home screen. */
export function AddToHome({ locale }: { locale: Locale }) {
  const { canPrompt, promptInstall, isStandalone, isIos } = useInstallPrompt();
  const [open, setOpen] = useState(false);
  const t = getCopy(locale);
  if (isStandalone) return null;

  return (
    <section
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      <button
        type="button"
        onClick={() => (canPrompt ? void promptInstall() : setOpen((v) => !v))}
        aria-expanded={canPrompt ? undefined : open || isIos}
        className="btn-secondary h-13 w-full text-base"
      >
        {canPrompt ? <Download className="h-5 w-5" /> : <Smartphone className="h-5 w-5" />}
        <span>{t.card.iosTitle}</span>
      </button>
      {!canPrompt && (open || isIos) && (
        <p className="mt-3 flex items-start gap-2 px-1 text-start text-sm font-medium leading-relaxed text-[var(--ink-secondary)]">
          <Share className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t.card.iosStep1}</span>
        </p>
      )}
    </section>
  );
}
