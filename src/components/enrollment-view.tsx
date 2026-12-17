"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { normalizeEgyptPhone } from "@/lib/domain";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { cardPath, saveCardToken } from "@/lib/card-storage";
import { IndustryEmblem } from "./industry-icons";
import { GiftList, MenuList } from "./menu-list";
import type { Business } from "@/lib/types";

interface EnrollmentViewProps {
  business?: Business;
  embedded?: boolean;
  claimToken?: string | null;
}

export function EnrollmentView({
  business: businessProp,
  embedded = false,
  claimToken = null,
}: EnrollmentViewProps) {
  const router = useRouter();
  const state = useAppState();
  const reduced = useReducedMotion();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const t = getCopy(locale);

  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const shopName = locale === "ar" ? business.nameAr : business.name;
  const neighborhood = locale === "ar" ? business.neighborhoodAr : business.neighborhood;
  const rewardTitle = locale === "ar" ? business.rewardTitleAr : business.rewardTitle;

  const serviceMode = business.stampMode === "service";
  const firstGift = business.gifts?.[0];
  const rewardPromise =
    serviceMode && firstGift
      ? locale === "ar"
        ? `اجمع أختام مع كل خدمة، وخد ${firstGift.title} من ${firstGift.cost} ختم`
        : `Collect stamps with every service — ${firstGift.title} from ${firstGift.cost} stamps`
      : t.join.heading.replace("{n}", String(business.stampsRequired)).replace("{reward}", rewardTitle);
  const menuItems = (business.menu ?? []).filter((m) => m.showInMenu);
  // Signed-in owner sees their own unfiltered copy here: respect the menu switch
  const showMenu = menuItems.length > 0 && (business.id !== state.activeBusiness?.id || state.features.menu);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setRecoveryNotice(false);

    if (!embedded && isSupabaseConfigured()) {
      const normalized = normalizeEgyptPhone(phone);
      if (!normalized) {
        setErrorMsg(t.join.invalidPhone);
        return;
      }
      const sb = getBrowserSupabase();
      if (sb) {
        setSubmitting(true);
        try {
          const { data, error } = await sb.rpc("public_enroll_customer", {
            p_slug: business.slug,
            p_phone_e164: normalized,
            p_full_name: fullName.trim().slice(0, 60) || null,
            p_claim_token: claimToken || null,
          });
          if (error || !data) {
            setErrorMsg(
              locale === "ar"
                ? "حصلت مشكلة في الاتصال — اتأكد من النت وجرب تاني"
                : "Connection problem — check your internet and try again",
            );
            setSubmitting(false);
            return;
          }
          if (!data.ok) {
            if (data.code === "EXISTING_NEEDS_RECOVERY") {
              setRecoveryNotice(true);
            } else if (data.code === "RATE_LIMITED") {
              setErrorMsg(
                locale === "ar"
                  ? "في تسجيلات كتير دلوقتي — جرّب كمان شوية، أو امسح الكود اللي على شاشة الكاشير."
                  : "Too many sign-ups right now — try again in a few minutes, or scan the code on the counter screen.",
              );
            } else {
              setErrorMsg(t.join.invalidPhone);
            }
            setSubmitting(false);
            return;
          }
          const qrToken = String(data.qrToken ?? data.qr_token ?? "");
          if (!qrToken) {
            setErrorMsg(t.join.invalidPhone);
            setSubmitting(false);
            return;
          }
          saveCardToken(business.slug, qrToken);
          router.replace(cardPath(business.slug, qrToken));
          return;
        } catch {
          setErrorMsg(t.join.invalidPhone);
          setSubmitting(false);
          return;
        }
      }
    }

    const result = state.enrollCustomerDemo({
      businessId: business.id,
      rawPhone: phone,
      fullName: fullName.slice(0, 60),
    });

    if (!result.ok) {
      if (result.code === "INVALID_PHONE") {
        setErrorMsg(t.join.invalidPhone);
      } else {
        setRecoveryNotice(true);
      }
      return;
    }

    if (!embedded) {
      setSubmitting(true);
      router.push(`/card/${result.businessSlug}`);
    }
  };

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[440px] flex-col justify-center px-4",
        embedded ? "py-2" : "min-h-[calc(100dvh-96px)] py-8",
      )}
    >
      <motion.div
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.gentle}
        style={{
          backgroundColor: "var(--bg-sheet)",
          borderRadius: "var(--radius-sheet)",
          boxShadow: "var(--shadow-sheet)",
        }}
        className="p-7 sm:p-8"
      >
        <div className="flex items-center gap-3.5">
          <div
            style={{
              backgroundColor: "var(--bg-dock)",
              color: "var(--dock-logo-bg)",
            }}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
          >
            <IndustryEmblem category={business.category} className="h-7 w-7" animate />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-[var(--ink)]">{shopName}</h1>
            <p style={{ color: "var(--ink-muted)" }} className="text-sm font-medium">
              {neighborhood}
            </p>
          </div>
        </div>

        {/* Soft Pastel Reward Highlight Pill */}
        <div
          style={{
            backgroundColor: "var(--tile-sky)",
            color: "var(--ink)",
          }}
          className="mt-6 rounded-2xl px-4 py-3.5 text-center text-base font-bold"
        >
          {rewardPromise}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor={`phone-${business.id}`}
              className="mb-2 block text-sm font-bold text-[var(--ink)]"
            >
              {t.join.phoneLabel}
            </label>
            <div className="flex items-stretch gap-2" dir="ltr">
              <span
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--ink-secondary)",
                }}
                className="tnum flex h-14 items-center rounded-[14px] px-4 text-base font-bold"
              >
                +20
              </span>
              <input
                id={`phone-${business.id}`}
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="field-input tnum h-14 w-full px-4 text-base font-medium"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`name-${business.id}`}
              className="mb-2 block text-sm font-bold text-[var(--ink)]"
            >
              {t.join.nameLabel}
            </label>
            <input
              id={`name-${business.id}`}
              type="text"
              autoComplete="name"
              maxLength={60}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="field-input h-14 w-full px-4 text-base font-medium"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              style={{
                backgroundColor: "var(--danger-soft)",
                color: "var(--danger)",
              }}
              className="rounded-2xl px-4 py-3 text-sm font-semibold"
            >
              {errorMsg}
            </p>
          )}

          {recoveryNotice && (
            <p
              role="status"
              style={{
                backgroundColor: "var(--warning-soft)",
                color: "var(--warning)",
              }}
              className="rounded-2xl px-4 py-3 text-sm font-semibold leading-relaxed"
            >
              {t.join.existingNumberNotice}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary mt-2 h-14 w-full text-base">
            <span>{t.join.cta}</span>
            <ArrowRight className="h-5 w-5 rtl:rotate-180" />
          </button>
        </form>

        <p style={{ color: "var(--ink-muted)" }} className="mt-5 text-center text-sm font-medium">
          {t.join.instantNote}
        </p>
      </motion.div>

      {serviceMode && (business.gifts?.length ?? 0) > 0 && (
        <section
          data-testid="join-gifts"
          style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
          className="mt-4 p-6"
        >
          <h2 className="mb-3 text-lg font-bold text-[var(--ink)]">{locale === "ar" ? "الهدايا" : "Gifts"}</h2>
          <GiftList gifts={business.gifts ?? []} balance={null} locale={locale} />
        </section>
      )}

      {showMenu && (
        <section
          data-testid="join-menu"
          style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
          className="mt-4 p-6"
        >
          <h2 className="mb-4 text-lg font-bold text-[var(--ink)]">{locale === "ar" ? "المنيو" : "Menu"}</h2>
          <MenuList services={menuItems} locale={locale} showStamps={serviceMode} />
        </section>
      )}
    </div>
  );
}
