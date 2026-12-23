"use client";

import React, { useState } from "react";
import { CalendarDays, MessageCircle, Phone, StickyNote, Trash2, X } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Problem, TILE_BUTTON } from "@/components/admin/ui";
import { addDays, adminError, eventText, followDay, STAGES } from "@/lib/admin-text";
import { addNote, deleteNote, saveContact, type ContactState, type Stage, type StoryEvent } from "@/lib/api/admin";
import { cairoDay, formatDayLabel, formatTime } from "@/lib/time-format";

/** Where they stand, when to call them, and what was said. For a shop or a person. */
export function TalkBox({ contactId, stage, followUpOn, onChange }: { contactId: string; stage: Stage; followUpOn: string | null; onChange: () => void }) {
  const { ar, say } = useAdmin();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = cairoDay(new Date());

  const save = async (patch: Partial<ContactState>, done: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await saveContact(contactId, patch);
    setBusy(false);
    if (!res.ok) return setError(adminError(res.code, ar));
    say(done);
    onChange();
  };
  const write = async (kind: "note" | "call") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await addNote(contactId, kind, text.trim());
    setBusy(false);
    if (!res.ok) return setError(adminError(res.code, ar));
    setText("");
    say(ar ? "اتكتب" : "Written down");
    onChange();
  };

  const small = `${TILE_BUTTON} min-h-12 px-3 text-[15px]`;
  return (
    <div className="space-y-5" data-testid="talk-box">
      <div>
        <p className="mb-2 text-[15px] font-bold text-[var(--ink)]">{ar ? "وصلت معاه لفين؟" : "Where are you with them?"}</p>
        <div role="radiogroup" aria-label={ar ? "وصلت معاه لفين؟" : "Where are you with them?"} data-testid="stage" className="flex flex-wrap gap-2">
          {(Object.keys(STAGES) as Stage[]).map((s) => {
            const on = s === stage;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={on}
                data-value={s}
                disabled={busy}
                onClick={() => !on && void save({ stage: s }, ar ? STAGES[s].ar : STAGES[s].en)}
                style={on ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" } : { backgroundColor: "var(--bg-sheet)", color: "var(--ink)" }}
                className="h-11 cursor-pointer rounded-full px-4 text-[15px] font-bold"
              >
                {ar ? STAGES[s].ar : STAGES[s].en}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="mb-2 text-[15px] font-bold text-[var(--ink)]">{ar ? "كلّمه يوم" : "Call them on"}</p>
        {followUpOn ? (
          <div className="flex min-h-14 items-center gap-3 rounded-2xl bg-[#ffc629] ps-4 pe-1.5 text-[#2a1140]">
            <CalendarDays className="h-5 w-5 shrink-0" />
            <span data-testid="follow-day" className="flex-1 text-lg font-bold">
              {followDay(followUpOn, ar)}
            </span>
            <button type="button" disabled={busy} data-testid="follow-clear" onClick={() => void save({ followUpOn: null }, ar ? "اتشال" : "Removed")} aria-label={ar ? "شيل التاريخ" : "Remove the date"} className="flex h-11 w-11 cursor-pointer items-center justify-center">
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="follow-pick">
            {[
              { n: 1, ar: "بكره", en: "Tomorrow" },
              { n: 3, ar: "بعد 3 أيام", en: "In 3 days" },
              { n: 7, ar: "بعد أسبوع", en: "In a week" },
            ].map((o) => (
              <button key={o.n} type="button" data-days={o.n} disabled={busy} onClick={() => void save({ followUpOn: addDays(today, o.n) }, followDay(addDays(today, o.n), ar))} className={small}>
                {ar ? o.ar : o.en}
              </button>
            ))}
            <label className={`${small} relative cursor-pointer`}>
              {ar ? "يوم تاني" : "Another day"}
              <input
                type="date"
                min={today}
                data-testid="follow-date"
                aria-label={ar ? "يوم تاني" : "Another day"}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker();
                  } catch {
                    // The browser opens it by itself
                  }
                }}
                onChange={(e) => e.target.value >= today && void save({ followUpOn: e.target.value }, followDay(e.target.value, ar))}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        )}
      </div>

      <div>
        <label htmlFor={`note-${contactId}`} className="mb-2 block text-[15px] font-bold text-[var(--ink)]">
          {ar ? "قال إيه؟" : "What did they say?"}
        </label>
        <textarea id={`note-${contactId}`} data-testid="note-text" value={text} maxLength={1000} rows={2} dir="auto" onChange={(e) => setText(e.target.value)} style={{ backgroundColor: "var(--bg-sheet)" }} className="field-input w-full resize-none px-4 py-3 text-base font-semibold" />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} data-testid="note-call" onClick={() => void write("call")} className="btn-primary min-h-12 text-[15px]">
            <Phone className="h-4.5 w-4.5" />
            {ar ? "كلّمته" : "I called"}
          </button>
          <button type="button" disabled={busy || !text.trim()} data-testid="note-save" onClick={() => void write("note")} className={small}>
            <StickyNote className="h-4.5 w-4.5" />
            {ar ? "ملاحظة بس" : "Just a note"}
          </button>
        </div>
      </div>
      {error && <Problem>{error}</Problem>}
    </div>
  );
}

/** Everything that happened, newest first */
export function Story({ events, onChange }: { events: StoryEvent[]; onChange: () => void }) {
  const { ar, say } = useAdmin();
  const [sure, setSure] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const locale = ar ? "ar" : "en";
  const shown = all ? events : events.slice(0, 15);

  const remove = async (id: string) => {
    if (sure !== id) return setSure(id);
    setSure(null);
    const res = await deleteNote(id);
    say(res.ok ? (ar ? "اتمسحت" : "Deleted") : adminError(res.code, ar));
    if (res.ok) onChange();
  };

  return (
    <div>
      <ul className="divide-y divide-[var(--border)]" data-testid="story">
        {shown.map((e) => {
          const t = eventText(e, ar);
          const mine = ["note", "call", "whatsapp"].includes(e.type);
          const Icon = e.type === "note" ? StickyNote : e.type === "call" ? Phone : e.type === "whatsapp" ? MessageCircle : null;
          return (
            <li key={`${e.type}-${e.id}`} data-testid="story-row" className="flex min-h-15 items-start gap-3 py-3">
              <span aria-hidden className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${mine ? "bg-[var(--tile-lavender)] text-[var(--tile-lavender-ink)]" : ""}`}>
                {Icon ? <Icon className="h-4 w-4" /> : <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-[var(--ink)]">{t.title}</span>
                {t.more && (
                  <span dir="auto" className={`block whitespace-pre-line break-words text-start text-[15px] font-semibold ${mine ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                    {t.more}
                  </span>
                )}
                <span className="tnum block text-[13px] font-semibold text-[var(--ink-muted)]">
                  {formatDayLabel(e.at, locale)} · {formatTime(e.at, locale)}
                </span>
              </span>
              {mine && (
                <button type="button" data-testid="note-delete" onClick={() => void remove(e.id)} aria-label={ar ? "امسح" : "Delete"} className={`flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center text-[15px] font-bold ${sure === e.id ? "text-[var(--danger)]" : "text-[var(--ink-muted)]"}`}>
                  {sure === e.id ? (ar ? "امسح؟" : "Delete?") : <Trash2 className="h-4.5 w-4.5" />}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!all && events.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className={`${TILE_BUTTON} my-3 h-12 w-full text-base`}>
          {ar ? "وريني أكتر" : "Show more"}
        </button>
      )}
    </div>
  );
}
