"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ScanLine } from "lucide-react";
import { affordableGifts } from "@/lib/catalog";
import { useAppState } from "@/lib/design-context";
import type { Business, LoyaltyCardRecord } from "@/lib/types";
import { AddToHome } from "./card/add-to-home";
import { AlertsAsk } from "./card/alerts-ask";
import { CardHistory } from "./card/card-history";
import { GiftBurst, GiftFace } from "./card/gift-face";
import { GiftThanks } from "./card/gift-thanks";
import { MyData } from "./card/my-data";
import { ShareCard } from "./card/share-card";
import { ShopInfo } from "./card/shop-info";
import { ShowCode } from "./card/show-code";
import { useAlerts } from "./card/use-alerts";
import { useCardSteps } from "./card/use-card-steps";
import { LoyaltyCard } from "./loyalty-card";
import { GiftList, MenuList } from "./menu-list";
import { QrCodeSvg } from "./qr-code";

const PANEL = { backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" };

/** Names of the gifts this customer can take right now */
function giftNames(business: Business, card: LoyaltyCardRecord, ar: boolean): string[] {
  if (business.stampMode === "service") {
    return affordableGifts(business.gifts, card.currentStamps).map((g) => g.title);
  }
  if (card.rewardsAvailable < 1) return [];
  const shopGift = ar ? business.rewardTitleAr : business.rewardTitle;
  const names = (card.rewards ?? []).map((r) => (ar ? r.titleAr : r.title) || shopGift);
  while (names.length < card.rewardsAvailable) names.push(shopGift);
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n));
}

/** Everything a customer sees on their card page. Without a card, the owner's preview. */
export function CustomerCardView({
  slug,
  business,
  card,
  bannerMessage = null,
  bannerTone = "success",
  onChanged,
}: {
  slug: string;
  business: Business;
  card: LoyaltyCardRecord | null;
  bannerMessage?: string | null;
  bannerTone?: "success" | "warning";
  /** The customer changed something themselves: load the card again */
  onChanged?: () => Promise<void>;
}) {
  const { features } = useAppState();

  return (
    <div style={{ paddingBottom: card ? "calc(var(--safe-bottom) + 7rem)" : "1.5rem" }}
      className="mx-auto w-full max-w-[440px] px-4 pt-4">
      {bannerMessage && (
        <div
          role="status"
          style={
            bannerTone === "warning"
              ? { backgroundColor: "var(--warning-soft)", color: "var(--warning)" }
              : { backgroundColor: "var(--positive-soft)", color: "var(--positive)" }
          }
          className="mb-4 rounded-2xl px-4 py-3 text-center text-[15px] font-bold leading-relaxed"
        >
          {bannerMessage}
        </div>
      )}
      {card ? (
        <LiveCard slug={slug} business={business} card={card} quiet={Boolean(bannerMessage)} onChanged={onChanged} />
      ) : (
        <OwnerPreview business={business} />
      )}
      {/* The owner's own copy ignores the menu switch; what customers get is already filtered */}
      {!card && features.menu && (business.menu ?? []).some((m) => m.showInMenu) && <ShopMenu business={business} />}
    </div>
  );
}

