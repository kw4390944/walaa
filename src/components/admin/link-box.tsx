"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { WhatsAppLink } from "@/components/admin/ui";
import { dayCount, waLink } from "@/lib/admin-text";

/** A one-time link for choosing a password. The secret sits after the #, so it never reaches a server log. */
export function LinkBox({ token, days, shopName, phone, isNew, ar }: { token: string; days: number; shopName: string; phone: string | null; isNew: boolean; ar: boolean }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/welcome#${token}`;
  const text = ar
    ? isNew
      ? `صباح الخير\nحساب "${shopName}" على تاني جاهز. افتح الرابط واختار كلمة مرور:\n${link}`
      : `صباح الخير\nافتح الرابط ده واختار كلمة مرور جديدة لحساب "${shopName}" على تاني:\n${link}`
    : isNew
      ? `Good morning\nThe Tany account of "${shopName}" is ready. Open the link and choose a password:\n${link}`
      : `Good morning\nOpen this link to choose a new password for "${shopName}" on Tany:\n${link}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // The link is on the screen: it can be selected by hand
    }
  };

  return (
    <div className="space-y-3">
      <p dir="ltr" data-testid="invite-link" className="select-all break-all rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-sm font-semibold text-[var(--ink)]">
        {link}
      </p>
      <p className="text-[15px] font-semibold text-[var(--ink-secondary)]">
        {ar ? `الرابط يشتغل مرة واحدة، لمدة ${dayCount(days, ar)}.` : `The link works once, for ${dayCount(days, ar)}.`}
      </p>
      {phone && (
        <WhatsAppLink href={waLink(phone, text)} testId="invite-whatsapp">
          {ar ? "ابعته على واتساب" : "Send on WhatsApp"}
        </WhatsAppLink>
      )}
      <button type="button" onClick={() => void copy()} className="btn-secondary h-12 w-full text-base">
        {copied ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
        {copied ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخ الرابط" : "Copy the link"}
      </button>
    </div>
  );
}
