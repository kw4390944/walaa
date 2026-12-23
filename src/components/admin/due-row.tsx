"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useAdmin } from "@/components/admin/admin-context";
import { TILE, TILE_BUTTON, WhatsAppRound } from "@/components/admin/ui";
import { addDays, adminError, followDay, helloText } from "@/lib/admin-text";
import { deleteNote, markContacted, saveContact } from "@/lib/api/admin";
import { cairoDay } from "@/lib/time-format";

export interface Due {
  contactId: string;
  ownerId: string | null;
  title: string;
  name: string | null;
  phone: string | null;
  followUpOn: string;
  onOpen?: () => void;
}

/** "Call them on that day": the day has come. */
export function DueRow({ due }: { due: Due }) {
  const { ar, say, changed } = useAdmin();
  const [busy, setBusy] = useState(false);
  const today = cairoDay(new Date());
  const back = ar ? "رجّعه" : "Undo";
  const late = due.followUpOn < today;

  const act = async (what: "called" | "tomorrow") => {
    if (busy) return;
    setBusy(true);
    if (what === "called") {
      const res = await markContacted(due.contactId, 3);
      if (res.ok) {
        const { noteId, before } = res.data;
        say(ar ? "تمام، اتكتب إنك كلّمته" : "Written down as called", { label: back, run: () => void Promise.all([deleteNote(noteId), saveContact(due.contactId, before)]).then(changed) });
      } else say(adminError(res.code, ar));
    } else {
      const res = await saveContact(due.contactId, { followUpOn: addDays(today, 1) });
      if (res.ok) say(ar ? "هيظهرلك بكره" : "Back here tomorrow", { label: back, run: () => void saveContact(due.contactId, { followUpOn: due.followUpOn }).then(changed) });
      else say(adminError(res.code, ar));
    }
    setBusy(false);
    changed();
  };

  const head = (
    <>
      <span className="block truncate text-lg font-bold text-[var(--ink)]">{due.title}</span>
      <span className={`block truncate text-[15px] font-semibold ${late ? "text-[var(--danger)]" : "text-[var(--ink-secondary)]"}`}>{[late ? followDay(due.followUpOn, ar) : "", due.name && due.name !== due.title ? due.name : ""].filter(Boolean).join(" · ") || (ar ? "النهارده" : "Today")}</span>
    </>
  );
  return (
    <li data-testid="due-row" className={`${TILE} p-4`}>
      <div className="flex items-center gap-3">
        {due.ownerId ? (
          <Link href={`/admin/shops/${due.ownerId}`} className="min-w-0 flex-1">
            {head}
          </Link>
        ) : (
          <button type="button" onClick={due.onOpen} className="min-w-0 flex-1 cursor-pointer text-start">
            {head}
          </button>
        )}
        {due.phone && <WhatsAppRound phone={due.phone} text={helloText(ar)} name={due.title} ar={ar} />}
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button type="button" data-testid="due-called" disabled={busy} onClick={() => void act("called")} className="btn-primary h-11 px-1 text-[15px]">
          {ar ? "كلّمته" : "Called"}
        </button>
        <button type="button" data-testid="due-tomorrow" disabled={busy} onClick={() => void act("tomorrow")} className={`${TILE_BUTTON} h-11 px-1 text-[15px]`}>
          {ar ? "خلّيها بكره" : "Tomorrow"}
        </button>
      </div>
    </li>
  );
}
