"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, ChevronDown, Gift, Loader2, MessageCircle, RefreshCw, Stamp, UserPlus } from "lucide-react";
import { cn } from "@/lib/cn";
import { useAppState } from "@/lib/design-context";
import { cairoDay, formatDayLabel, formatTime } from "@/lib/time-format";
import type { ActivityEvent, ActivityMember, Locale } from "@/lib/types";

const SOURCE_LABEL: Record<string, { ar: string; en: string }> = {
  counter_qr: { ar: "العميل عمل سكان لكود الكاونتر", en: "Client scanned the counter code" },
  staff_scan: { ar: "الموظف عمل سكان لكارت العميل", en: "Staff scanned the client's card" },
  phone: { ar: "بحث برقم الموبايل", en: "Looked up by phone number" },
  staff: { ar: "من لوحة المحل", en: "From the shop dashboard" },
  join_self: { ar: "أول ختم مع التسجيل", en: "First stamp on sign-up" },
  join_staff: { ar: "أول ختم مع التسجيل", en: "First stamp on sign-up" },
  self: { ar: "سجّل بنفسه من كود المحل", en: "Signed up from the shop code" },
};

const NOTIF_KIND: Record<string, { ar: string; en: string }> = {
  stamp_added: { ar: "إشعار «اتضاف ختم»", en: "“Stamp added” alert" },
  reward_unlocked: { ar: "إشعار «الهدية جاهزة»", en: "“Gift ready” alert" },
  inactivity_reminder: { ar: "تذكير بميعاده", en: "Come-back reminder" },
  miss_you: { ar: "رسالة «وحشتنا»", en: "“We miss you” message" },
  birthday: { ar: "تهنئة عيد ميلاد", en: "Birthday greeting" },
};

const STATUS_LABEL: Record<string, { ar: string; en: string; tone: "ok" | "wait" | "bad" | "muted" }> = {
  sent: { ar: "اتبعت", en: "Sent", tone: "ok" },
  queued: { ar: "في الطريق", en: "Queued", tone: "wait" },
  sending: { ar: "في الطريق", en: "Sending", tone: "wait" },
  failed: { ar: "فشل", en: "Failed", tone: "bad" },
  expired: { ar: "اشتراك الإشعارات انتهى", en: "Subscription expired", tone: "bad" },
  skipped: { ar: "العميل قافل الإشعارات", en: "Client muted alerts", tone: "muted" },
};

function label(map: Record<string, { ar: string; en: string }>, key: string | null | undefined, locale: Locale) {
  if (!key) return "";
  const hit = map[key];
  return hit ? (locale === "ar" ? hit.ar : hit.en) : key;
}

function roleLabel(role: string | null | undefined, locale: Locale) {
  if (role === "owner") return locale === "ar" ? "صاحب المحل" : "Owner";
  if (role === "staff") return locale === "ar" ? "موظف" : "Staff";
  return "";
}

function StatusPill({ status, locale }: { status?: string | null; locale: Locale }) {
  if (!status) return null;
  const s = STATUS_LABEL[status] ?? { ar: status, en: status, tone: "muted" as const };
  const colors =
    s.tone === "ok"
      ? { bg: "var(--positive-soft)", fg: "var(--positive)" }
      : s.tone === "wait"
        ? { bg: "var(--warning-soft)", fg: "var(--warning)" }
        : s.tone === "bad"
          ? { bg: "var(--danger-soft)", fg: "var(--danger)" }
          : { bg: "var(--bg-subtle)", fg: "var(--ink-muted)" };
  return (
    <span
      style={{ backgroundColor: colors.bg, color: colors.fg }}
      className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
    >
      {locale === "ar" ? s.ar : s.en}
    </span>
  );
}

function headline(e: ActivityEvent, locale: Locale) {
  const ar = locale === "ar";
  switch (e.kind) {
    case "stamp": {
      const n = e.delta ?? 1;
      if (ar) return n === 1 ? "اتضاف ختم" : `اتضاف ${n} أختام`;
      return n === 1 ? "Stamp added" : `${n} stamps added`;
    }
    case "redeem":
      if (e.details?.gift) return ar ? `استلم ${e.details.gift.title}` : `Got ${e.details.gift.title}`;
      return ar ? "استلم هديته" : "Redeemed a gift";
    case "join":
      return ar ? "عميل جديد" : "New client";
    case "notification":
      if (e.channel === "whatsapp") {
        if (e.notificationKind === "miss_you") return ar ? "«وحشتنا» على واتساب" : "“We miss you” on WhatsApp";
        return ar ? "تذكير على واتساب" : "WhatsApp reminder";
      }
      return label(NOTIF_KIND, e.notificationKind, locale);
  }
}

