"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Story, TalkBox } from "@/components/admin/follow-tools";
import { Label, Problem, TILE, WhatsAppRound } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { adminError, helloText } from "@/lib/admin-text";
import { addContact, addNote, deleteContact, getContacts, getNotes, type Contact, type StoryEvent } from "@/lib/api/admin";
import { formatPhoneLocal, normalizeEgyptPhone } from "@/lib/domain";

/** One person who asked and has no shop yet */
export function ContactSheet({ contact: first, onClose }: { contact: Contact; onClose: () => void }) {
  const { ar, changed, say } = useAdmin();
  const [contact, setContact] = useState(first);
  const [notes, setNotes] = useState<StoryEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const phone = contact.phone ? (normalizeEgyptPhone(contact.phone) ?? contact.phone) : null;
  const title = contact.shopName || contact.name || "";

  const load = useCallback(async () => {
    const [n, c] = await Promise.all([getNotes(first.id), getContacts()]);
    setError(n.ok ? null : adminError(n.code, ar));
    if (n.ok) setNotes(n.data);
    const mine = c.ok ? c.data.find((x) => x.id === first.id) : null;
    if (mine) setContact(mine);
  }, [first.id, ar]);
  useEffect(() => void load(), [load]);

  const refresh = () => {
    void load();
    changed();
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    const res = await deleteContact(first.id);
    if (!res.ok) return setError(adminError(res.code, ar));
    say(ar ? "اتمسح" : "Deleted");
    changed();
    onClose();
  };

  return (
    <Sheet title={title} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="contact-sheet">
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            {contact.name && contact.name !== title && <p className="truncate text-lg font-bold text-[var(--ink)]">{contact.name}</p>}
            {phone && (
              <a href={`tel:${phone}`} dir="ltr" className="tnum inline-flex min-h-11 items-center text-lg font-semibold text-[var(--ink)]">
                {formatPhoneLocal(phone)}
              </a>
            )}
          </div>
          {phone && <WhatsAppRound phone={phone} text={helloText(ar)} name={title} ar={ar} />}
        </div>
        <div className={`${TILE} p-4`}>
          <TalkBox contactId={contact.id} stage={contact.stage} followUpOn={contact.followUpOn} onChange={refresh} />
        </div>
        {error && <Problem>{error}</Problem>}
        {notes && notes.length > 0 && <Story events={notes} onChange={refresh} />}
        <button type="button" data-testid="contact-delete" onClick={() => void remove()} className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 text-[15px] font-bold text-[var(--danger)]">
          <Trash2 className="h-4.5 w-4.5" />
          {sure ? (ar ? "متأكد؟ دوس تاني عشان يتمسح" : "Sure? Tap again to delete") : ar ? "امسحه من القايمة" : "Delete from the list"}
        </button>
      </div>
    </Sheet>
  );
}

/** Somebody who wrote on WhatsApp */
export function NewContactSheet({ onClose, onExisting }: { onClose: () => void; onExisting: (id: string) => void }) {
  const { ar, changed, say } = useAdmin();
  const [name, setName] = useState("");
  const [shopName, setShopName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const number = normalizeEgyptPhone(phone);
    if (!name.trim() && !shopName.trim()) return setError(ar ? "اكتب الاسم" : "Enter the name");
    if (!number) return setError(adminError("INVALID_PHONE", ar));
    setBusy(true);
    setError(null);
    const res = await addContact({ name: name.trim(), shopName: shopName.trim(), phone: number });
    if (!res.ok) {
      setBusy(false);
      // The number is already on the list: show who it is
      if (res.code === "PHONE_EXISTS" && res.data?.id) {
        say(adminError("PHONE_EXISTS", ar));
        return onExisting(String(res.data.id));
      }
      return setError(adminError(res.code, ar));
    }
    if (note.trim()) await addNote(res.data.contact.id, "note", note.trim());
    say(ar ? "اتضاف" : "Added");
    changed();
    onClose();
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <input id={id} value={value} onChange={(e) => set(e.target.value)} autoComplete="off" className="field-input h-13 w-full px-4 text-lg font-bold rtl:text-right" {...more} />
    </div>
  );
  return (
    <Sheet title={ar ? "حد مهتم" : "Someone interested"} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="new-contact">
      <form noValidate onSubmit={(e) => void save(e)} className="space-y-5">
        {field("lead-name", ar ? "اسمه" : "Name", name, setName, { maxLength: 60 })}
        {field("lead-shop", ar ? "اسم المحل" : "Shop name", shopName, setShopName, { maxLength: 80 })}
        {field("lead-phone", ar ? "رقم الواتساب" : "WhatsApp number", phone, setPhone, { type: "tel", dir: "ltr", inputMode: "tel", maxLength: 20 })}
        {field("lead-note", ar ? "قال إيه؟ (لو حابب)" : "What did they say? (optional)", note, setNote, { maxLength: 300 })}
        {error && <Problem>{error}</Problem>}
        <button type="submit" disabled={busy} data-testid="lead-save" className="btn-primary min-h-[60px] w-full text-lg">
          {ar ? "ضيفه" : "Add"}
        </button>
      </form>
    </Sheet>
  );
}
