"use client";

import React, { useState } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { StatusPill, TILE, TILE_BUTTON } from "@/components/admin/ui";
import { adminError, standing, waLink } from "@/lib/admin-text";
import { deleteNote, markContacted, saveContact, type AdminShop } from "@/lib/api/admin";

const SNOOZE_DAYS = 3;

function hello(s: AdminShop, ar: boolean): string {
  if (!ar) return s.status === "new" ? `Good morning\nAbout activating "${s.shopName}" on Tany.` : `Good morning\nAbout renewing "${s.shopName}" on Tany.`;
  return s.status === "new" ? `صباح الخير\nبخصوص تفعيل "${s.shopName}" على تاني.` : `صباح الخير\nبخصوص تجديد "${s.shopName}" على تاني.`;
}

/** A shop that is new, ending or ended, with everything that can be done about it. */
export function FollowUp({ shop }: { shop: AdminShop }) {
  const { ar, renew, say, changed } = useAdmin();
  const [busy, setBusy] = useState(false);
  const back = ar ? "رجّعه" : "Undo";
  const contact = shop.contactId;

  const act = async (what: "called" | "stop") => {
    if (busy || !contact) return;
    setBusy(true);
    if (what === "called") {
      const res = await markContacted(contact, SNOOZE_DAYS);
      if (res.ok) {
        const { noteId, before } = res.data;
        say(ar ? "هيظهرلك تاني بعد 3 أيام" : "Back here in 3 days", {
          label: back,
          run: () => void Promise.all([deleteNote(noteId), saveContact(contact, before)]).then(changed),
        });
      } else say(adminError(res.code, ar));
    } else {
      const res = await saveContact(contact, { stage: "not_interested" });
      if (res.ok) say(ar ? "اتشال من القايمة" : "Taken off the list", { label: back, run: () => void saveContact(contact, { stage: shop.stage ?? "new" }).then(changed) });
      else say(adminError(res.code, ar));
    }
    setBusy(false);
    changed();
  };

  return (
    <li data-testid="follow-up" className={`${TILE} p-4`}>
      <div className="flex items-center gap-3">
        <Link href={`/admin/shops/${shop.ownerId}`} className="min-w-0 flex-1">
          <span className="block truncate text-lg font-bold text-[var(--ink)]">{shop.shopName}</span>
          <span className="block text-[15px] font-semibold text-[var(--ink-secondary)]">{standing(shop, ar)}</span>
        </Link>
        <StatusPill status={shop.status} ar={ar} />
        {shop.phoneWa && (
          <a
            href={waLink(shop.phoneWa, hello(shop, ar))}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={ar ? `واتساب ${shop.shopName}` : `WhatsApp ${shop.shopName}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[#0B2214]"
          >
            <MessageCircle className="h-5 w-5" />
          </a>
        )}
      </div>
      <div className="mt-3.5 grid grid-cols-3 gap-2">
        <button type="button" data-testid="follow-renew" onClick={() => renew(shop)} className="btn-primary h-11 px-1 text-[15px]">
          {shop.status === "new" ? (ar ? "فعّله" : "Activate") : ar ? "جدّد" : "Renew"}
        </button>
        <button type="button" data-testid="follow-called" disabled={busy} onClick={() => void act("called")} className={`${TILE_BUTTON} h-11 px-1 text-[15px]`}>
          {ar ? "كلّمته" : "Called"}
        </button>
        <button type="button" data-testid="follow-stop" disabled={busy} onClick={() => void act("stop")} className={`${TILE_BUTTON} h-11 px-1 text-[15px]`}>
          {ar ? "مش هيكمّل" : "Not staying"}
        </button>
      </div>
    </li>
  );
}
