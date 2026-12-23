"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Plus, Store } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { ContactSheet, NewContactSheet } from "@/components/admin/contact-sheet";
import { Loading, LoadFailed, PageTitle, TILE } from "@/components/admin/ui";
import { followDay, STAGES } from "@/lib/admin-text";
import { getContacts, type Contact, type Stage } from "@/lib/api/admin";
import { cairoDay, describeAgo } from "@/lib/time-format";

const ORDER = Object.keys(STAGES) as Stage[];

/** Everybody who asked or signed up, in five steps. Columns on a wide screen, one step at a time on a phone. */
export default function AdminFollowPage() {
  const { ar, version } = useAdmin();
  const router = useRouter();
  const [list, setList] = useState<Contact[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Stage>("new");
  const [open, setOpen] = useState<Contact | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let gone = false;
    void getContacts().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setList(res.data);
    });
    return () => {
      gone = true;
    };
  }, [version, attempt]);

  if (failed) return <LoadFailed ar={ar} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!list) return <Loading />;

  const today = cairoDay(new Date());
  const show = (c: Contact) => (c.ownerId ? router.push(`/admin/shops/${c.ownerId}`) : setOpen(c));
  const word = (s: Stage) => (ar ? STAGES[s].ar : STAGES[s].en);

  const column = (s: Stage) => {
    const people = list.filter((c) => c.stage === s);
    if (!people.length) return <p className={`${TILE} px-4 py-8 text-center text-[15px] font-semibold text-[var(--ink-muted)]`}>{ar ? "مفيش حد هنا" : "Nobody here"}</p>;
    return (
      <ul className="space-y-2.5">
        {people.map((c) => {
          const title = c.shopName || c.name || "";
          return (
            <li key={c.id}>
              <button type="button" data-testid="contact" onClick={() => show(c)} className={`${TILE} block w-full cursor-pointer p-4 text-start`}>
                <span className="flex items-center gap-2">
                  {c.ownerId && <Store aria-label={ar ? "محل مسجّل" : "Has a shop"} className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />}
                  <span className="min-w-0 truncate text-base font-bold text-[var(--ink)]">{title}</span>
                </span>
                {c.name && c.name !== title && <span className="block truncate text-[15px] font-semibold text-[var(--ink-secondary)]">{c.name}</span>}
                {c.lastNote && (
                  <span dir="auto" className="mt-1.5 line-clamp-2 text-start text-[15px] font-semibold text-[var(--ink-muted)]">
                    {c.lastNote}
                  </span>
                )}
                {c.followUpOn ? (
                  <span className={`mt-2 inline-flex min-h-7 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold ${c.followUpOn <= today ? "bg-[#ffc629] text-[#2a1140]" : "bg-[var(--bg-sheet)] text-[var(--ink)]"}`}>
                    <CalendarDays className="h-3.5 w-3.5" />
                    {followDay(c.followUpOn, ar)}
                  </span>
                ) : (
                  <span className="mt-1.5 block text-[13px] font-semibold text-[var(--ink-muted)]">
                    {c.lastContactAt ? `${ar ? "كلّمته" : "Called"} ${describeAgo(c.lastContactAt, ar ? "ar" : "en").toLowerCase()}` : describeAgo(c.createdAt, ar ? "ar" : "en")}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div data-testid="admin-follow">
      <PageTitle
        action={
          <button type="button" onClick={() => setAdding(true)} data-testid="add-contact" className="btn-primary h-12 px-5 text-base">
            <Plus className="h-5 w-5" />
            {ar ? "حد مهتم" : "Add someone"}
          </button>
        }
      >
        {ar ? "المتابعة" : "Follow-up"}
      </PageTitle>

      <div className="lg:hidden">
        <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4" data-testid="stage-tabs">
          {ORDER.map((s) => {
            const on = s === stage;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                data-stage={s}
                onClick={() => setStage(s)}
                style={on ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" } : { backgroundColor: "var(--bg-subtle)", color: "var(--ink)" }}
                className="h-11 shrink-0 cursor-pointer rounded-full px-4 text-[15px] font-bold"
              >
                {word(s)} <span className="tnum opacity-65">{list.filter((c) => c.stage === s).length}</span>
              </button>
            );
          })}
        </div>
        {column(stage)}
      </div>
      <div className="hidden grid-cols-5 gap-3 lg:grid" data-testid="stage-columns">
        {ORDER.map((s) => (
          <section key={s} data-stage={s} className="min-w-0">
            <h2 className="mb-3 whitespace-nowrap text-base font-bold text-[var(--ink)]">
              {word(s)} <span className="tnum text-[var(--ink-muted)]">{list.filter((c) => c.stage === s).length}</span>
            </h2>
            {column(s)}
          </section>
        ))}
      </div>

      {open && <ContactSheet key={open.id} contact={open} onClose={() => setOpen(null)} />}
      {adding && (
        <NewContactSheet
          onClose={() => setAdding(false)}
          onExisting={(id) => {
            setAdding(false);
            const c = list.find((x) => x.id === id);
            if (c) show(c);
          }}
        />
      )}
    </div>
  );
}