function EventIcon({ e }: { e: ActivityEvent }) {
  const map = {
    stamp: { Icon: Stamp, bg: "var(--tile-sky)" },
    redeem: { Icon: Gift, bg: "var(--tile-mint)" },
    join: { Icon: UserPlus, bg: "var(--tile-cream)" },
    notification: { Icon: e.channel === "whatsapp" ? MessageCircle : Bell, bg: "var(--bg-subtle)" },
  } as const;
  const { Icon, bg } = map[e.kind];
  return (
    <span
      style={{ backgroundColor: bg }}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink)]"
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

function DetailRow({ k, v }: { k: string; v: React.ReactNode }) {
  if (v == null || v === "") return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <dt style={{ color: "var(--ink-muted)" }} className="text-xs font-semibold">
        {k}
      </dt>
      <dd className="text-sm font-semibold text-[var(--ink)]">{v}</dd>
    </div>
  );
}

function EventRow({ e, locale }: { e: ActivityEvent; locale: Locale }) {
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const who = e.customerName || e.phone;
  const staffLine = e.memberName
    ? `${e.memberName}${e.memberRole ? ` · ${roleLabel(e.memberRole, locale)}` : ""}`
    : null;
  const status = e.kind === "notification" ? e.status : e.notification?.status;

  return (
    <li data-testid="activity-event" data-kind={e.kind} className="py-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 text-start"
      >
        <EventIcon e={e} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-[var(--ink)]">
            {headline(e, locale)}
            <span style={{ color: "var(--ink-secondary)" }} className="font-semibold">
              {" · "}
              {who}
            </span>
          </p>
          <p style={{ color: "var(--ink-muted)" }} className="truncate text-xs font-medium">
            <span dir="auto" className="tnum">{formatTime(e.at, locale)}</span>
            {staffLine && <> · {staffLine}</>}
            {e.notification && (
              <> · {ar ? "اتبعتله إشعار" : "alert sent"}</>
            )}
          </p>
        </div>
        <StatusPill status={status} locale={locale} />
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <dl
          data-testid="activity-details"
          style={{ backgroundColor: "var(--bg-subtle)" }}
          className="mt-2 space-y-1.5 rounded-xl p-3 ms-12"
        >
          <DetailRow k={ar ? "العميل" : "Client"} v={<span dir="ltr" className="bidi-ltr">{e.customerName ? `${e.customerName} · ${e.phone}` : e.phone}</span>} />
          {e.kind !== "notification" && (
            <DetailRow
              k={ar ? "مين عملها" : "Done by"}
              v={staffLine ?? (e.source === "counter_qr" || e.source === "self" ? (ar ? "العميل بنفسه" : "The client") : "—")}
            />
          )}
          {e.kind === "notification" && e.channel === "whatsapp" && (
            <DetailRow k={ar ? "مين بعته" : "Sent by"} v={staffLine ?? "—"} />
          )}
          {(e.kind === "stamp" || e.kind === "join") && (
            <DetailRow k={ar ? "الطريقة" : "How"} v={label(SOURCE_LABEL, e.source, locale)} />
          )}
          {e.kind === "stamp" && e.details?.services && e.details.services.length > 0 && (
            <DetailRow
              k={ar ? "الخدمات" : "Services"}
              v={e.details.services
                .map((x) => `${x.name}${x.qty > 1 ? ` ×${x.qty}` : ""} (+${x.stamps * x.qty})`)
                .join(ar ? "، " : ", ")}
            />
          )}
          {e.kind === "redeem" && e.details?.gift && (
            <DetailRow
              k={ar ? "الهدية" : "Gift"}
              v={`${e.details.gift.title} · ${e.details.gift.cost} ${ar ? "ختم" : "stamps"}`}
            />
          )}
          {e.kind === "stamp" && e.stampsAfter != null && (
            <DetailRow
              k={ar ? "رصيده بعدها" : "Balance after"}
              v={`${e.stampsAfter} ${ar ? "ختم" : "stamps"}${e.rewardsAfter ? (ar ? ` · ${e.rewardsAfter} هدية جاهزة` : ` · ${e.rewardsAfter} gift ready`) : ""}`}
            />
          )}
          {e.notification && (
            <>
              <DetailRow k={ar ? "الإشعار" : "Alert"} v={label(NOTIF_KIND, e.notification.kind, locale)} />
              <DetailRow k={ar ? "النص" : "Text"} v={e.notification.body || e.notification.title} />
              <DetailRow
                k={ar ? "وصل إمتى" : "Delivered"}
                v={
                  e.notification.sentAt
                    ? formatTime(e.notification.sentAt, locale)
                    : label(STATUS_LABEL, e.notification.status, locale)
                }
              />
            </>
          )}
          {e.kind === "notification" && (
            <>
              <DetailRow k={ar ? "النص" : "Text"} v={e.body || e.title} />
              <DetailRow
                k={ar ? "اتبعت إمتى" : "Sent at"}
                v={e.sentAt ? formatTime(e.sentAt, locale) : label(STATUS_LABEL, e.status, locale)}
              />
            </>
          )}
        </dl>
      )}
    </li>
  );
}

