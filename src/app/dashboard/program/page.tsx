"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Printer } from "lucide-react";
import { getCopy } from "@/lib/i18n";
import { useAppState } from "@/lib/design-context";
import { LoyaltyCard } from "@/components/loyalty-card";
import { QrCodeSvg } from "@/components/qr-code";
import { markSetup } from "@/lib/api/shop";
import { NumberField } from "@/components/number-field";
import { CardExtras } from "@/components/card-extras";
import { ShopContact } from "@/components/shop-contact";
import { FeatureSwitches } from "@/components/feature-switches";

export default function ProgramSettingsPage() {
  const { activeBusiness, updateBusiness, flushBusinessSaves, direction, locale } = useAppState();
  const serviceMode = activeBusiness.stampMode === "service";
  const isRtl = locale === "ar";
  const t = getCopy(locale);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const appOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://tany-eg.vercel.app";
  const joinUrl = `${appOrigin}/join/${activeBusiness.slug}`;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{t.dashboard.program}</h1>
      </div>

      <div className="grid gap-8 xl:grid-cols-12 xl:items-start">
        {/* Left: Shop Identity & Loyalty Rule Customization */}
        <div className="min-w-0 space-y-5 xl:col-span-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="shop-name" className="mb-2 block text-sm font-bold text-[var(--ink)]">
                {isRtl ? "اسم المحل" : "Shop name"}
              </label>
              <input
                id="shop-name"
                type="text"
                maxLength={50}
                value={isRtl ? activeBusiness.nameAr : activeBusiness.name}
                onChange={(e) =>
                  updateBusiness(
                    activeBusiness.id,
                    isRtl ? { nameAr: e.target.value } : { name: e.target.value },
                  )
                }
                className="field-input h-13 w-full px-4 text-base font-medium"
              />
            </div>

            <div>
              <label htmlFor="shop-hood" className="mb-2 block text-sm font-bold text-[var(--ink)]">
                {isRtl ? "المنطقة / الفرع" : "Neighborhood"}
              </label>
              <input
                id="shop-hood"
                type="text"
                maxLength={50}
                value={isRtl ? activeBusiness.neighborhoodAr : activeBusiness.neighborhood}
                onChange={(e) =>
                  updateBusiness(
                    activeBusiness.id,
                    isRtl ? { neighborhoodAr: e.target.value } : { neighborhood: e.target.value },
                  )
                }
                className="field-input h-13 w-full px-4 text-base font-medium"
              />
            </div>
          </div>

          {serviceMode ? (
            <p className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-sm font-medium text-[var(--ink-secondary)]">
              {isRtl
                ? "الأختام حسب الخدمة شغّالة: عدد الأختام والهدايا بتتظبط من صفحة "
                : "Stamps per service is on: stamps and gifts are set on the "}
              <Link href="/dashboard/menu" className="font-bold text-[var(--ink)] underline">
                {isRtl ? "المنيو والهدايا" : "Menu & gifts page"}
              </Link>
            </p>
          ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="stamps-req" className="mb-2 block text-sm font-bold text-[var(--ink)]">
                {t.dashboard.stampsToReward}
              </label>
              <NumberField
                id="stamps-req"
                min={2}
                max={12}
                value={activeBusiness.stampsRequired}
                onCommit={(n) => updateBusiness(activeBusiness.id, { stampsRequired: n })}
                className="field-input tnum h-13 w-full px-4 text-base font-bold"
              />
              <p style={{ color: "var(--ink-muted)" }} className="mt-1.5 text-xs font-medium">
                {isRtl ? "من ٢ إلى ١٢ ختم" : "Between 2 and 12 stamps"}
              </p>
            </div>

            <div>
              <label htmlFor="reward-title" className="mb-2 block text-sm font-bold text-[var(--ink)]">
                {t.dashboard.rewardTitleLabel}
              </label>
              <input
                id="reward-title"
                type="text"
                maxLength={50}
                value={isRtl ? activeBusiness.rewardTitleAr : activeBusiness.rewardTitle}
                onChange={(e) =>
                  updateBusiness(
                    activeBusiness.id,
                    isRtl ? { rewardTitleAr: e.target.value } : { rewardTitle: e.target.value },
                  )
                }
                className="field-input h-13 w-full px-4 text-base font-medium"
              />
            </div>
          </div>
          )}

          <button
            type="button"
            onClick={async () => {
              (document.activeElement as HTMLElement | null)?.blur();
              const ok = await flushBusinessSaves();
              if (!ok) return;
              void markSetup("gift");
              setSaved(true);
              setTimeout(() => setSaved(false), 1800);
            }}
            className="btn-primary h-12 px-8 text-base"
          >
            {saved && <Check className="h-4 w-4" />}
            <span>{saved ? t.dashboard.saved : t.dashboard.saveChanges}</span>
          </button>

          <ShopContact />
          <CardExtras />

          {/* Shop Join QR Card */}
          <div
            id="poster"
            style={{
              backgroundColor: "var(--tile-sky)",
              borderRadius: "var(--radius-tile)",
            }}
            className="flex items-center justify-between gap-4 p-5"
          >
            <div>
              <p className="text-base font-bold text-[var(--ink)]">{t.dashboard.printQrPoster}</p>
              <p style={{ color: "var(--ink-secondary)" }} className="mt-1 text-xs font-medium">
                {isRtl
                  ? "لتسجيل العملاء الجدد على الكاونتر"
                  : "For first-time customer sign-up at the counter"}
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void markSetup("poster");
                    window.print();
                  }}
                  className="btn-primary h-10 px-5 text-sm"
                >
                  <Printer className="h-4 w-4" />
                  <span>{isRtl ? "طباعة" : "Print"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void markSetup("poster");
                    void navigator.clipboard?.writeText(joinUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="btn-secondary h-10 px-4 text-sm"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? (isRtl ? "تم النسخ" : "Copied") : (isRtl ? "نسخ الرابط" : "Copy link")}</span>
                </button>
              </div>
            </div>
            <div className="shrink-0 rounded-2xl bg-white p-2.5 shadow-xs">
              <QrCodeSvg value={joinUrl} size={96} label="Enrollment QR" />
            </div>
          </div>
        </div>

        {/* Right: Live Signature Obsidian Card Preview + Direct Preview Links */}
        <div className="min-w-0 space-y-4 xl:col-span-6">
          <LoyaltyCard
            business={activeBusiness}
            currentStamps={
              serviceMode
                ? Math.max(1, (activeBusiness.gifts?.[0]?.cost ?? 4) - 2)
                : Math.max(1, activeBusiness.stampsRequired - 1)
            }
            rewardsAvailable={0}
            direction={direction}
            locale={locale}
          />

          <div className="flex flex-wrap gap-2.5">
            <Link
              href={`/card/${activeBusiness.slug}?preview=1`}
              className="btn-secondary h-10 flex-1 px-4 text-sm"
            >
              <span>{t.screens.card}</span>
              <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" />
            </Link>
            <Link
              href={`/join/${activeBusiness.slug}`}
              className="btn-secondary h-10 flex-1 px-4 text-sm"
            >
              <span>{t.screens.join}</span>
              <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" />
            </Link>
          </div>
        </div>
      </div>

      <FeatureSwitches />
    </div>
  );
}
