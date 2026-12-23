"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { ContactSheet } from "@/components/admin/contact-sheet";
import { DueRow } from "@/components/admin/due-row";
import { FollowUp } from "@/components/admin/follow-up";
import { Safety } from "@/components/admin/safety";
import { Loading, LoadFailed, TILE } from "@/components/admin/ui";
import { isDue, needsFollowUp, pounds } from "@/lib/admin-text";
import type { Contact } from "@/lib/api/admin";
import { getVisitorsNow, type VisitorsNow } from "@/lib/api/visitors";
import { describeAgo } from "@/lib/time-format";

/** The day at a glance: money, shops, and who to talk to. Details live on the other pages. */
export default function AdminHomePage() {
  const { ar, home, failed, reload } = useAdmin();
  const [visitors, setVisitors] = useState<VisitorsNow | null>(null);
  // Goes with every reload of the page's own data
  useEffect(() => {
    if (!home) return;
    void getVisitorsNow().then((res) => res.ok && setVisitors(res.data));
  }, [home]);
  const [lead, setLead] = useState<Contact | null>(null);
  const Go = ar ? ChevronLeft : ChevronRight;
  if (!home) return failed ? <LoadFailed ar={ar} onRetry={() => void reload()} /> : <Loading />;

  const { shops, money } = home;
  const running = shops.filter((s) => s.status === "active" || s.status === "ending");
  // The ones closest to stopping come first, then ended ones, then sign-ups
  const order = { ending: 0, new: 1, expired: 2, active: 3, suspended: 4 };
  const follow = shops.filter((s) => needsFollowUp(s) && !isDue(s)).sort((a, b) => order[a.status] - order[b.status] || (a.accessExpiresAt ?? b.createdAt).localeCompare(b.accessExpiresAt ?? a.createdAt));
  // The days the admin chose, the oldest first
  const due = [
    ...shops.flatMap((s) => (isDue(s) && s.contactId ? [{ contactId: s.contactId, ownerId: s.ownerId, title: s.shopName, name: s.ownerName, phone: s.phoneWa, followUpOn: s.followUpOn! }] : [])),
    ...home.leads.map((c) => ({ contactId: c.id, ownerId: null, title: c.shopName || c.name || "", name: c.name, phone: c.phone, followUpOn: c.followUpOn!, onOpen: () => setLead(c) })),
  ].sort((a, b) => a.followUpOn.localeCompare(b.followUpOn));
  const idle = shops.filter((s) => s.idle);

  const number = (href: string, label: string, value: string, more: string, testId: string) => (
    <Link href={href} data-testid={testId} className={`${TILE} block p-5`}>
      <span className="block text-[15px] font-bold text-[var(--ink-secondary)]">{label}</span>
      <span className="tnum mt-1 block text-3xl font-bold leading-tight text-[var(--ink)]">{value}</span>
      <span className="mt-1 block text-[15px] font-semibold text-[var(--ink-muted)]">{more}</span>
    </Link>
  );

  return (
    <div className="space-y-8" data-testid="admin-home">
      {failed && <LoadFailed ar={ar} onRetry={() => void reload()} />}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/admin/money" data-testid="home-month" style={{ borderRadius: "var(--radius-tile)" }} className="col-span-2 block bg-[#ffc629] p-5 text-[#2a1140] sm:col-span-1">
          <span className="block text-[15px] font-bold">{ar ? "دخل الشهر" : "This month"}</span>
          <span className="tnum mt-1 block text-3xl font-bold leading-tight">{pounds(money.month, ar)}</span>
          <span className="mt-1 block text-[15px] font-semibold opacity-80">{ar ? `الشهر اللي فات ${pounds(money.lastMonth, ar)}` : `Last month ${pounds(money.lastMonth, ar)}`}</span>
        </Link>
        {number("/admin/shops?f=active", ar ? "محلات شغّالة" : "Active shops", String(running.length), ar ? `من ${shops.length}` : `of ${shops.length}`, "home-running")}
        {number("/admin/money", ar ? "لسه ماتدفعش" : "Still owed", pounds(money.owed, ar), money.owed ? (ar ? "شوف مين" : "See who") : ar ? "محدش عليه" : "Nobody", "home-owed")}
        <div className="col-span-2 grid sm:col-span-1">
          {number("/admin/visitors", ar ? "زوار النهارده" : "Visitors today", visitors ? String(visitors.today) : "…", visitors?.now.length ? (ar ? `${visitors.now.length} جوه دلوقتي` : `${visitors.now.length} there now`) : ar ? "محدش جوه دلوقتي" : "Nobody there now", "home-visitors")}
        </div>
      </section>

      <Safety onlyMissing />

      {due.length > 0 && (
        <section data-testid="home-due">
          <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">
            {ar ? "كلّمهم النهارده" : "Call today"} <span className="tnum text-[var(--ink-muted)]">({due.length})</span>
          </h2>
          <ul className="grid gap-3 lg:grid-cols-2">
            {due.map((d) => (
              <DueRow key={d.contactId} due={d} />
            ))}
          </ul>
        </section>
      )}
      {lead && <ContactSheet key={lead.id} contact={lead} onClose={() => setLead(null)} />}

      {money.unverified > 0 && (
        <Link href="/admin/money#old" data-testid="home-old" className="flex min-h-14 items-center justify-between gap-3 rounded-[var(--radius-tile)] bg-[var(--warning-soft)] px-5 py-3 text-base font-bold text-[var(--ink)]">
          {ar ? `دفعات قديمة محتاجة منك المبلغ (${money.unverified})` : `Old payments that need their amount (${money.unverified})`}
          <Go className="h-5 w-5 shrink-0" />
        </Link>
      )}

      <section>
        <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">
          {ar ? "محتاج متابعة" : "To follow up"} {follow.length > 0 && <span className="tnum text-[var(--ink-muted)]">({follow.length})</span>}
        </h2>
        {follow.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {follow.map((s) => (
              <FollowUp key={s.ownerId} shop={s} />
            ))}
          </ul>
        ) : (
          <p className={`${TILE} px-5 py-9 text-center text-base font-semibold text-[var(--ink-muted)]`}>{ar ? "مفيش حد محتاج متابعة دلوقتي" : "Nobody to follow up right now"}</p>
        )}
      </section>

      {idle.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">{ar ? "بطّلوا يختموا" : "Stopped stamping"}</h2>
          <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-tile)] bg-[var(--danger-soft)] px-5" data-testid="home-idle">
            {idle.map((s) => (
              <li key={s.ownerId}>
                <Link href={`/admin/shops/${s.ownerId}`} className="flex min-h-15 items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-base font-bold text-[var(--ink)]">{s.shopName}</span>
                  <span className="shrink-0 text-[15px] font-bold text-[var(--danger)]">
                    {s.lastStampAt ? (ar ? `آخر ختم ${describeAgo(s.lastStampAt, "ar")}` : `Last stamp ${describeAgo(s.lastStampAt, "en").toLowerCase()}`) : ar ? "ماختمش خالص" : "No stamps yet"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
