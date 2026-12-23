"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Clock, Gift, Sparkles } from "lucide-react";
import { WhatsAppReminderButton } from "@/components/whatsapp-reminder-button";
import { useAppState } from "@/lib/design-context";
import { describeLateness } from "@/lib/time-format";
import type { OverviewData } from "@/lib/types";

const SHOWN = 3;
type Kind = "gift" | "almost" | "late";

/** Who is worth a WhatsApp message today: a gift waiting, one step from it, or late. */
export function NeedsYou({ data }: { data: OverviewData }) {
  const { locale, cards, customers, activeBusiness, can } = useAppState();
  const ar = locale === "ar";
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Kind | null>(null);
  const service = activeBusiness.stampMode === "service";

  const cardsById = new Map(cards.map((c) => [c.id, c]));
  const customersById = new Map(customers.map((c) => [c.id, c]));
  const seen = new Set<string>();
  // Someone who fits twice is listed once, under the best news
  const group = (kind: Kind, ids: string[], total: number) => {
    const rows = ids.flatMap((id) => {
      const card = cardsById.get(id);
      const cust = card ? customersById.get(card.customerId) : undefined;
      if (!card || !cust || seen.has(id)) return [];
      seen.add(id);
      return [{ card, cust }];
    });
    return { kind, rows, total: Math.max(rows.length, total - (ids.length - rows.length)) };
  };

  const groups = [
    group("gift", data.gifts, data.totals.gifts),
    group("almost", data.almost, data.totals.almost),
    group("late", data.late.map((l) => l.cardId), data.totals.late),
  ].filter((g) => g.rows.length > 0);

  const head = {
    gift: { icon: Gift, text: ar ? "هديتهم مستنية" : "Gift waiting" },
    almost: { icon: Sparkles, text: service ? (ar ? "قرّبوا من هدية" : "Close to a gift") : ar ? "فاضلهم ختم" : "One stamp to go" },
    late: { icon: Clock, text: ar ? "اتأخروا عليك" : "Running late" },
  };
  const expected = new Map(data.late.map((l) => [l.cardId, l.expectedAt]));

  return (
    <section aria-labelledby="needs-title" data-testid="needs-you">
      <h2 id="needs-title" className="mb-3 text-xl font-bold text-[var(--ink)]">
        {ar ? "محتاج منك النهارده" : "Needs you today"}
      </h2>
      {groups.length === 0 && (
        <p style={{ borderRadius: "var(--radius-tile)" }} className="bg-[var(--bg-subtle)] px-4 py-8 text-center text-sm font-semibold text-[var(--ink-muted)]">
          {ar ? "مفيش حاجة دلوقتي 👌" : "Nothing right now 👌"}
        </p>
      )}
      <div className="space-y-3">
        {groups.map(({ kind, rows, total }) => {
          const Icon = head[kind].icon;
          const list = open === kind ? rows : rows.slice(0, SHOWN);
          return (
            <div key={kind} data-testid={`needs-${kind}`} style={{ borderRadius: "var(--radius-tile)" }} className="bg-[var(--bg-subtle)] px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--ink-secondary)]">
                <Icon className="h-4 w-4" />
                {head[kind].text}
                <span className="tnum">({total})</span>
              </h3>
              <ul className="divide-y divide-[var(--border)]">
                {list.map(({ card, cust }) => {
                  const name = (ar ? (cust.fullNameAr ?? cust.fullName) : cust.fullName) || cust.phoneDisplay;
                  const late = kind === "late" ? expected.get(card.id) : undefined;
                  return (
                    <li key={card.id} className="flex min-h-[60px] items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        {can("view_customers") ? (
                          <Link href={`/dashboard/customers/${card.id}`} className="block truncate py-1 text-base font-bold text-[var(--ink)]">
                            {name}
                          </Link>
                        ) : (
                          <p className="truncate text-base font-bold text-[var(--ink)]">{name}</p>
                        )}
                        {late && <p className="truncate text-xs font-semibold text-[var(--ink-muted)]">{describeLateness(late, locale)}</p>}
                      </div>
                      {sent.has(card.id) ? (
                        <span className="flex h-11 items-center gap-1 text-sm font-bold text-[var(--positive)]">
                          <Check className="h-4 w-4" />
                          {ar ? "اتبعت" : "Sent"}
                        </span>
                      ) : (
                        <WhatsAppReminderButton
                          business={activeBusiness}
                          card={card}
                          customer={cust}
                          compact
                          kind={kind === "late" ? undefined : kind}
                          onSent={() => setSent((s) => new Set(s).add(card.id))}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              {rows.length > SHOWN && (
                <button type="button" onClick={() => setOpen(open === kind ? null : kind)} className="h-11 w-full cursor-pointer text-sm font-bold text-[var(--ink-secondary)]">
                  {open === kind ? (ar ? "أقل" : "Less") : ar ? `كمان ${rows.length - SHOWN}` : `${rows.length - SHOWN} more`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
