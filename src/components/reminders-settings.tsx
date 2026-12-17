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
import type { Business } from "@/lib/types";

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

  const logs = useMemo(
    () => state.notificationLogs.filter((l) => l.businessId === business.id),
    [state.notificationLogs, business.id],
  );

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

  const previewBody = isRtl
    ? renderReminderTemplate(business.reminderMessageAr, business.nameAr)
    : renderReminderTemplate(business.reminderMessage, business.name);

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{t.reminders.title}</h1>

      <div className="grid gap-7 xl:grid-cols-12 xl:items-start">
        {/* Left: Ultra-Simple Reminder Controls (No Industry Preset Clutter) */}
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
                {t.reminders.afterDays}{" "}
                <span className="tnum font-extrabold">{business.inactivityDays}</span>{" "}
                {t.reminders.daysUnit}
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

          {/* Days Input */}
          <div>
            <label
              htmlFor={`inactivity-${business.id}`}
              className="mb-2 block text-sm font-bold text-[var(--ink)]"
            >
              {t.reminders.afterDays} ({t.reminders.daysUnit})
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
              {isRtl ? "ميعاد إرسال التنبيهات التلقائية" : "Send automatic reminders at"}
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

        {/* Right: Matte-Black Phone Lock-Screen Preview + Delivery History */}
        <div className="min-w-0 space-y-6 xl:col-span-5">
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
                    backgroundColor: "#F4EEE1",
                    color: "#141416",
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
          </div>

          <div data-testid="due-list">
            <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
              <MessageCircle className="h-5 w-5" />
              <span>{isRtl ? "عملاء محتاجين تذكير" : "Clients to remind"}</span>
              <span className="tnum text-sm text-[var(--ink-muted)]">({dueRows.length})</span>
            </h2>
            <p style={{ color: "var(--ink-muted)" }} className="mb-3 text-xs font-medium">
              {isRtl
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
                    <div key={card.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold text-[var(--ink)]">{name}</p>
                        <p style={{ color: "var(--ink-muted)" }} className="text-xs font-medium">
                          {t.dashboard.daysAgo.replace("{n}", String(card.daysSinceLastVisit))}
                        </p>
                      </div>
                      <WhatsAppReminderButton business={business} card={card} customer={customer} />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <h2 className="mb-3 text-lg font-bold text-[var(--ink)]">{t.reminders.deliveryLog}</h2>
            <div className="divide-y divide-[var(--border)]">
              {logs.length === 0 ? (
                <p style={{ color: "var(--ink-muted)" }} className="py-8 text-center text-sm font-medium">
                  {isRtl
                    ? "لم يتم إرسال إشعارات بعد — ستظهر هنا تلقائياً"
                    : "No alerts sent yet — they will appear here automatically"}
                </p>
              ) : (
              logs.map((log) => {
                const badgeStyle =
                  log.status === "sent"
                    ? { bg: "var(--positive-soft)", fg: "var(--positive)" }
                    : log.status === "expired"
                      ? { bg: "var(--warning-soft)", fg: "var(--warning)" }
                      : { bg: "var(--bg-subtle)", fg: "var(--ink-muted)" };
                return (
                  <div key={log.id} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-base font-bold text-[var(--ink)]">
                        {isRtl ? log.customerNameAr : log.customerName}
                      </p>
                      <p style={{ color: "var(--ink-muted)" }} className="text-xs font-medium">
                        {isRtl ? log.sentAtLabelAr : log.sentAtLabel}
                      </p>
                    </div>
                    <span
                      style={{
                        backgroundColor: badgeStyle.bg,
                        color: badgeStyle.fg,
                      }}
                      className="shrink-0 rounded-full px-3 py-1 text-xs font-bold"
                    >
                      {log.channel === "whatsapp" ? (isRtl ? "واتساب · " : "WhatsApp · ") : ""}
                      {isRtl
                        ? log.status === "sent"
                          ? "تم الإرسال"
                          : log.status === "expired"
                            ? "منتهي"
                            : log.status === "skipped"
                              ? "مكتوم"
                              : log.status === "queued" || log.status === "sending"
                                ? "في الطريق"
                                : "فشل"
                        : log.status}
                    </span>
                  </div>
                );
              })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
