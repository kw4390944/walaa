"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Safety } from "@/components/admin/safety";
import { Loading, LoadFailed, PageTitle, TILE, TILE_BUTTON } from "@/components/admin/ui";
import { adminError, areaText, logText } from "@/lib/admin-text";
import { getSystem, resolveError, type LogEntry, type SystemState } from "@/lib/api/admin";
import { saveBackup } from "@/lib/api/backup";
import { cairoDay, describeAgo, formatDayLabel, formatTime } from "@/lib/time-format";

const FIRST = 20;
/** The sender runs every 15 minutes; this long without it means it stopped */
const STOPPED_AFTER = 45 * 60_000;
/** One a day; two days without one is a fault */
const BACKUP_LATE = 48 * 3_600_000;
const size = (bytes: number, ar: boolean) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} ${ar ? "كيلو" : "KB"}` : `${mb(bytes)} ${ar ? "ميجا" : "MB"}`;
const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

/** Is everything working? Then the admin's own safety, and what was done from here. */
export default function AdminSystemPage() {
  const { ar, version, say } = useAdmin();
  const locale = ar ? "ar" : "en";
  const [state, setState] = useState<SystemState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let gone = false;
    void getSystem().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setState(res.data);
    });
    return () => {
      gone = true;
    };
  }, [version, attempt]);

  const retry = () => setAttempt((n) => n + 1);
  if (!state || failed) return failed ? <LoadFailed ar={ar} onRetry={retry} /> : <Loading />;

  const { log, push, errors, backup } = state;
  const left = Math.max(0, state.dbLimitBytes - state.dbBytes);
  const used = Math.min(100, Math.round((state.dbBytes / state.dbLimitBytes) * 100));
  const stopped = !state.lastRunAt || Date.now() - Date.parse(state.lastRunAt) > STOPPED_AFTER;
  const pushBad = stopped || push.stuck > 0 || push.failedToday > push.sentToday;

  const download = async () => {
    setSaving(true);
    const ok = await saveBackup();
    setSaving(false);
    if (!ok) say(ar ? "مانزلتش، جرّب تاني" : "It didn't download, try again");
  };
  const solve = async (id: string) => {
    const res = await resolveError(id, true);
    if (!res.ok) return say(adminError(res.code, ar));
    retry();
    say(ar ? "اتشال" : "Cleared", { label: ar ? "رجّعه" : "Undo", run: () => void resolveError(id, false).then(retry) });
  };
  const copy = (e: SystemState["errors"][number]) =>
    void navigator.clipboard.writeText([e.message, e.path, e.detail, `${e.source} · ${e.area} · x${e.times} · ${e.lastSeenAt}`].filter(Boolean).join("\n")).then(
      () => setCopied(e.id),
      () => say(ar ? "ماتنسخش" : "Couldn't copy"),
    );
  const box = (testId: string, label: string, value: string, more: React.ReactNode, bad: boolean) => (
    <div data-testid={testId} data-bad={bad} className={`rounded-[var(--radius-tile)] p-5 ${bad ? "bg-[var(--danger-soft)]" : "bg-[var(--bg-subtle)]"}`}>
      <p className="text-[15px] font-bold text-[var(--ink-secondary)]">{label}</p>
      <p className={`tnum mt-1 text-3xl font-bold leading-tight ${bad ? "text-[var(--danger)]" : "text-[var(--ink)]"}`}>{value}</p>
      <div className="mt-1 text-[15px] font-semibold text-[var(--ink-muted)]">{more}</div>
    </div>
  );

  const days: { key: string; entries: LogEntry[] }[] = [];
  for (const e of all ? log : log.slice(0, FIRST)) {
    const key = cairoDay(e.at);
    if (days[days.length - 1]?.key !== key) days.push({ key, entries: [] });
    days[days.length - 1].entries.push(e);
  }

  return (
    <div data-testid="admin-system">
      <PageTitle>{ar ? "السيستم" : "System"}</PageTitle>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {box("sys-errors", ar ? "أخطاء النهارده" : "Faults today", String(state.errorsToday), state.errorsToday ? (ar ? "تفاصيلها تحت" : "Details below") : ar ? "كله تمام" : "All good", state.errorsToday > 0)}
        {box(
          "sys-push",
          ar ? "تنبيهات اتبعتت النهارده" : "Alerts sent today",
          String(push.sentToday),
          <>
            <span className="block">
              {push.failedToday ? (ar ? `${push.failedToday} ماوصلش` : `${push.failedToday} failed`) : ar ? "مفيش حاجة فشلت" : "None failed"}
            </span>
            <span className={`block ${stopped ? "font-bold text-[var(--danger)]" : ""}`}>
              {!state.lastRunAt
                ? ar ? "المُرسِل لسه مااشتغلش" : "The sender hasn't run yet"
                : stopped
                  ? ar ? `واقفة، آخر مرة ${describeAgo(state.lastRunAt, "ar")}` : `Stopped, last ran ${describeAgo(state.lastRunAt, "en").toLowerCase()}`
                  : push.stuck > 0
                    ? ar ? `${push.stuck} مستني من أكتر من ساعة` : `${push.stuck} waiting for over an hour`
                    : ar ? "شغّالة" : "Running"}
            </span>
          </>,
          pushBad,
        )}
        {box(
          "sys-space",
          ar ? "المساحة الباقية" : "Space left",
          ar ? `${mb(left)} ميجا` : `${mb(left)} MB`,
          <>
            <span aria-hidden className="my-2 block h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
              <span style={{ width: `${Math.max(2, used)}%`, backgroundColor: used >= 80 ? "var(--danger)" : "var(--positive)" }} className="block h-full rounded-full" />
            </span>
            {ar ? `مستخدم ${used}% من ${mb(state.dbLimitBytes)}` : `${used}% of ${mb(state.dbLimitBytes)} used`}
          </>,
          used >= 80,
        )}
        {box(
          "sys-backup",
          ar ? "آخر نسخة احتياطية" : "Last backup",
          backup.at ? describeAgo(backup.at, locale) : ar ? "لسه مفيش" : "None yet",
          backup.at && !backup.failed ? (
            <button type="button" data-testid="backup-download" disabled={saving} onClick={() => void download()} className={`${TILE_BUTTON} mt-2 h-11 w-full text-[15px]`}>
              <Download className="h-4.5 w-4.5" />
              {saving ? (ar ? "ثانية واحدة…" : "One moment…") : ar ? `نزّلها عندك · ${size(backup.bytes ?? 0, ar)}` : `Keep a copy · ${size(backup.bytes ?? 0, ar)}`}
            </button>
          ) : backup.failed ? (
            ar ? "آخر محاولة مانجحتش، بنجرّب تاني كل ساعة" : "The last try failed. It tries again every hour."
          ) : ar ? (
            "بتتعمل لوحدها كل يوم الفجر"
          ) : (
            "Made by itself every night"
          ),
          !backup.at || Boolean(backup.failed) || Date.now() - Date.parse(backup.at) > BACKUP_LATE,
        )}
      </section>

      {errors.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-xl font-bold text-[var(--ink)]">{ar ? "الأخطاء" : "Faults"}</h2>
          <ul className={`${TILE} divide-y divide-[var(--border)] px-5`} data-testid="sys-error-list">
            {errors.map((e) => (
              <li key={e.id} className="py-4">
                <p className="text-base font-bold text-[var(--ink)]">
                  {areaText(e.area, ar)}
                  {e.shopName && <span className="font-semibold text-[var(--ink-secondary)]"> · <bdi>{e.shopName}</bdi></span>}
                </p>
                <p className="text-[15px] font-semibold text-[var(--ink-muted)]">
                  {describeAgo(e.lastSeenAt, locale)}
                  {e.times > 1 && (ar ? ` · اتكرر ${e.times} مرة` : ` · ${e.times} times`)}
                </p>
                <p dir="ltr" className="mt-1 line-clamp-2 break-words text-left text-[13px] font-semibold text-[var(--ink-secondary)]">
                  {e.message}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" data-testid="error-copy" onClick={() => copy(e)} className={`${TILE_BUTTON} h-11 text-[15px]`}>
                    {copied === e.id ? <Check className="h-4.5 w-4.5" /> : <Copy className="h-4.5 w-4.5" />}
                    {copied === e.id ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخه" : "Copy"}
                  </button>
                  <button type="button" data-testid="error-solve" onClick={() => void solve(e.id)} className={`${TILE_BUTTON} h-11 text-[15px]`}>
                    {ar ? "اتحل" : "Solved"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "حسابك" : "Your account"}</h2>
      <Safety />

      <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "اللي عملته" : "What you did"}</h2>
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
