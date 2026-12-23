"use client";

import React, { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { PostLinks } from "@/components/admin/post-links";
import { Choice, Loading, LoadFailed, PageTitle, TILE } from "@/components/admin/ui";
import { Bars } from "@/components/reports/bars";
import { getVisitors, getVisitorsNow, type VisitorStats, type VisitorsNow } from "@/lib/api/visitors";
import { formatDayLabel, formatHour } from "@/lib/time-format";
import { personWord, placeText, pressText, share, shareText, sinceText, sourceText } from "@/lib/visitors-text";

const LIVE_MS = 5_000;
/** The counts below follow at a slower pace */
const COUNTS_EVERY = 6;
const FIRST = 6;

function Title({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-4 text-xl font-bold text-[var(--ink)]">{children}</h2>;
}

/** Names with a bar and a number each, the longest bar for the biggest */
function Lines({ rows, testId, top, ar }: { rows: { key: string; name: string; people: number; more?: string }[]; testId: string; top: number; ar: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul data-testid={testId} className="space-y-4">
        {(all ? rows : rows.slice(0, FIRST)).map((r) => (
          <li key={r.key} data-key={r.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-base font-bold text-[var(--ink)]">{r.name}</span>
              <span className="shrink-0 text-[15px] font-semibold text-[var(--ink-muted)]">
                {r.more && <span className="me-2">{r.more}</span>}
                <span className="tnum text-lg font-bold text-[var(--ink)]">{r.people}</span>
              </span>
            </div>
            <span aria-hidden className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
              <span style={{ width: r.people ? `max(6px, ${share(r.people, top)}%)` : 0 }} className="block h-full rounded-full bg-[var(--tile-lavender-ink)]" />
            </span>
          </li>
        ))}
      </ul>
      {!all && rows.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="mt-4 min-h-11 cursor-pointer text-[15px] font-bold text-[var(--ink)] underline underline-offset-4">
          {ar ? "وريني الباقي" : "Show the rest"}
        </button>
      )}
    </>
  );
}

/** Who has the landing page open this minute, and where on it they are */
function Live({ live, ar }: { live: VisitorsNow; ar: boolean }) {
  const n = live.now.length;
  return (
    <section data-testid="live" style={{ borderRadius: "var(--radius-tile)" }} className="bg-[#ffc629] p-5 text-[#2a1140]">
      <p className="flex items-center gap-2 text-base font-bold">
        <span aria-hidden className="relative flex h-3 w-3">
          {n > 0 && <span className="absolute inset-0 animate-ping rounded-full bg-[#2a1140] opacity-50 motion-reduce:animate-none" />}
          <span className={`relative h-3 w-3 rounded-full bg-[#2a1140] ${n ? "" : "opacity-30"}`} />
        </span>
        {ar ? "جوه الصفحة دلوقتي" : "On the page right now"}
      </p>
      <p data-testid="live-count" className="tnum mt-1 text-5xl font-bold leading-tight">
        {n}
      </p>
      {n > 0 && (
        <ul className="mt-3 divide-y divide-[#2a1140]/15 border-t border-[#2a1140]/15">
          {live.now.slice(0, 8).map((v) => (
            <li key={v.id} data-testid="live-row" className="flex min-h-14 items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="block text-base font-bold">{placeText(v.section, ar)}</span>
                <span className="block truncate text-[15px] font-semibold opacity-80">{v.link ? <bdi>{v.link}</bdi> : sourceText(v.source, ar)}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-[15px] font-semibold">
                {v.whatsapp && <MessageCircle role="img" aria-label={ar ? "داس واتساب" : "Pressed WhatsApp"} className="h-5 w-5" />}
                {sinceText(v.since, ar)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function When({ stats, days, ar }: { stats: VisitorStats; days: number; ar: boolean }) {
  const locale = ar ? "ar" : "en";
  const [picked, setPicked] = useState<string | null>(null);
  const bars =
    days === 1
      ? Array.from({ length: 24 }, (_, h) => ({ key: String(h), value: stats.hours[h] ?? 0, name: formatHour(h, locale), long: formatHour(h, locale) }))
      : stats.days.map((d) => ({
          key: d.day,
          value: d.people,
          name: new Date(`${d.day}T12:00:00Z`).toLocaleDateString(ar ? "ar-EG" : "en-GB", { timeZone: "UTC", ...(days === 7 ? { weekday: "short" } : { day: "numeric", month: "numeric" }) }),
          long: formatDayLabel(`${d.day}T12:00:00Z`, locale),
        }));
  const top = bars.reduce((a, b) => (b.value > a.value ? b : a));
  const shown = bars.find((b) => b.key === picked) ?? top;
  return (
    <section className={`${TILE} p-5`} data-testid="visitors-when">
      <p aria-live="polite" className="text-lg font-bold text-[var(--ink)]">
        {shown === top && (ar ? "أكتر وقت: " : "Busiest: ")}
        {shown.long}
        <span className="ms-2 text-base font-semibold text-[var(--ink-muted)]">{personWord(shown.value, ar)}</span>
      </p>
      <Bars bars={bars.map((b) => ({ ...b, say: personWord(b.value, ar) }))} shown={shown.key} onPick={setPicked} />
    </section>
  );
}

/** The landing page's visitors: who is there now, how many came, where they stop, what they press, and which post brought them. */
export default function AdminVisitorsPage() {
  const { ar, version } = useAdmin();
  const [days, setDays] = useState(1);
  const [live, setLive] = useState<VisitorsNow | null>(null);
  const [stats, setStats] = useState<{ days: number; data: VisitorStats } | null>(null);
  const [failed, setFailed] = useState(false);
  const [beat, setBeat] = useState(0);
  const ticks = useRef(0);

  // The page's own clock: who is here now every few seconds, the counts every half a minute
  useEffect(() => {
    let gone = false;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await getVisitorsNow();
      if (!gone && res.ok) setLive(res.data);
    };
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void look();
      ticks.current += 1;
      if (ticks.current % COUNTS_EVERY === 0) setBeat((b) => b + 1);
    }, LIVE_MS);
    const onShow = () => {
      if (document.visibilityState === "visible") {
        void look();
        setBeat((b) => b + 1);
      }
    };
    void look();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      gone = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [version]);

  useEffect(() => {
    let gone = false;
    void getVisitors(days).then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setStats({ days, data: res.data });
    });
    return () => {
      gone = true;
    };
  }, [days, version, beat]);

  if (!stats) return failed ? <LoadFailed ar={ar} onRetry={() => setBeat((b) => b + 1)} /> : <Loading />;

  const { data } = stats;
  const { entered, scrolled, price, whatsapp, signup } = data.steps;
  const steps = [
    { key: "entered", name: ar ? "دخلوا" : "Opened the page", people: entered },
    { key: "scrolled", name: ar ? "نزلوا لتحت" : "Scrolled down", people: scrolled },
    { key: "price", name: ar ? "شافوا السعر" : "Saw the price", people: price },
    { key: "whatsapp", name: ar ? "داسوا واتساب" : "Pressed WhatsApp", people: whatsapp },
    { key: "signup", name: ar ? "سجّلوا محلهم" : "Signed up", people: signup },
  ];
  const presses = data.clicks.flatMap((c) => {
    const name = pressText(c.key, ar);
    return name ? [{ key: c.key, name, people: c.people }] : [];
  });
  const stopped = data.stopped.map((s) => ({ key: String(s.section), name: placeText(s.section, ar), people: s.people }));
  const worst = stopped.reduce<(typeof stopped)[number] | null>((a, b) => (!a || b.people > a.people ? b : a), null);
  const before =
    stats.days === 1
      ? ar ? `امبارح لحد دلوقتي: ${data.before}` : `Yesterday by now: ${data.before}`
      : stats.days === 7
        ? ar ? `الأسبوع اللي قبله: ${data.before}` : `The week before: ${data.before}`
        : ar ? `الـ 30 يوم اللي قبلهم: ${data.before}` : `The 30 days before: ${data.before}`;

  return (
    <div data-testid="admin-visitors" className="space-y-8">
      <div>
        <PageTitle>{ar ? "زوار الصفحة" : "Visitors"}</PageTitle>
        {live && <Live live={live} ar={ar} />}
      </div>

      <div className="space-y-3">
        <Choice
          label={ar ? "المدة" : "Period"}
          testId="visitors-days"
          value={days}
          options={[
            { value: 1, label: ar ? "النهارده" : "Today" },
            { value: 7, label: ar ? "7 أيام" : "7 days" },
            { value: 30, label: ar ? "30 يوم" : "30 days" },
          ]}
          onPick={setDays}
        />
        {failed && <LoadFailed ar={ar} onRetry={() => setBeat((b) => b + 1)} />}
        {entered === 0 ? (
          <p data-testid="visitors-none" className={`${TILE} px-5 py-12 text-center text-base font-semibold text-[var(--ink-muted)]`}>
            {stats.days === 1 ? (ar ? "لسه محدش دخل النهارده" : "Nobody came yet today") : ar ? "محدش دخل في المدة دي" : "Nobody came in this time"}
            <span className="mt-1 block">{before}</span>
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            <section className={`${TILE} p-5`} data-testid="steps">
              <ol className="space-y-4">
                {steps.map((s, i) => (
                  <li key={s.key} data-key={s.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-base font-bold text-[var(--ink)]">{s.name}</span>
                      <span className="flex shrink-0 items-baseline gap-2.5">
                        {i > 0 && <span dir="ltr" className="tnum text-[15px] font-semibold text-[var(--ink-muted)]">{shareText(s.people, entered)}</span>}
                        <span className={`tnum font-bold text-[var(--ink)] ${i === 0 ? "text-3xl" : "text-xl"}`}>{s.people}</span>
                      </span>
                    </div>
                    <span aria-hidden className="mt-1.5 block h-5 overflow-hidden rounded-lg bg-[var(--border)]">
                      <span style={{ width: s.people ? `max(8px, ${share(s.people, entered)}%)` : 0 }} className="block h-full rounded-lg bg-[#ffc629]" />
                    </span>
                    {i === 0 && <p className="mt-1.5 text-[15px] font-semibold text-[var(--ink-muted)]">{before}</p>}
                  </li>
                ))}
              </ol>
            </section>
            <When key={stats.days} stats={data} days={stats.days} ar={ar} />
            {worst && (
              <section className={`${TILE} p-5`}>
                <Title>{ar ? "بيمشوا من فين؟" : "Where they leave"}</Title>
                <Lines rows={stopped} testId="stopped" top={worst.people} ar={ar} />
              </section>
            )}
            <section className={`${TILE} p-5`}>
              <Title>{ar ? "جم منين؟" : "Where they came from"}</Title>
              <Lines
                rows={data.sources.map((s) => ({ key: s.source, name: sourceText(s.source, ar), people: s.people, more: s.whatsapp ? (ar ? `${s.whatsapp} واتساب` : `${s.whatsapp} WhatsApp`) : undefined }))}
                testId="sources"
                top={data.sources[0]?.people ?? 0}
                ar={ar}
              />
            </section>
            {presses.length > 0 && (
              <section className={`${TILE} p-5`}>
                <Title>{ar ? "داسوا على إيه؟" : "What they pressed"}</Title>
                <Lines rows={presses} testId="presses" top={presses[0].people} ar={ar} />
              </section>
            )}
          </div>
        )}
      </div>

      <PostLinks beat={beat} />
    </div>
  );
}
