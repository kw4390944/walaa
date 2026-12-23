"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAdmin } from "@/components/admin/admin-context";
import { Loading, LoadFailed, PageTitle, TILE } from "@/components/admin/ui";
import { logText } from "@/lib/admin-text";
import { getAdminLog, type LogEntry } from "@/lib/api/admin";
import { cairoDay, formatDayLabel, formatTime } from "@/lib/time-format";

const FIRST = 40;

/** Everything done from this admin, newest first, day by day. */
export default function AdminSystemPage() {
  const { ar, version } = useAdmin();
  const locale = ar ? "ar" : "en";
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let gone = false;
    void getAdminLog().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setLog(res.data.log);
    });
    return () => {
      gone = true;
    };
  }, [version, attempt]);

  const retry = () => setAttempt((n) => n + 1);
  if (!log || failed) return failed ? <LoadFailed ar={ar} onRetry={retry} /> : <Loading />;

  const days: { key: string; entries: LogEntry[] }[] = [];
  for (const e of all ? log : log.slice(0, FIRST)) {
    const key = cairoDay(e.at);
    if (days[days.length - 1]?.key !== key) days.push({ key, entries: [] });
    days[days.length - 1].entries.push(e);
  }

  return (
    <div data-testid="admin-system">
      <PageTitle>{ar ? "السيستم" : "System"}</PageTitle>
      <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">{ar ? "اللي عملته" : "What you did"}</h2>
      {days.length === 0 && <p className={`${TILE} px-5 py-12 text-center text-base font-semibold text-[var(--ink-muted)]`}>{ar ? "أي حاجة تعملها هنا هتتكتب بتاريخها" : "Anything you do here is written down with its date"}</p>}
      <div className="space-y-5">
        {days.map((d) => (
          <section key={d.key}>
            <h3 className="mb-2 text-[15px] font-bold text-[var(--ink-secondary)]">{formatDayLabel(d.entries[0].at, locale)}</h3>
            <ul className={`${TILE} divide-y divide-[var(--border)] px-5`}>
              {d.entries.map((e) => {
                const t = logText(e, ar);
                const body = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-bold text-[var(--ink)]">
                        {t.title}
                        {e.subject && e.action !== "offer_saved" && <span className="font-semibold text-[var(--ink-secondary)]"> · <bdi>{e.subject}</bdi></span>}
                      </span>
                      {t.more && <span className="block text-[15px] font-semibold text-[var(--ink-muted)]">{t.more}</span>}
                    </span>
                    <span className="tnum shrink-0 text-[15px] font-semibold text-[var(--ink-muted)]">{formatTime(e.at, locale)}</span>
                  </>
                );
                const cls = "flex min-h-15 items-center gap-3 py-2.5";
                return (
                  <li key={e.id} data-testid="log-row">
                    {e.ownerId ? (
                      <Link href={`/admin/shops/${e.ownerId}`} className={cls}>
                        {body}
                      </Link>
                    ) : (
                      <div className={cls}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {!all && log.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="btn-secondary mt-5 h-12 w-full text-base">
          {ar ? "وريني أكتر" : "Show more"}
        </button>
      )}
    </div>
  );
}
