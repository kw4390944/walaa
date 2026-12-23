"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Repeat, UserPlus, Users } from "lucide-react";
import { BranchFilter } from "@/components/branches/branch-filter";
import { getReport, type PeriodNumbers, type Report, type ReportKind } from "@/lib/api/reports";
import { cn } from "@/lib/cn";
import { stampWord } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { formatDayRange, formatMonth } from "@/lib/time-format";
import { useBranches } from "@/lib/use-branches";
import { HoursChart } from "./hours-chart";

const TILE = { backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" };

/** Visits, new and returning customers, the busy hours and who stamped, by week or month. */
export function ReportsView() {
  const { locale, activeBusiness } = useAppState();
  const ar = locale === "ar";
  const { view } = useBranches();
  const [kind, setKind] = useState<ReportKind>("week");
  const [back, setBack] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<"loading" | "failed" | "ready">("loading");
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setState("loading");
    const res = await getReport(kind, back, view);
    if (mine !== asked.current) return;
    if (res.ok) setReport(res.data);
    setState(res.ok ? "ready" : "failed");
  }, [kind, back, view]);
  useEffect(() => {
    void load();
    return () => void asked.current++;
  }, [load, activeBusiness.id]);

  const week = kind === "week";
  const name = week
    ? back === 0 ? (ar ? "الأسبوع ده" : "This week") : back === 1 ? (ar ? "الأسبوع اللي فات" : "Last week") : null
    : back === 0 ? (ar ? "الشهر ده" : "This month") : back === 1 ? (ar ? "الشهر اللي فات" : "Last month") : null;
  const dates = report && state === "ready" ? (week ? formatDayRange(report.from, report.to, locale) : formatMonth(report.from, locale)) : null;
  const Before = ar ? ChevronRight : ChevronLeft;
  const After = ar ? ChevronLeft : ChevronRight;

  const tiles: { key: keyof PeriodNumbers; label: string; icon: React.ReactNode; bg: string; ink: string }[] = [
    { key: "visits", label: ar ? "زيارات" : "Visits", icon: <Users className="h-5 w-5" />, bg: "var(--tile-mint)", ink: "var(--tile-mint-ink)" },
    { key: "newClients", label: ar ? "زباين جداد" : "New", icon: <UserPlus className="h-5 w-5" />, bg: "var(--tile-lavender)", ink: "var(--tile-lavender-ink)" },
    { key: "returned", label: ar ? "رجعوا تاني" : "Came back", icon: <Repeat className="h-5 w-5" />, bg: "var(--tile-cream)", ink: "var(--tile-cream-ink)" },
  ];
  const topStamps = Math.max(1, ...(report?.staff.map((s) => s.stamps) ?? []));
  const compared = week
    ? back === 0 ? (ar ? "الفرق عن نفس الأيام الأسبوع اللي فات" : "Change from the same days last week") : ar ? "الفرق عن الأسبوع اللي قبله" : "Change from the week before"
    : back === 0 ? (ar ? "الفرق عن نفس الأيام الشهر اللي فات" : "Change from the same days last month") : ar ? "الفرق عن الشهر اللي قبله" : "Change from the month before";

  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="reports">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "التقارير" : "Reports"}</h1>
        <div className="flex rounded-full bg-[var(--bg-subtle)] p-1">
          {(["week", "month"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              data-testid={`report-${k}`}
              onClick={() => {
                setKind(k);
                setBack(0);
              }}
              className={cn("h-11 cursor-pointer rounded-full px-5 text-[15px] font-bold text-[var(--ink)]", kind === k && "bg-[var(--bg-dock)] !text-white")}
            >
              {k === "week" ? (ar ? "أسبوع" : "Week") : ar ? "شهر" : "Month"}
            </button>
          ))}
        </div>
      </div>

      <BranchFilter />

      <div style={TILE} className="flex min-h-[64px] items-center justify-between gap-2 px-2">
        <button
          type="button"
          data-testid="report-before"
          aria-label={week ? (ar ? "الأسبوع اللي قبله" : "The week before") : ar ? "الشهر اللي قبله" : "The month before"}
          disabled={!report?.more}
          onClick={() => setBack(back + 1)}
          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-25"
        >
          <Before className="h-6 w-6" />
        </button>
        <p className="min-w-0 text-center" data-testid="report-period">
          <span className="block text-lg font-bold text-[var(--ink)]">{name ?? dates ?? "…"}</span>
          {name && <span className="block min-h-5 text-sm font-semibold text-[var(--ink-muted)]">{dates}</span>}
        </p>
        <button
          type="button"
          data-testid="report-after"
          aria-label={week ? (ar ? "الأسبوع اللي بعده" : "The week after") : ar ? "الشهر اللي بعده" : "The month after"}
          disabled={back === 0}
          onClick={() => setBack(back - 1)}
          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-25"
        >
          <After className="h-6 w-6" />
        </button>
      </div>

      {state === "failed" ? (
        <div style={TILE} className="flex items-center justify-between gap-3 p-5">
          <p role="alert" className="text-base font-bold text-[var(--ink)]">{ar ? "التقرير ماجاش" : "The report didn't load"}</p>
          <button type="button" onClick={() => void load()} className="btn-primary h-11 shrink-0 px-5 text-sm">{ar ? "جرّب تاني" : "Try again"}</button>
        </div>
      ) : !report ? (
        <div aria-hidden style={TILE} className="h-96 animate-pulse" />
      ) : (
        <div aria-busy={state === "loading"} className={cn("space-y-5 transition-opacity", state === "loading" && "opacity-50")}>
          <section>
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {tiles.map((t) => {
                const n = report.now[t.key];
                const diff = report.before ? n - report.before[t.key] : null;
                return (
                  <div key={t.key} data-testid={`report-${t.key}`} style={{ backgroundColor: t.bg, borderRadius: "20px" }} className="flex min-w-0 flex-col gap-2 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between gap-1">
                      <span style={{ color: t.ink }}>{t.icon}</span>
                      {diff !== null && (
                        <span
                          dir="ltr"
                          data-testid="diff"
                          style={{ color: diff > 0 ? "var(--positive)" : diff < 0 ? "var(--danger)" : "var(--ink-muted)" }}
                          className="tnum text-sm font-bold"
                        >
                          {diff > 0 ? `+${diff}` : diff < 0 ? `−${Math.abs(diff)}` : "="}
                        </span>
                      )}
                    </div>
                    <p className="tnum text-3xl font-extrabold leading-none text-[var(--ink)]">{n}</p>
                    <p className="text-sm font-bold text-[var(--ink-secondary)]">{t.label}</p>
                  </div>
                );
              })}
            </div>
            {report.before && <p className="mt-2 text-sm font-semibold text-[var(--ink-muted)]">{compared}</p>}
          </section>

          {report.now.visits === 0 ? (
            <p style={TILE} className="p-8 text-center text-base font-bold text-[var(--ink-muted)]">
              {ar ? "مفيش زيارات في الوقت ده" : "No visits in this time"}
            </p>
          ) : (
            <section style={TILE} className="p-5">
              <h2 className="sr-only">{ar ? "الزحمة بالساعة" : "Busy hours"}</h2>
              <HoursChart key={`${report.from}-${report.to}-${view ?? ""}`} hours={report.hours} locale={locale} />
            </section>
          )}

          {/* One person alone has nobody to be compared with */}
          {report.staff.length > 1 && (
            <section style={TILE} className="p-5" data-testid="report-staff">
              <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "مين ختم أكتر" : "Who stamped most"}</h2>
              <ul className="mt-3 space-y-3.5">
                {report.staff.map((s) => (
                  <li key={s.id}>
                    <p className="flex items-baseline justify-between gap-3 text-base font-bold text-[var(--ink)]">
                      <span className="min-w-0 truncate">
                        <bdi>{s.name}</bdi>
                        {s.owner && <span className="ms-1.5 text-sm font-semibold text-[var(--ink-muted)]">{ar ? "صاحب المحل" : "Owner"}</span>}
                      </span>
                      <span className="tnum shrink-0 text-[15px]">{s.stamps === 0 ? (ar ? "ماختمش" : "None") : s.stamps === 1 ? (ar ? "ختم واحد" : "1 stamp") : stampWord(s.stamps, locale)}</span>
                    </p>
                    <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[var(--bg-hover)]">
                      <div style={{ width: `${(s.stamps / topStamps) * 100}%`, backgroundColor: "var(--tile-lavender-ink)" }} className="h-full rounded-full" />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
