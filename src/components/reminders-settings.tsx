"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, MessageCircle } from "lucide-react";
import { saveShop } from "@/lib/api/shop";
import { saveError } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { renderReminderTemplate } from "@/lib/domain";
import { ShopMark } from "./shop/shop-mark";
import { SaveBar, type SaveResult } from "./shop/save-bar";
import { useDraft } from "@/lib/use-draft";
import { NumberField } from "./number-field";
import { describeAgo } from "@/lib/time-format";
import { WhatsAppReminderButton } from "./whatsapp-reminder-button";
import { LateRegulars } from "./late-regulars";
import { Switch } from "./shop/switch";
import type { Business } from "@/lib/types";

const DEFAULT_MISS_YOU = "We really miss you at {shop}! Your card is waiting for you. Drop by any time.";
const DEFAULT_MISS_YOU_AR = "وحشتنا جدًا في {shop}! كارتك مستنيك، عدّي علينا في أي وقت.";

/** People shown before “show all” */
const SHOWN = 5;

interface RemindersSettingsProps {
  business?: Business;
}

export function RemindersSettings({ business: businessProp }: RemindersSettingsProps) {
  const state = useAppState();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const shopName = isRtl ? business.nameAr : business.name;

  // Customers away longer than the inactivity window who haven't been reminded yet
  const dueRows = useMemo(() => {
    const businessCards = state.cards.filter((c) => c.businessId === business.id);
    const list = state.dueCardIds
      ? state.dueCardIds
          .map((id) => businessCards.find((c) => c.id === id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
      : businessCards
          .filter((c) => c.reminderStatus === "due")
          .sort((a, b) => b.daysSinceLastVisit - a.daysSinceLastVisit);
    return list
      .map((card) => ({ card, customer: state.customers.find((u) => u.id === card.customerId) }))
      .filter((r): r is { card: typeof r.card; customer: NonNullable<typeof r.customer> } => Boolean(r.customer));
  }, [state.cards, state.customers, state.dueCardIds, business.id]);

  const hourLabel = (h: number) => {
    const d = new Date(Date.UTC(2026, 0, 1, h, 0));
    return d.toLocaleTimeString(isRtl ? "ar-EG" : "en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  };

  const canSettings = state.can("edit_settings");
  const canRemind = state.can("send_reminders");
  const [allDue, setAllDue] = useState(false);
  const [showLate, setShowLate] = useState(false);

  const { draft, changed, dirty, set, reset } = useDraft({
    remindersEnabled: business.remindersEnabled,
    smartReminders: business.smartReminders ?? true,
    inactivityDays: business.inactivityDays,
    reminderHour: business.reminderHour ?? 18,
    message: isRtl ? business.reminderMessageAr : business.reminderMessage,
    missYouEnabled: business.missYouEnabled ?? true,
    missYou: isRtl ? business.missYouMessageAr || DEFAULT_MISS_YOU_AR : business.missYouMessage || DEFAULT_MISS_YOU,
  });

  const save = async (): Promise<SaveResult> => {
    if (!draft.message.trim() || (draft.missYouEnabled && !draft.missYou.trim())) return isRtl ? "اكتب الرسالة الأول" : "Write the message first";
    const { message, missYou, ...rest } = changed;
    const patch: Partial<Business> = {
      ...rest,
      ...(message === undefined ? {} : isRtl ? { reminderMessageAr: message.trim() } : { reminderMessage: message.trim() }),
      ...(!missYou?.trim() ? {} : isRtl ? { missYouMessageAr: missYou.trim() } : { missYouMessage: missYou.trim() }),
    };
    const res = await saveShop(patch);
    if (!res.ok) return saveError(res.code, locale);
    state.updateBusiness(business.id, patch);
    reset();
    return true;
  };

  const box: React.CSSProperties = { backgroundColor: "var(--bg-sheet)" };
  const label = "mb-2 block text-base font-bold text-[var(--ink)]";

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{isRtl ? "التنبيهات" : "Reminders"}</h1>

      {canSettings && (
        <div className="space-y-3">
          <div style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-bold text-[var(--ink)]">
                {isRtl ? "فكّر الزبون لما يغيب" : "Remind customers who stay away"}
              </h2>
              <Switch
                on={draft.remindersEnabled}
                testId="reminders-on"
                label={isRtl ? "فكّر الزبون لما يغيب" : "Remind customers who stay away"}
                onClick={() => set({ remindersEnabled: !draft.remindersEnabled })}
              />
            </div>
            <div
              data-testid="reminder-preview"
              style={{ backgroundColor: "var(--dark-card-bg)", color: "var(--dark-card-ink)", opacity: draft.remindersEnabled ? 1 : 0.45 }}
              className="flex items-start gap-3 rounded-2xl p-4"
            >
              <span style={{ backgroundColor: "var(--dock-logo-bg)", color: "var(--dock-logo-ink)" }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <ShopMark business={business} className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-bold">{shopName}</span>
                <span className="mt-0.5 block text-sm leading-relaxed [overflow-wrap:anywhere]">{renderReminderTemplate(draft.message, shopName)}</span>
              </span>
            </div>
          </div>

          <details style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="group" data-testid="more-settings">
            <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-3 px-5 text-base font-bold text-[var(--ink)] [&::-webkit-details-marker]:hidden">
              {isRtl ? "إعدادات أكتر" : "More settings"}
              <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-6 px-5 pb-5 pt-1">
              <div>
                <label htmlFor="reminder-message" className={label}>{isRtl ? "الرسالة" : "Message"}</label>
                <textarea id="reminder-message" rows={3} maxLength={500} dir="auto" value={draft.message} onChange={(e) => set({ message: e.target.value })} style={box} className="field-input w-full px-4 py-3 text-base leading-relaxed" />
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  {isRtl ? <>مكان <bdi dir="ltr">{"{shop}"}</bdi> يظهر اسم المحل</> : "{shop} becomes your shop's name"}
                </p>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[var(--ink)]">{isRtl ? "كل زبون حسب عادته" : "By each customer's routine"}</h3>
                  <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{isRtl ? "بعد 3 زيارات نعرف بييجي كل كام يوم والساعة كام" : "After 3 visits we know how often they come, and when"}</p>
                </div>
                <Switch on={draft.smartReminders} testId="smart-reminders" label={isRtl ? "كل زبون حسب عادته" : "By each customer's routine"} onClick={() => set({ smartReminders: !draft.smartReminders })} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reminder-days" className={label}>
                    {draft.smartReminders ? (isRtl ? "الزبون الجديد: بعد كام يوم" : "New customers: after how many days") : isRtl ? "بعد كام يوم" : "After how many days"}
                  </label>
                  <NumberField live id="reminder-days" min={2} max={180} value={draft.inactivityDays} onCommit={(n) => set({ inactivityDays: n })} style={box} className="field-input tnum h-13 w-full px-4 text-base font-bold" />
                </div>
                <div className="flex flex-col justify-between">
                  <label htmlFor="reminder-hour" className={label}>{isRtl ? "الساعة" : "At"}</label>
                  <select id="reminder-hour" value={draft.reminderHour} onChange={(e) => set({ reminderHour: Number(e.target.value) })} style={box} className="field-input h-13 w-full px-3 text-base font-medium">
                    {Array.from({ length: 15 }, (_, i) => i + 9).map((h) => (
                      <option key={h} value={h}>{hourLabel(h)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[var(--ink)]">{isRtl ? "رسالة «وحشتنا» لو ماجاش" : "“We miss you” if they still don't come"}</h3>
                    <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{isRtl ? "مرة واحدة بس بعد التذكير" : "Only once, after the reminder"}</p>
                  </div>
                  <Switch on={draft.missYouEnabled} testId="miss-you-toggle" label={isRtl ? "رسالة وحشتنا" : "We miss you message"} onClick={() => set({ missYouEnabled: !draft.missYouEnabled })} />
                </div>
                {draft.missYouEnabled && (
                  <textarea data-testid="miss-you-message" aria-label={isRtl ? "نص رسالة وحشتنا" : "We miss you message"} rows={2} maxLength={500} dir="auto" value={draft.missYou} onChange={(e) => set({ missYou: e.target.value })} style={box} className="field-input w-full px-4 py-3 text-base leading-relaxed" />
                )}
              </div>

              <p className="text-sm font-medium text-[var(--ink-muted)]">
                {isRtl ? "التنبيه بيوصل للي مشغّل الإشعارات، ومن 9 الصبح لـ 11 بالليل بس. الباقي ابعتله من القايمة تحت." : "Alerts reach customers who turned them on, only from 9 am to 11 pm. Message the rest from the list below."}
              </p>
            </div>
          </details>

          <SaveBar dirty={dirty} onSave={save} />
        </div>
      )}

      {canRemind && (
        <>
      <div data-testid="due-list">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
          <MessageCircle className="h-5 w-5" />
          <span>{isRtl ? "زباين محتاجين تذكير" : "Customers to remind"}</span>
          <span className="tnum text-sm text-[var(--ink-muted)]">({dueRows.length})</span>
        </h2>
        <div className="divide-y divide-[var(--border)]">
          {dueRows.length === 0 ? (
            <p style={{ color: "var(--ink-muted)" }} className="py-6 text-center text-sm font-medium">
              {isRtl ? "مفيش حد محتاج تذكير دلوقتي" : "Nobody needs a reminder right now"}
            </p>
          ) : (
            (allDue ? dueRows : dueRows.slice(0, SHOWN)).map(({ card, customer }) => {
              const name = isRtl
                ? (customer.fullNameAr ?? customer.fullName ?? customer.phoneDisplay)
                : (customer.fullName ?? customer.phoneDisplay);
              return (
                <div key={card.id} data-testid="due-row" className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate text-base font-bold text-[var(--ink)]">
                      <span className="truncate">{name}</span>
                      <span
                        data-testid="due-stage"
                        data-stage={card.reminderStage ?? 1}
                        style={{
                          backgroundColor: card.reminderStage === 2 ? "var(--tile-lavender)" : "var(--tile-sky)",
                        }}
                        className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]"
                      >
                        {card.reminderStage === 2
                          ? isRtl
                            ? "وحشتنا"
                            : "We miss you"
                          : isRtl
                            ? "تذكير"
                            : "Reminder"}
                      </span>
                    </p>
                    <p style={{ color: "var(--ink-muted)" }} className="text-xs font-medium">
                      {describeAgo(card.lastVisitAt, locale)}
                      {card.reminderLearned &&
                        (isRtl ? " · متأخر عن عادته" : " · late for their routine")}
                    </p>
                  </div>
                  <WhatsAppReminderButton business={business} card={card} customer={customer} />
                </div>
              );
            })
          )}
        </div>
        {dueRows.length > SHOWN && (
          <button type="button" onClick={() => setAllDue(!allDue)} className="mt-1 min-h-11 w-full cursor-pointer text-sm font-bold text-[var(--ink)] underline">
            {allDue ? (isRtl ? "اعرض أقل" : "Show less") : isRtl ? `اعرض الكل (${dueRows.length})` : `Show all (${dueRows.length})`}
          </button>
        )}
      </div>

          <div>
            <button type="button" data-testid="late-open" aria-expanded={showLate} onClick={() => setShowLate(!showLate)} style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }} className="flex min-h-[60px] w-full cursor-pointer items-center justify-between gap-3 px-5 text-base font-bold text-[var(--ink)]">
              {isRtl ? "مين اتأخر عن ميعاده؟" : "Who is late for their usual visit?"}
              <ChevronDown className={`h-5 w-5 transition-transform ${showLate ? "rotate-180" : ""}`} />
            </button>
            {showLate && <div className="mt-4"><LateRegulars business={business} /></div>}
          </div>
        </>
      )}
    </div>
  );
}
