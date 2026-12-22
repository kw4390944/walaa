"use client";

import React, { useMemo, useState } from "react";
import { Check, MessageCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { getCopy } from "@/lib/i18n";
import { useAppState } from "@/lib/design-context";
import { renderReminderTemplate } from "@/lib/domain";
import { IndustryEmblem } from "./industry-icons";
import { NumberField } from "./number-field";
import { WhatsAppReminderButton } from "./whatsapp-reminder-button";
import { ActivityLog } from "./activity-log";
import { LateRegulars } from "./late-regulars";
import type { Business } from "@/lib/types";

const DEFAULT_MISS_YOU = "We really miss you at {shop}! Your card is waiting for you. Drop by any time.";
const DEFAULT_MISS_YOU_AR = "وحشتنا جدًا في {shop}! بطاقتك مستنياك، عدّي علينا في أي وقت.";

function Toggle({ on, onClick, testId, label }: { on: boolean; onClick: () => void; testId?: string; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      onClick={onClick}
      style={{ backgroundColor: on ? "var(--bg-dock)" : "var(--border-strong)" }}
      className="relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors"
    >
      <span
        className={cn(
          "block h-6 w-6 rounded-full bg-white transition-transform duration-150",
          on ? "translate-x-6 rtl:-translate-x-6" : "translate-x-0",
        )}
      />
    </button>
  );
}

interface RemindersSettingsProps {
  business?: Business;
}

export function RemindersSettings({ business: businessProp }: RemindersSettingsProps) {
  const state = useAppState();
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const isRtl = locale === "ar";
  const t = getCopy(locale);

  const [savedFlag, setSavedFlag] = useState(false);

  const shopName = isRtl ? business.nameAr : business.name;

  // Clients away longer than the inactivity window who haven't been reminded yet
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

  const smart = business.smartReminders ?? true;
  const missYouOn = business.missYouEnabled ?? true;
  const missYouText = isRtl
    ? business.missYouMessageAr || DEFAULT_MISS_YOU_AR
    : business.missYouMessage || DEFAULT_MISS_YOU;

  const previewBody = isRtl
    ? renderReminderTemplate(business.reminderMessageAr, business.nameAr)
    : renderReminderTemplate(business.reminderMessage, business.name);
  const previewMissYou = renderReminderTemplate(missYouText, shopName);

  const canSettings = state.can("edit_settings");
  const canRemind = state.can("send_reminders");
  const canReports = state.can("view_reports");

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{t.reminders.title}</h1>

      {!state.features.reminders ? (
        <p
          data-testid="reminders-locked"
          className="max-w-2xl rounded-2xl bg-[var(--bg-subtle)] px-5 py-4 text-sm font-medium text-[var(--ink-secondary)]"
        >
          {isRtl
            ? "التذكيرات مش ضمن باقتك الحالية. كلّمنا لو عايز تضيفها."
            : "Reminders aren't in your current plan. Contact us to add them."}
        </p>
      ) : (
      <div className="grid gap-7 xl:grid-cols-12 xl:items-start">
        {/* Left: Ultra-Simple Reminder Controls (No Industry Preset Clutter) */}
        {canSettings && (
        <div className="min-w-0 space-y-5 xl:col-span-7">
          {/* Master Enable Switch */}
          <div
            style={{
              backgroundColor: "var(--tile-sky)",
              borderRadius: "var(--radius-tile)",
            }}
            className="flex items-center justify-between gap-4 p-5"
          >
            <div>
              <h2 className="text-lg font-bold text-[var(--ink)]">
                {t.reminders.enableInactivity}
              </h2>
              <p style={{ color: "var(--ink-secondary)" }} className="mt-0.5 text-sm font-semibold">
                {smart ? (
                  isRtl ? "كل عميل حسب عادته" : "Each client by their own routine"
                ) : (
                  <>
                    {t.reminders.afterDays}{" "}
                    <span className="tnum font-extrabold">{business.inactivityDays}</span>{" "}
                    {t.reminders.daysUnit}
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={business.remindersEnabled}
              onClick={() =>
                state.updateBusiness(business.id, {
                  remindersEnabled: !business.remindersEnabled,
                })
              }
              style={{
                backgroundColor: business.remindersEnabled
                  ? "var(--bg-dock)"
                  : "var(--border-strong)",
              }}
              className="relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors"
            >
              <span
                className={cn(
                  "block h-6 w-6 rounded-full bg-white transition-transform duration-150",
                  business.remindersEnabled
                    ? "translate-x-6 rtl:-translate-x-6"
                    : "translate-x-0",
                )}
              />
            </button>
          </div>

          {/* Smart timing: learned per client */}
          <div
            data-testid="smart-card"
            style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
            className="p-5"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[var(--ink)]">
                {isRtl ? "توقيت ذكي لكل عميل" : "Smart timing for each client"}
              </h2>
              <Toggle
                on={smart}
                testId="smart-reminders"
                label={isRtl ? "توقيت ذكي" : "Smart timing"}
                onClick={() => state.updateBusiness(business.id, { smartReminders: !smart })}
              />
            </div>
            <p style={{ color: "var(--ink-secondary)" }} className="mt-2 text-sm font-medium leading-relaxed">
              {smart
                ? isRtl
                  ? "بعد ٣ زيارات بنتعلم كل كام يوم العميل بييجي وفي أي ساعة. لو اتأخر عن عادته (مثلًا بييجي كل ٧ أيام ← بنفكّره يوم ٩) بيوصله التذكير في نفس الساعة اللي بييجي فيها."
                  : "After 3 visits we learn how often each client comes and at what time. When they're late for their routine (e.g. every 7 days → reminded on day 9), the reminder arrives at the hour they usually come."
                : isRtl
                  ? "مقفول: كل العملاء بيتفكّروا بعد نفس عدد الأيام وفي نفس الساعة."
                  : "Off: every client is reminded after the same number of days, at the same hour."}
            </p>
            <p style={{ color: "var(--ink-muted)" }} className="mt-2 text-xs font-medium">
              {isRtl
                ? "تذكير واحد لحد ما يرجع. مفيش رسايل قبل ٩ الصبح ولا بعد ١١ بالليل."
                : "One reminder until they come back. Nothing is sent before 9 AM or after 11 PM."}
            </p>
          </div>

          {/* Days Input */}
          <div>
            <label
              htmlFor={`inactivity-${business.id}`}
              className="mb-2 block text-sm font-bold text-[var(--ink)]"
            >
              {smart
                ? isRtl
                  ? "العملاء الجداد: فكّرهم بعد (أيام)"
                  : "New clients: remind after (days)"
                : `${t.reminders.afterDays} (${t.reminders.daysUnit})`}
            </label>
            <NumberField
              id={`inactivity-${business.id}`}
              min={2}
              max={180}
              value={business.inactivityDays}
              onCommit={(n) => state.updateBusiness(business.id, { inactivityDays: n })}
              className="field-input tnum h-13 w-full max-w-[200px] px-4 text-base font-bold"
            />
          </div>

          {/* Send time for automatic reminders (Cairo time) */}
          <div>
            <label htmlFor={`hour-${business.id}`} className="mb-2 block text-sm font-bold text-[var(--ink)]">
              {smart
                ? isRtl
                  ? "ميعاد التنبيهات للعملاء الجداد"
                  : "Send time for new clients"
                : isRtl
                  ? "ميعاد إرسال التنبيهات التلقائية"
                  : "Send automatic reminders at"}
            </label>
            <select
              id={`hour-${business.id}`}
              value={business.reminderHour ?? 18}
              onChange={(e) => state.updateBusiness(business.id, { reminderHour: Number(e.target.value) })}
              className="field-input h-13 w-full px-4 text-base font-medium"
            >
              {Array.from({ length: 15 }, (_, i) => i + 9).map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
            <p style={{ color: "var(--ink-muted)" }} className="mt-1.5 text-xs font-medium">
              {isRtl
                ? "بتوصل كإشعار للعملاء اللي فعّلوا التنبيهات. الباقيين تقدر تفكّرهم على واتساب من القايمة."
                : "Sent as a phone notification to clients who turned alerts on. Remind the rest on WhatsApp from the list."}
            </p>
          </div>

          {/* Single Clean Reminder Message Field (Matches Active Language) */}
          <div>
            <label
              htmlFor={`msg-${business.id}`}
              className="mb-2 block text-sm font-bold text-[var(--ink)]"
            >
              {isRtl ? "نص رسالة التذكير" : "Reminder message"}
            </label>
            <textarea
              id={`msg-${business.id}`}
              rows={3}
              dir={isRtl ? "rtl" : "ltr"}
              value={isRtl ? business.reminderMessageAr : business.reminderMessage}
              onChange={(e) =>
                state.updateBusiness(
                  business.id,
                  isRtl
                    ? { reminderMessageAr: e.target.value }
                    : { reminderMessage: e.target.value },
                )
              }
              className={cn(
                "field-input w-full px-4 py-3 text-base leading-relaxed",
                isRtl ? "text-right" : "text-left",
              )}
            />
          </div>

          {/* One "we miss you" after the reminder */}
          <div
            data-testid="miss-you-card"
            style={{ backgroundColor: "var(--tile-lavender)", borderRadius: "var(--radius-tile)" }}
            className="space-y-3 p-5"
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[var(--ink)]">
                  {isRtl ? "رسالة «وحشتنا» لو ماجاش" : "“We miss you” if they still don't come"}
                </h2>
                <p style={{ color: "var(--ink-secondary)" }} className="mt-0.5 text-sm font-medium">
                  {isRtl
                    ? "مرة واحدة بعد التذكير بدورة كمان، وبعدها بنسكت لحد ما يرجع."
                    : "Once, one more cycle after the reminder. Then we stay quiet until they come back."}
                </p>
              </div>
              <Toggle
                on={missYouOn}
                testId="miss-you-toggle"
                label={isRtl ? "رسالة وحشتنا" : "We miss you message"}
                onClick={() => state.updateBusiness(business.id, { missYouEnabled: !missYouOn })}
              />
            </div>
            {missYouOn && (
              <textarea
                data-testid="miss-you-message"
                aria-label={isRtl ? "نص رسالة وحشتنا" : "We miss you message"}
                rows={2}
                dir={isRtl ? "rtl" : "ltr"}
                value={missYouText}
                onChange={(e) =>
                  state.updateBusiness(
                    business.id,
                    isRtl ? { missYouMessageAr: e.target.value } : { missYouMessage: e.target.value },
                  )
                }
                className={cn(
                  "field-input w-full px-4 py-3 text-base leading-relaxed",
                  isRtl ? "text-right" : "text-left",
                )}
              />
            )}
          </div>

          {/* Reward Unlocked Automatic Push Card */}
          <div
            style={{ backgroundColor: "var(--tile-mint)", borderRadius: "18px" }}
            className="flex items-center justify-between gap-3 p-4"
          >
            <span className="text-sm font-bold text-[var(--ink)]">{t.reminders.rewardPush}</span>
            <span
              style={{ backgroundColor: "var(--bg-sheet)", color: "var(--positive)" }}
              className="rounded-full px-3 py-1 text-xs font-bold"
            >
              {t.reminders.alwaysOn}
            </span>
          </div>

          <button
            type="button"
            onClick={async () => {
              (document.activeElement as HTMLElement | null)?.blur();
              if (!(await state.flushBusinessSaves())) return;
              setSavedFlag(true);
              setTimeout(() => setSavedFlag(false), 1800);
            }}
            className="btn-primary h-12 px-8 text-base"
          >
            {savedFlag && <Check className="h-4 w-4" />}
            <span>{savedFlag ? t.dashboard.saved : t.dashboard.saveChanges}</span>
          </button>
        </div>
        )}

        {/* Right: phone preview + people to remind */}
        <div className={cn("min-w-0 space-y-6", canSettings ? "xl:col-span-5" : "xl:col-span-12 xl:max-w-3xl")}>
          {canSettings && (
          <div
            style={{
              backgroundColor: "var(--dark-card-bg)",
              color: "var(--dark-card-ink)",
              borderRadius: "var(--radius-tile)",
            }}
            className="p-6"
          >
            <p style={{ color: "var(--dark-card-muted)" }} className="mb-4 text-sm font-semibold">
              {t.reminders.livePreview}
            </p>
            <div className="rounded-2xl bg-white/10 p-4 backdrop-blur-sm">
              <div className="flex items-start gap-3">
                <div
                  style={{
                    backgroundColor: "var(--dock-logo-bg)",
                    color: "var(--dock-logo-ink)",
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                >
                  <IndustryEmblem category={business.category} className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-base font-bold">{shopName}</p>
                    <span dir="ltr" className="bidi-ltr tnum text-xs text-white/60">
                      {isRtl ? "١٢:٠٠ م" : "12:00 PM"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-white/88">{previewBody}</p>
                </div>
              </div>
            </div>
            {missYouOn && (
              <>
                <p style={{ color: "var(--dark-card-muted)" }} className="mb-2 mt-4 text-xs font-semibold">
                  {isRtl ? "ولو ماجاش، بعد دورة كمان:" : "If they still don't come, a cycle later:"}
                </p>
                <div className="rounded-2xl bg-white/10 p-4 backdrop-blur-sm">
                  <p className="truncate text-base font-bold">{shopName}</p>
                  <p data-testid="miss-you-preview" className="mt-1 text-sm leading-relaxed text-white/88">
                    {previewMissYou}
                  </p>
                </div>
              </>
            )}
          </div>
          )}

          {canRemind && (
          <>
          <LateRegulars business={business} />

          <div data-testid="due-list">
            <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
              <MessageCircle className="h-5 w-5" />
              <span>{isRtl ? "عملاء محتاجين تذكير" : "Clients to remind"}</span>
              <span className="tnum text-sm text-[var(--ink-muted)]">({dueRows.length})</span>
            </h2>
            <p style={{ color: "var(--ink-muted)" }} className="mb-3 text-xs font-medium">
              {smart
                ? isRtl
                  ? "اتأخروا عن عادتهم (أو عدّوا الأيام المحددة للجداد). اضغط «ذكّره» يفتح واتساب بالرسالة المناسبة ورابط بطاقته."
                  : "Late for their routine (or past the days set for new clients). “Remind” opens WhatsApp with the right message and their card link."
                : isRtl
                  ? `غابوا أكتر من ${business.inactivityDays} يوم. اضغط «ذكّره» يفتح واتساب برسالتك ورابط بطاقته.`
                  : `Away for more than ${business.inactivityDays} days. “Remind” opens WhatsApp with your message and their card link.`}
            </p>
            <div className="divide-y divide-[var(--border)]">
              {dueRows.length === 0 ? (
                <p style={{ color: "var(--ink-muted)" }} className="py-6 text-center text-sm font-medium">
                  {isRtl ? "مفيش حد محتاج تذكير دلوقتي" : "Nobody needs a reminder right now"}
                </p>
              ) : (
                dueRows.map(({ card, customer }) => {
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
                          {t.dashboard.daysAgo.replace("{n}", String(card.daysSinceLastVisit))}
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
          </div>
          </>
          )}
        </div>
      </div>
      )}

      {canReports && (
        <div className="max-w-4xl">
          <ActivityLog />
        </div>
      )}
    </div>
  );
}
