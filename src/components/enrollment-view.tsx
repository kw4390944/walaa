"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Store } from "lucide-react";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";
import { normalizeEgyptPhone } from "@/lib/domain";
import { isSupabaseConfigured } from "@/lib/supabase-live";
import { cardPath, saveCardToken } from "@/lib/card-storage";
import { askForCard, forgetFriendCode, joinShop, rememberAsk, rememberedAsk } from "@/lib/api/join";
import { IndustryEmblem } from "./industry-icons";
import { GiftList, MenuList } from "./menu-list";
import { RecoveryWait } from "./recovery-wait";
import type { Business } from "@/lib/types";

interface EnrollmentViewProps {
  business?: Business;
  embedded?: boolean;
  claimToken?: string | null;
  /** Who sent them the link */
  friend?: { code: string; name: string | null } | null;
}

export function EnrollmentView({
  business: businessProp,
  embedded = false,
  claimToken = null,
  friend = null,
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
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Waiting for the cashier to hand over the old card */
  const [ask, setAsk] = useState<string | null>(null);
  const [closed, setClosed] = useState(business.takesCards === false);

  useEffect(() => {
    if (!embedded) setAsk(rememberedAsk(business.slug));
  }, [embedded, business.slug]);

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

  const openCard = (qrToken: string) => {
    saveCardToken(business.slug, qrToken);
    router.replace(cardPath(business.slug, qrToken));
  };

  const joinError = (code: string) => {
    const ar = locale === "ar";
    if (code === "INVALID_PHONE") return t.join.invalidPhone;
    if (code === "RATE_LIMITED")
      return ar
        ? "في ناس كتير بتسجّل دلوقتي. جرّب كمان شوية، أو صوّر الكود اللي على شاشة الكاشير."
        : "Too many sign-ups right now. Try again in a few minutes, or scan the code on the cashier's screen.";
    if (code === "NETWORK") return ar ? "النت مش واصل. جرّب تاني." : "No connection. Try again.";
    return ar ? "حصلت مشكلة. جرّب تاني." : "Something went wrong. Try again.";
  };

  const askCashier = async (normalized: string, claim: string) => {
    const res = await askForCard(business.slug, normalized, claim);
    if (res.ok) {
      rememberAsk(business.slug, res.data.request);
      setAsk(res.data.request);
    } else if (res.code === "NEEDS_LIVE_CODE") {
      setRecoveryNotice(t.join.existingNumberNotice);
    } else if (res.code === "RATE_LIMITED") {
      setErrorMsg(locale === "ar" ? "جرّبت كذا مرة. استنى شوية وجرّب تاني." : "Too many tries. Wait a little and try again.");
    } else {
      setErrorMsg(joinError(res.code));
    }
  };

  const endAsk = (why: "denied" | "expired" | "cancelled") => {
    rememberAsk(business.slug, null);
    setAsk(null);
    const ar = locale === "ar";
    if (why === "denied") setErrorMsg(ar ? "الكاشير ماوافقش. اتأكد من رقمك." : "The cashier said no. Check your number.");
    if (why === "expired")
      setRecoveryNotice(ar ? "الوقت خلص. صوّر الكود اللي على شاشة الكاشير تاني." : "Time ran out. Scan the code on the cashier's screen again.");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setRecoveryNotice(null);

    if (!embedded && isSupabaseConfigured()) {
      const normalized = normalizeEgyptPhone(phone);
      if (!normalized) {
        setErrorMsg(t.join.invalidPhone);
        return;
      }
      setSubmitting(true);
      const res = await joinShop(business.slug, normalized, fullName.trim().slice(0, 60) || null, claimToken, friend?.code ?? null);
      if (res.ok && res.data.qrToken) {
        forgetFriendCode(business.slug);
        openCard(res.data.qrToken);
        return;
      }
      const code = res.ok ? "FAILED" : res.code;
      if (code === "EXISTING_NEEDS_RECOVERY") {
        if (claimToken && !res.ok && res.data?.canAskCashier) await askCashier(normalized, claimToken);
        else setRecoveryNotice(t.join.existingNumberNotice);
      } else if (code === "SHOP_NOT_ACTIVE" || code === "GIFT_NOT_SET") {
        setClosed(true);
      } else {
        setErrorMsg(joinError(code));
      }
      setSubmitting(false);
      return;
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
        setRecoveryNotice(t.join.existingNumberNotice);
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

        {ask ? (
          <RecoveryWait
            request={ask}
            locale={locale}
            onCard={(token) => {
              rememberAsk(business.slug, null);
              openCard(token);
            }}
            onEnd={endAsk}
          />
        ) : closed ? (
          <div role="status" data-testid="join-closed" className="mt-8 flex flex-col items-center text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink)]">
              <Store className="h-9 w-9" />
            </span>
            <p className="mt-5 text-xl font-extrabold leading-relaxed text-[var(--ink)]">
              {locale === "ar" ? "المحل ده مش بيستقبل كروت جديدة دلوقتي" : "This shop isn't taking new cards right now"}
            </p>
          </div>
        ) : (
          <>
            {friend?.name && (
              <p data-testid="invited-by" className="mt-6 -mb-2 text-center text-lg font-extrabold text-[var(--ink)]">
                {locale === "ar" ? `دعوة من ${friend.name}` : `An invite from ${friend.name}`}
              </p>
            )}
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
                  {recoveryNotice}
                </p>
              )}

              <button type="submit" disabled={submitting} className="btn-primary mt-2 h-14 w-full text-base">
                <span>{t.join.cta}</span>
                <ArrowRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </form>

            <p style={{ color: "var(--ink-muted)" }} className="mt-5 text-center text-sm font-medium">
              {t.join.instantNote}
              <br />
              {locale === "ar" ? "رقمك بيستخدمه المحل ده بس لكارتك" : "Only this shop uses your number, for your card"}
            </p>
          </>
        )}
      </motion.div>

      {!closed && !ask && serviceMode && (business.gifts?.length ?? 0) > 0 && (
        <section
          data-testid="join-gifts"
          style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
          className="mt-4 p-6"
        >
          <h2 className="mb-3 text-lg font-bold text-[var(--ink)]">{locale === "ar" ? "الهدايا" : "Gifts"}</h2>
          <GiftList gifts={business.gifts ?? []} balance={null} locale={locale} />
        </section>
      )}

      {!closed && !ask && showMenu && (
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