export function ActivityLog() {
  const state = useAppState();
  const locale = state.locale;
  const ar = locale === "ar";

  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [members, setMembers] = useState<ActivityMember[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [day, setDay] = useState("");
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError(false);
    const page = await state.getActivity({ memberId: memberId || null, day: day || null });
    if (id !== reqId.current) return;
    if (!page) {
      setError(true);
    } else {
      setEvents(page.events);
      setHasMore(page.hasMore);
      if (page.members.length) setMembers(page.members);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, day, state.getActivity]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    const last = events[events.length - 1];
    if (!last) return;
    setLoadingMore(true);
    const id = reqId.current;
    const page = await state.getActivity({ before: last.at, memberId: memberId || null, day: day || null });
    if (id === reqId.current && page) {
      setEvents((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.events.filter((p) => !seen.has(p.id))];
      });
      setHasMore(page.hasMore);
    }
    setLoadingMore(false);
  };

  const groups = useMemo(() => {
    const out: { day: string; label: string; items: ActivityEvent[] }[] = [];
    for (const e of events) {
      const d = cairoDay(e.at);
      const g = out[out.length - 1];
      if (g && g.day === d) g.items.push(e);
      else out.push({ day: d, label: formatDayLabel(e.at, locale), items: [e] });
    }
    return out;
  }, [events, locale]);

  return (
    <section id="activity" data-testid="activity-log" className="scroll-mt-24">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "سجل النشاط" : "Activity log"}</h2>
          <p style={{ color: "var(--ink-muted)" }} className="text-xs font-medium">
            {ar
              ? "كل ختم وهدية وعميل جديد وإشعار، بالوقت ومين عمله. دوس على أي سطر للتفاصيل."
              : "Every stamp, gift, new client and alert — with time and who did it. Tap a row for details."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="btn-secondary h-9 gap-1.5 px-3 text-xs"
          aria-label={ar ? "تحديث" : "Refresh"}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          <span>{ar ? "تحديث" : "Refresh"}</span>
        </button>
      </div>

      <div className="mb-2 flex flex-wrap gap-2">
        <select
          data-testid="activity-member"
          value={memberId}
          onChange={(e) => setMemberId(e.target.value)}
          className="field-input h-10 min-w-[150px] flex-1 px-3 text-sm font-semibold sm:flex-none"
          aria-label={ar ? "الموظف" : "Staff member"}
        >
          <option value="">{ar ? "كل الفريق" : "Everyone"}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {roleLabel(m.role, locale)}
            </option>
          ))}
        </select>
        <input
          data-testid="activity-day"
          type="date"
          value={day}
          max={cairoDay(new Date())}
          onChange={(e) => setDay(e.target.value)}
          className="field-input h-10 flex-1 px-3 text-sm font-semibold sm:flex-none"
          aria-label={ar ? "اليوم" : "Day"}
        />
        {(memberId || day) && (
          <button
            type="button"
            onClick={() => {
              setMemberId("");
              setDay("");
            }}
            className="h-10 px-2 text-xs font-bold text-[var(--ink-secondary)] underline"
          >
            {ar ? "شيل الفلتر" : "Clear"}
          </button>
        )}
      </div>

      {error ? (
        <p style={{ color: "var(--ink-muted)" }} className="py-8 text-center text-sm font-medium">
          {ar ? "معرفناش نجيب السجل. اتأكد من النت ودوس تحديث." : "Couldn't load the log. Check your connection and refresh."}
        </p>
      ) : loading && events.length === 0 ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-muted)]" />
        </div>
      ) : events.length === 0 ? (
        <p style={{ color: "var(--ink-muted)" }} className="py-8 text-center text-sm font-medium">
          {ar ? "مفيش نشاط هنا لسه" : "No activity here yet"}
        </p>
      ) : (
        <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")}>
          {groups.map((g) => (
            <div key={g.day}>
              <p
                style={{ color: "var(--ink-secondary)", backgroundColor: "var(--bg-sheet)" }}
                className="sticky top-0 z-[1] py-1 text-xs font-extrabold"
              >
                {g.label}
              </p>
              <ul className="divide-y divide-[var(--border)]">
                {g.items.map((e) => (
                  <EventRow key={e.id} e={e} locale={locale} />
                ))}
              </ul>
            </div>
          ))}
          {hasMore && (
            <button
              type="button"
              data-testid="activity-more"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="btn-secondary h-11 w-full text-sm"
            >
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{ar ? "اعرض أقدم" : "Show older"}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
