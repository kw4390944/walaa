"use client";

import React, { useState } from "react";
import { Bell, BellOff, LogOut, Pencil, Trash2, UserRound } from "lucide-react";
import { Sheet } from "@/components/counter/sheet";
import { deleteMyCard, updateMyName } from "@/lib/api/card";
import { getSavedCardToken, listSavedCards, removeCardFromPhone } from "@/lib/card-storage";
import { unsubscribeCardFromPush } from "@/lib/push-client";
import type { LoyaltyCardRecord, Locale } from "@/lib/types";
import { alertsNote, type CardAlerts } from "./use-alerts";

/** Take the card off this phone, then on to the other cards, or to joining again. */
async function leave(slug: string) {
  const token = getSavedCardToken(slug)?.toLowerCase();
  const saved = listSavedCards().find((c) => c.token === token);
  await removeCardFromPhone([...new Set([slug, ...(saved?.slugs ?? [])])]);
  window.location.replace(listSavedCards().length ? "/cards" : `/join/${slug}`);
}

/** The card stays safe on the shop's side. */
async function logOutCustomer(slug: string) {
  const token = getSavedCardToken(slug);
  // Stop this phone's alerts for the card; never block leaving on it
  if (token) {
    await Promise.race([
      unsubscribeCardFromPush(token).catch(() => false),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  }
  await leave(slug);
}

const ROW = "flex min-h-13 w-full cursor-pointer items-center gap-3 text-start text-base font-medium";

/** The end of the card page: name, alerts on this phone, leaving, and deleting everything. */
export function MyData({
  slug,
  card,
  alerts,
  locale,
  onChanged,
}: {
  /** The address the card was opened with: the saved card sits under it */
  slug: string;
  card: LoyaltyCardRecord;
  alerts: CardAlerts;
  locale: Locale;
  onChanged?: () => Promise<void>;
}) {
  const ar = locale === "ar";
  const [open, setOpen] = useState<"name" | "leave" | "delete" | null>(null);

  return (
    <section
      data-testid="my-data"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "بياناتي" : "My details"}</h2>
      <div className="mt-2 divide-y divide-[var(--border)]">
        <button type="button" data-testid="my-name" onClick={() => setOpen("name")} className={`${ROW} text-[var(--ink)]`}>
          <UserRound className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{card.customerName ?? (ar ? "اكتب اسمك" : "Add your name")}</span>
          <Pencil className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
          <span className="sr-only">{ar ? "عدّل الاسم" : "Edit name"}</span>
        </button>
        <AlertsRow alerts={alerts} ar={ar} />
        <button
          type="button"
          data-testid="customer-logout"
          onClick={() => setOpen("leave")}
          className={`${ROW} text-[var(--ink-secondary)]`}
        >
          <LogOut className="h-5 w-5 shrink-0 rtl:-scale-x-100" />
          <span>{ar ? "شيل الكارت من الموبايل ده" : "Remove the card from this phone"}</span>
        </button>
        <button type="button" data-testid="delete-my-data" onClick={() => setOpen("delete")} className={`${ROW} text-[var(--danger)]`}>
          <Trash2 className="h-5 w-5 shrink-0" />
          <span>{ar ? "امسح كارتي وبياناتي" : "Delete my card and details"}</span>
        </button>
      </div>

      {open === "name" && <NameSheet card={card} ar={ar} onChanged={onChanged} onClose={() => setOpen(null)} />}
      {open === "leave" && (
        <ConfirmSheet
          testId="customer-logout"
          title={ar ? "نشيل الكارت؟" : "Remove the card?"}
          text={
            ar
              ? "أختامك هتفضل محفوظة عند المحل. عشان ترجّع الكارت، صوّر الكود اللي على شاشة الكاشير واكتب رقمك."
              : "Your stamps stay safe with the shop. To get the card back, scan the code on the cashier's screen and type your number."
          }
          yes={ar ? "شيله" : "Remove"}
          ar={ar}
          onYes={async () => {
            await logOutCustomer(slug);
            return null;
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "delete" && (
        <ConfirmSheet
          testId="delete-my-data"
          title={ar ? "نمسح كل حاجة؟" : "Delete everything?"}
          text={
            ar
              ? "أختامك وهداياك واسمك ورقمك هيتمسحوا من المحل ده. مش هينفع يرجعوا."
              : "Your stamps, gifts, name and number will be deleted from this shop. They can't be brought back."
          }
          yes={ar ? "امسح" : "Delete"}
          ar={ar}
          onYes={async () => {
            const res = await deleteMyCard(card.qrToken);
            // Already gone is what they asked for
            if (!res.ok && res.code !== "NOT_FOUND") {
              return ar ? "ماتمسحش. اتأكد من النت وجرّب تاني." : "Not deleted. Check your connection and try again.";
            }
            await leave(slug);
            return null;
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

function NameSheet({
  card,
  ar,
  onChanged,
  onClose,
}: {
  card: LoyaltyCardRecord;
  ar: boolean;
  onChanged?: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(card.customerName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(false);
    const res = await updateMyName(card.qrToken, name.trim());
    if (res.ok) {
      await onChanged?.().catch(() => {});
      onClose();
      return;
    }
    setError(true);
    setBusy(false);
  };

  return (
    <Sheet title={ar ? "اسمك" : "Your name"} closeLabel={ar ? "إغلاق" : "Close"} onClose={onClose} testId="my-name-sheet">
      <form onSubmit={(e) => void save(e)}>
        <input
          type="text"
          aria-label={ar ? "اسمك" : "Your name"}
          data-testid="my-name-input"
          autoComplete="name"
          maxLength={60}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="field-input h-14 w-full px-4 text-base font-medium"
        />
        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-[var(--danger)]">
            {ar ? "ماتحفظش. اتأكد من النت وجرّب تاني." : "Not saved. Check your connection and try again."}
          </p>
        )}
        <button type="submit" data-testid="my-name-save" disabled={busy || !name.trim()} className="btn-primary mt-4 h-13 w-full text-base">
          {ar ? "احفظ" : "Save"}
        </button>
      </form>
    </Sheet>
  );
}

/** Asks first. `onYes` answers with what went wrong, or null. */
function ConfirmSheet({
  testId,
  title,
  text,
  yes,
  ar,
  onYes,
  onClose,
}: {
  testId: string;
  title: string;
  text: string;
  yes: string;
  ar: boolean;
  onYes: () => Promise<string | null>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet title={title} closeLabel={ar ? "إغلاق" : "Close"} onClose={() => !busy && onClose()} testId={`${testId}-dialog`}>
      <p className="text-base font-medium leading-relaxed text-[var(--ink-secondary)]">{text}</p>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="mt-5 flex gap-2.5">
        <button type="button" disabled={busy} onClick={onClose} className="btn-secondary h-13 flex-1 text-base">
          {ar ? "لأ، سيبه" : "Keep it"}
        </button>
        <button
          type="button"
          data-testid={`${testId}-confirm`}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void onYes().then((problem) => {
              // No problem: the page is already leaving
              if (!problem) return;
              setError(problem);
              setBusy(false);
            });
          }}
          style={{ backgroundColor: "var(--danger)", color: "#fff" }}
          className="h-13 flex-1 cursor-pointer rounded-full text-base font-bold disabled:opacity-60"
        >
          {busy ? (ar ? "ثانية واحدة…" : "One moment…") : yes}
        </button>
      </div>
    </Sheet>
  );
}

function AlertsRow({ alerts, ar }: { alerts: CardAlerts; ar: boolean }) {
  const { on, busy } = alerts;
  /** The answer shows next to what was pressed */
  const [tried, setTried] = useState(false);
  const note = tried ? alertsNote(alerts.result, ar) : null;

  return (
    <div>
      <button
        type="button"
        data-testid="alerts-toggle"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={() => {
          setTried(true);
          void (on ? alerts.turnOff() : alerts.turnOn());
        }}
        className={`${ROW} text-[var(--ink)] disabled:opacity-60`}
      >
        {on ? <Bell className="h-5 w-5 shrink-0" /> : <BellOff className="h-5 w-5 shrink-0" />}
        <span className="flex-1">{ar ? "التنبيهات" : "Alerts"}</span>
        <span
          style={{ backgroundColor: on ? "var(--positive)" : "var(--border-strong)" }}
          className="relative h-8 w-14 shrink-0 rounded-full transition-colors"
        >
          <span
            className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
            style={{ insetInlineStart: on ? "calc(100% - 1.75rem)" : "0.25rem" }}
          />
        </span>
      </button>
      {note && (
        <p role="status" data-testid="push-note" className="pb-3 text-sm font-medium leading-relaxed text-[var(--ink-secondary)]">
          {note}
        </p>
      )}
    </div>
  );
}
