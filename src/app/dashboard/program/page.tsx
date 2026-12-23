"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ImagePlus, Minus, Plus, Printer } from "lucide-react";
import { getShopInfo, markSetup, saveShop, type ShopPatch } from "@/lib/api/shop";
import { useAppState } from "@/lib/design-context";
import { stampWord, saveError } from "@/lib/counter-text";
import { logoFrom } from "@/lib/catalog";
import { logoFromFile } from "@/lib/logo-file";
import { giftPatch, WEEKDAYS } from "@/lib/shop-form";
import { useDraft } from "@/lib/use-draft";
import { LoyaltyCard } from "@/components/loyalty-card";
import { Sheet } from "@/components/counter/sheet";
import { SaveBar, type SaveResult } from "@/components/shop/save-bar";
import { ShopMark } from "@/components/shop/shop-mark";
import { Switch } from "@/components/shop/switch";

interface CardForm {
  stamps: number;
  gift: string;
  logoUrl: string | null;
  firstStampGift: boolean;
  referral: boolean;
  doubleDay: number | null;
}

const TILE: React.CSSProperties = { backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" };

/** «الكارت»: stamps, gift, logo and what the card adds. Nothing changes for customers before «احفظ». */
export default function CardSettingsPage() {
  const { activeBusiness, updateBusiness, direction, locale, isLiveSupabase } = useAppState();
  const ar = locale === "ar";
  const serviceMode = activeBusiness.stampMode === "service";
  const savedGift = ar ? activeBusiness.rewardTitleAr : activeBusiness.rewardTitle;

  const [extras, setExtras] = useState<Pick<CardForm, "logoUrl" | "firstStampGift" | "referral" | "doubleDay"> | null>(
    isLiveSupabase ? null : { logoUrl: null, firstStampGift: false, referral: false, doubleDay: null },
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const load = () => {
    setLoadFailed(false);
    void getShopInfo().then((res) => {
      if (!res.ok) return setLoadFailed(res.code !== "DEMO");
      const d = res.data;
      setExtras({
        logoUrl: logoFrom(d.logoUrl),
        firstStampGift: d.firstStampGift === true,
        referral: d.referralEnabled === true,
        doubleDay: d.doubleStampDay ?? null,
      });
    });
  };
  useEffect(load, []);

  const saved: CardForm = {
    stamps: activeBusiness.stampsRequired,
    gift: savedGift,
    ...(extras ?? { logoUrl: null, firstStampGift: false, referral: false, doubleDay: null }),
  };
  const { draft, changed, dirty, set, reset } = useDraft(saved);
  const [openCards, setOpenCards] = useState<{ count: number; before: number; after: number } | null>(null);
  const [logoWrong, setLogoWrong] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const write = async (): Promise<SaveResult> => {
    const gift = changed.gift === undefined ? {} : giftPatch(changed.gift, locale, activeBusiness);
    const shop = { ...(changed.stamps === undefined ? {} : { stampsRequired: changed.stamps }), ...gift };
    const patch: ShopPatch = {
      ...shop,
      ...("logoUrl" in changed ? { logoUrl: changed.logoUrl } : {}),
      ...("doubleDay" in changed ? { doubleStampDay: changed.doubleDay } : {}),
      ...(changed.firstStampGift === undefined ? {} : { firstStampGift: changed.firstStampGift }),
      ...(changed.referral === undefined ? {} : { referralEnabled: changed.referral }),
    };
    const res = await saveShop(patch);
    if (!res.ok) return saveError(res.code, locale);
    updateBusiness(activeBusiness.id, shop);
    if (extras) setExtras({ logoUrl: draft.logoUrl, firstStampGift: draft.firstStampGift, referral: draft.referral, doubleDay: draft.doubleDay });
    reset();
    void markSetup("gift");
    return true;
  };

  const save = async (): Promise<SaveResult> => {
    if (!serviceMode && !draft.gift.trim()) return ar ? "اكتب الهدية الأول" : "Write the gift first";
    if (changed.stamps !== undefined && isLiveSupabase) {
      // Asked now, not when the page opened: customers keep getting stamps meanwhile
      const res = await getShopInfo();
      if (!res.ok) return saveError(res.code, locale);
      if ((res.data.openCards ?? 0) > 0) {
        setOpenCards({ count: res.data.openCards ?? 0, before: saved.stamps, after: draft.stamps });
        return null;
      }
    }
    return write();
  };

  const preview = {
    ...activeBusiness,
    stampsRequired: draft.stamps,
    rewardTitle: draft.gift,
    rewardTitleAr: draft.gift,
    logoUrl: draft.logoUrl,
    doubleStampDay: draft.doubleDay,
  };
  const step = (by: number) => set({ stamps: Math.min(12, Math.max(2, draft.stamps + by)) });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "الكارت" : "Card"}</h1>
        <Link href="/dashboard/poster" className="btn-secondary h-11 px-4 text-sm" data-testid="to-poster">
          <Printer className="h-4 w-4" />
          <span>{ar ? "البوستر" : "Poster"}</span>
        </Link>
      </div>

      <div className="grid gap-6 xl:grid-cols-12 xl:items-start xl:gap-8">
        <div className="min-w-0 space-y-3 xl:order-2 xl:col-span-6 xl:sticky xl:top-6">
          <LoyaltyCard
            business={preview}
            currentStamps={serviceMode ? Math.max(1, (activeBusiness.gifts?.[0]?.cost ?? 4) - 2) : Math.max(1, draft.stamps - 1)}
            rewardsAvailable={0}
            direction={direction}
            locale={locale}
          />
          <div className="flex gap-2.5">
            <Link href={`/card/${activeBusiness.slug}?preview=1`} className="btn-secondary h-11 min-w-0 flex-1 px-3 text-sm">
              <span className="truncate">{ar ? "كارت الزبون" : "Customer's card"}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0 rtl:-scale-x-100" />
            </Link>
            <Link href={`/join/${activeBusiness.slug}`} className="btn-secondary h-11 min-w-0 flex-1 px-3 text-sm">
              <span className="truncate">{ar ? "صفحة التسجيل" : "Sign-up page"}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0 rtl:-scale-x-100" />
            </Link>
          </div>
        </div>

        <div className="min-w-0 space-y-4 xl:col-span-6">
          {serviceMode ? (
            <Link href="/dashboard/menu" style={TILE} className="flex items-center justify-between gap-3 p-5 text-base font-bold text-[var(--ink)]">
              <span>{ar ? "الأختام والهدايا من المنيو" : "Stamps and gifts are on the menu page"}</span>
              <ArrowUpRight className="h-5 w-5 shrink-0 rtl:-scale-x-100" />
            </Link>
          ) : (
            <div style={TILE} className="space-y-5 p-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <p id="stamps-label" className="text-base font-bold text-[var(--ink)]">{ar ? "عدد الأختام" : "Stamps"}</p>
                  <div role="group" aria-labelledby="stamps-label" className="flex items-center gap-1">
                    <button type="button" data-testid="stamps-less" aria-label={ar ? "أقل" : "Fewer"} disabled={draft.stamps <= 2} onClick={() => step(-1)} style={{ backgroundColor: "var(--bg-sheet)" }} className="btn-secondary h-12 w-12 disabled:opacity-40">
                      <Minus className="h-5 w-5" />
                    </button>
                    <output data-testid="stamps-count" className="tnum w-12 text-center text-2xl font-extrabold text-[var(--ink)]">{draft.stamps}</output>
                    <button type="button" data-testid="stamps-more" aria-label={ar ? "أكتر" : "More"} disabled={draft.stamps >= 12} onClick={() => step(1)} style={{ backgroundColor: "var(--bg-sheet)" }} className="btn-secondary h-12 w-12 disabled:opacity-40">
                      <Plus className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>
              <div>
                <label htmlFor="reward-title" className="mb-2 block text-base font-bold text-[var(--ink)]">{ar ? "الهدية" : "Gift"}</label>
                <input
                  id="reward-title"
                  type="text"
                  maxLength={50}
                  value={draft.gift}
                  placeholder={ar ? "مثلًا: حلاقة مجانية" : "For example: a free haircut"}
                  onChange={(e) => set({ gift: e.target.value })}
                  style={{ backgroundColor: "var(--bg-sheet)" }}
                  className="field-input h-13 w-full px-4 text-base font-medium"
                />
                {changed.gift !== undefined && savedGift && (
                  <p data-testid="gift-note" className="mt-2 text-sm font-medium text-[var(--ink-muted)]">
                    {ar ? `اللي كسب «${savedGift}» قبل كده هياخدها زي ما هي` : `Anyone who already earned “${savedGift}” still gets it`}
                  </p>
                )}
              </div>
            </div>
          )}

          {!extras && !loadFailed && <div aria-hidden style={TILE} className="h-64 animate-pulse" />}
          {loadFailed && (
            <div style={TILE} className="flex items-center justify-between gap-3 p-5">
              <p role="alert" className="text-base font-bold text-[var(--ink)]">{ar ? "باقي الإعدادات ماجاتش" : "The other settings didn't load"}</p>
              <button type="button" onClick={load} className="btn-primary h-11 shrink-0 px-5 text-sm">{ar ? "جرّب تاني" : "Try again"}</button>
            </div>
          )}

          {extras && (
            <>
              <div style={TILE} className="p-5" data-testid="logo-box">
                <div className="flex items-center gap-4">
                  <span style={{ backgroundColor: "var(--bg-dock)", color: "#ffc629" }} className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl">
                    <ShopMark business={{ category: activeBusiness.category, logoUrl: draft.logoUrl }} className="h-8 w-8" />
                  </span>
                  <p className="min-w-0 flex-1 text-base font-bold text-[var(--ink)]">{ar ? "لوجو المحل" : "Shop logo"}</p>
                  <button type="button" onClick={() => fileRef.current?.click()} style={{ backgroundColor: "var(--bg-sheet)" }} className="btn-secondary h-11 shrink-0 px-4 text-sm">
                    <ImagePlus className="h-4 w-4 max-[359px]:hidden" />
                    <span>{draft.logoUrl ? (ar ? "غيّره" : "Change") : ar ? "ارفع صورة" : "Upload"}</span>
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    data-testid="logo-file"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const logo = await logoFromFile(file);
                      setLogoWrong(!logo);
                      if (logo) set({ logoUrl: logo });
                    }}
                  />
                </div>
                {draft.logoUrl && (
                  <button type="button" data-testid="logo-remove" onClick={() => set({ logoUrl: null })} className="mt-2 min-h-11 cursor-pointer text-sm font-bold text-[var(--ink)] underline">
                    {ar ? "شيل اللوجو" : "Remove the logo"}
                  </button>
                )}
                {logoWrong && (
                  <p role="alert" className="mt-2 text-sm font-bold text-[var(--danger)]">
                    {ar ? "الصورة دي ماتفتحتش. جرّب صورة تانية." : "That picture didn't open. Try another one."}
                  </p>
                )}
              </div>

              <div style={TILE} className="divide-y divide-[var(--border)] px-5">
                {!serviceMode && (
                  <div className="py-4">
                    <Row
                      title={ar ? "يوم الختمين" : "Two-stamp day"}
                      text={ar ? "كل زيارة في اليوم ده بختمين" : "Every visit on that day gives two stamps"}
                      on={draft.doubleDay !== null}
                      testId="double-day"
                      onClick={() => set({ doubleDay: draft.doubleDay === null ? (saved.doubleDay ?? 2) : null })}
                    />
                    {draft.doubleDay !== null && (
                      <div role="radiogroup" aria-label={ar ? "اليوم" : "Day"} className="mt-3 flex flex-wrap gap-2">
                        {/* The week starts on Saturday here */}
                        {[6, 0, 1, 2, 3, 4, 5].map((d) => {
                          const on = draft.doubleDay === d;
                          return (
                            <button
                              key={d}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              data-testid={`day-${d}`}
                              onClick={() => set({ doubleDay: d })}
                              style={on ? { backgroundColor: "#ffc629", color: "#2a1140" } : { backgroundColor: "var(--bg-sheet)", color: "var(--ink)" }}
                              className="h-11 cursor-pointer rounded-full px-4 text-sm font-bold"
                            >
                              {WEEKDAYS[locale][d]}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                <div className="py-4">
                  <Row
                    title={ar ? "أول ختم هدية" : "First stamp is a gift"}
                    text={ar ? "كل كارت جديد يبدأ بختم" : "Every new card starts with one stamp"}
                    on={draft.firstStampGift}
                    testId="first-stamp-gift"
                    onClick={() => set({ firstStampGift: !draft.firstStampGift })}
                  />
                </div>
                <div className="py-4">
                  <Row
                    title={ar ? "هات صاحبك" : "Bring a friend"}
                    text={ar ? "الزبون ياخد ختم لما صاحبه ياخد أول ختم" : "A customer gets a stamp when their friend gets a first one"}
                    on={draft.referral}
                    testId="referral"
                    onClick={() => set({ referral: !draft.referral })}
                  />
                </div>
              </div>
            </>
          )}

          <SaveBar dirty={dirty} onSave={save} />
        </div>
      </div>

      {openCards !== null && (
        <OpenCardsSheet
          {...openCards}
          ar={ar}
          onClose={() => setOpenCards(null)}
          onSave={write}
        />
      )}
    </div>
  );
}

function Row({ title, text, on, testId, onClick }: { title: string; text: string; on: boolean; testId: string; onClick: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-base font-bold text-[var(--ink)]">{title}</p>
        <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{text}</p>
      </div>
      <Switch on={on} label={title} testId={testId} onClick={onClick} />
    </div>
  );
}

/** Before the number of stamps changes: how many customers are in the middle of a card, and what happens to them. */
function OpenCardsSheet({ count, before, after, ar, onClose, onSave }: { count: number; before: number; after: number; ar: boolean; onClose: () => void; onSave: () => Promise<SaveResult> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const locale = ar ? "ar" : "en";
  const people = !ar ? `${count} customer${count === 1 ? " has" : "s have"} an open card` : count === 1 ? "زبون واحد معاه كارت مفتوح" : count === 2 ? "زبونين معاهم كارت مفتوح" : count <= 10 ? `${count} زباين معاهم كارت مفتوح` : `${count} زبون معاهم كارت مفتوح`;
  const row = "flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-subtle)] px-4 py-3.5 text-base font-bold text-[var(--ink)]";
  return (
    <Sheet title={people} closeLabel={ar ? "إغلاق" : "Close"} onClose={onClose} testId="open-cards">
      <div className="space-y-2.5">
        <p className={row}>
          <span>{ar ? "الكارت المفتوح يكمّل بـ" : "Open cards finish with"}</span>
          <span className="shrink-0">{stampWord(before, locale)}</span>
        </p>
        <p className={row}>
          <span>{ar ? "الكارت الجديد بـ" : "New cards need"}</span>
          <span className="shrink-0">{stampWord(after, locale)}</span>
        </p>
        {error && <p role="alert" className="text-sm font-bold text-[var(--danger)]">{error}</p>}
        <button
          type="button"
          data-testid="open-cards-save"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await onSave();
            setBusy(false);
            if (res !== true) return setError(res);
            setDone(true);
            window.setTimeout(onClose, 900);
          }}
          className="btn-primary !mt-5 h-13 w-full text-base"
        >
          <span role="status">{done ? (ar ? "اتحفظ" : "Saved") : ar ? "احفظ" : "Save"}</span>
        </button>
      </div>
    </Sheet>
  );
}