function LiveCard({
  slug,
  business,
  card,
  quiet,
  onChanged,
}: {
  slug: string;
  business: Business;
  card: LoyaltyCardRecord;
  /** A message above already says what to do */
  quiet: boolean;
  onChanged?: () => Promise<void>;
}) {
  const { locale, direction } = useAppState();
  const ar = locale === "ar";
  const reduced = useReducedMotion();
  const step = useCardSteps(card, business);
  const alerts = useAlerts(card, locale);
  const [showing, setShowing] = useState(false);
  const gifts = useMemo(() => giftNames(business, card, ar), [business, card, ar]);
  const serviceMode = business.stampMode === "service";

  // The cashier did their part: back to the card, to see it happen
  const count = `${card.currentStamps}|${card.rewardsAvailable}|${card.totalRewardsRedeemed}|${card.totalVisits}`;
  useEffect(() => setShowing(false), [count]);
  const landed = step.from !== undefined;
  useEffect(() => {
    if (landed || step.celebrate) window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [landed, step, reduced]);

  return (
    <>
      <GiftThanks business={business} card={card} locale={locale} />

      <div className="relative" style={{ perspective: "1200px" }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step.ready ? "gift" : "stamps"}
            data-testid="card-side"
            initial={reduced ? { opacity: 0 } : { rotateY: 90 }}
            animate={reduced ? { opacity: 1 } : { rotateY: 0 }}
            exit={reduced ? { opacity: 0 } : { rotateY: -90 }}
            transition={{ duration: 0.24, ease: "easeInOut" }}
          >
            {step.ready ? (
              <GiftFace business={business} step={step} gifts={gifts} locale={locale} onShow={() => setShowing(true)} />
            ) : (
              <LoyaltyCard
                business={step.required === business.stampsRequired ? business : { ...business, stampsRequired: step.required }}
                currentStamps={step.stamps}
                rewardsAvailable={0}
                direction={direction}
                locale={locale}
                newFrom={step.from}
              />
            )}
          </motion.div>
        </AnimatePresence>
        {step.celebrate && <GiftBurst key={count} />}
      </div>
      <p role="status" className="sr-only">
        {step.celebrate ? (ar ? "هديتك جاهزة" : "Your gift is ready") : landed ? (ar ? "ختمك وصل" : "Stamp added") : ""}
      </p>

      {card.pending && !quiet && (
        <p
          data-testid="card-waiting"
          style={{ backgroundColor: "var(--warning-soft)", color: "var(--warning)" }}
          className="mt-4 rounded-2xl px-4 py-3 text-center text-[15px] font-bold leading-relaxed"
        >
          {ar ? "كارتك مستني أول ختم. ورّي الكود للكاشير." : "Your card is waiting for its first stamp. Show the code to the cashier."}
        </p>
      )}

      {/* Pointless while a gift is waiting: it comes with the next card */}
      {!step.ready && <AlertsAsk alerts={alerts} locale={locale} />}

      {/* Stamps per service: every gift and how close this customer is */}
      {serviceMode && (business.gifts?.length ?? 0) > 0 && (
        <section data-testid="card-gifts" style={PANEL} className="mt-4 p-5">
          <h2 className="mb-3 text-lg font-bold text-[var(--ink)]">{ar ? "الهدايا" : "Gifts"}</h2>
          <GiftList gifts={business.gifts ?? []} balance={card.currentStamps} locale={locale} />
          <p className="mt-3 text-sm font-medium text-[var(--ink-muted)]">
            {ar ? "قول للكاشير عايز أنهي هدية، وأختامها تتخصم من رصيدك." : "Tell the cashier which gift you want; its stamps come off your balance."}
          </p>
        </section>
      )}

      <ShopInfo business={business} locale={locale} />
      <ShareCard business={business} card={card} locale={locale} />
      <CardHistory card={card} locale={locale} />
      {(business.menu ?? []).some((m) => m.showInMenu) && <ShopMenu business={business} />}
      <AddToHome locale={locale} />
      <MyData slug={slug} card={card} alerts={alerts} locale={locale} onChanged={onChanged} />

      {/* Always in reach. The gift side has its own button for the same code. */}
      {!step.ready && (
        <>
          <div
            style={{
              paddingBottom: "calc(var(--safe-bottom) + 0.75rem)",
              background: "linear-gradient(to top, var(--bg-stage) 65%, transparent)",
            }}
            className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pt-6"
          >
            <button
              type="button"
              data-testid="show-code-button"
              onClick={() => setShowing(true)}
              className="btn-primary pointer-events-auto mx-auto flex h-14 w-full max-w-[408px] text-lg shadow-lg"
            >
              <ScanLine className="h-5 w-5" />
              <span>{ar ? "ورّيه للكاشير" : "Show it to the cashier"}</span>
            </button>
          </div>
        </>
      )}
      {showing && (
        <ShowCode
          code={card.stampCode}
          gift={gifts.length ? (serviceMode ? gifts.slice(-3).join(ar ? " أو " : " or ") : gifts.join(ar ? "، " : ", ")) : null}
          locale={locale}
          onClose={() => setShowing(false)}
        />
      )}
    </>
  );
}

function ShopMenu({ business }: { business: Business }) {
  const { locale } = useAppState();
  return (
    <section data-testid="card-menu" style={PANEL} className="mt-4 p-5">
      <h2 className="mb-4 text-lg font-bold text-[var(--ink)]">{locale === "ar" ? "المنيو" : "Menu"}</h2>
      <MenuList services={business.menu ?? []} locale={locale} showStamps={business.stampMode === "service"} />
    </section>
  );
}

function OwnerPreview({ business }: { business: Business }) {
  const { locale, direction } = useAppState();
  const ar = locale === "ar";
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://tany-eg.vercel.app";
  return (
    <>
      <div
        style={{ backgroundColor: "var(--tile-sky)" }}
        className="mb-4 flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-[var(--ink)]"
      >
        <span>{ar ? "ده شكل كارت زباينك" : "This is your customers' card"}</span>
        <Link href="/dashboard/program" className="inline-flex shrink-0 items-center gap-1 underline">
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span>{ar ? "رجوع" : "Back"}</span>
        </Link>
      </div>
      <LoyaltyCard
        business={business}
        currentStamps={Math.max(1, business.stampsRequired - 1)}
        rewardsAvailable={0}
        direction={direction}
        locale={locale}
      />
      <div style={PANEL} className="mt-4 flex flex-col items-center p-6 text-center">
        <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5">
          <QrCodeSvg
            value={`${origin}/join/${business.slug}`}
            size={168}
            label={`QR for ${business.name}`}
          />
        </div>
        <p className="mt-4 text-base font-bold text-[var(--ink)]">
          {ar ? "صوّر الكود عشان تجرّب التسجيل" : "Scan to try signing up"}
        </p>
      </div>
    </>
  );
}
