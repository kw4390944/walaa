"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarClock, Eye, KeyRound, Mail, Pause, Phone, Play, Undo2 } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Story, TalkBox } from "@/components/admin/follow-tools";
import { LinkBox } from "@/components/admin/link-box";
import { PaymentRow } from "@/components/admin/payment-row";
import { Label, Loading, LoadFailed, Problem, StatusPill, TILE, TILE_BUTTON, WhatsAppLink } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { IndustryEmblem } from "@/components/industry-icons";
import { activeText, adminError, day, dayCount, lengthOf, methodLabel, standing, waLink } from "@/lib/admin-text";
import { allowShopView, getAdminShop, makePasswordLink, resumeShop, setEndDate, suspendShop, undoRenewal, type ShopDetails } from "@/lib/api/admin";
import { FEATURE_LABELS } from "@/lib/catalog";
import { formatPhoneLocal, normalizeEgyptPhone } from "@/lib/domain";
import { openShopView } from "@/lib/shop-view";
import { cairoDay, describeAgo } from "@/lib/time-format";
import type { FeatureKey } from "@/lib/types";

type Box = "stop" | "date" | "undo" | "password";

/** One shop: its subscription and payments, is it working, and its owner. */
export default function AdminShopPage() {
  const id = String(useParams().id);
  const { ar, version, changed, renew, say } = useAdmin();
  const [data, setData] = useState<ShopDetails | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ token: string; days: number } | null>(null);

  useEffect(() => {
    let gone = false;
    void getAdminShop(id).then((res) => {
      if (gone) return;
      setFailed(res.ok ? null : res.code);
      if (res.ok) setData(res.data);
    });
    return () => {
      gone = true;
    };
  }, [id, version, attempt]);

  const Back = ar ? ArrowRight : ArrowLeft;
  const back = (
    <Link href="/admin/shops" className="mb-4 inline-flex min-h-11 items-center gap-2 text-[15px] font-bold text-[var(--ink-secondary)]">
      <Back className="h-4.5 w-4.5" />
      {ar ? "المحلات" : "Shops"}
    </Link>
  );
  if (failed === "OWNER_NOT_FOUND" || (failed && !/^[0-9a-f-]{36}$/i.test(id))) {
    return (
      <div>
        {back}
        <p className={`${TILE} px-5 py-12 text-center text-lg font-bold text-[var(--ink)]`}>{ar ? "المحل ده مش موجود" : "This shop doesn't exist"}</p>
      </div>
    );
  }
  if (failed) return <LoadFailed ar={ar} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <Loading />;

  const s = data.shop;
  const running = s.status === "active" || s.status === "ending";
  const stopped = s.status === "suspended";
  const last = data.payments.find((p) => p.id === data.undoId);

  const open = (b: Box) => {
    setError(null);
    setInvite(null);
    if (b === "date") setDate(cairoDay(s.accessExpiresAt ?? new Date()));
    setBox(b);
  };
  /** Runs one change, says what happened and closes the box */
  const run = async (call: () => Promise<{ ok: true } | { ok: false; code: string }>, saved: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await call();
    setBusy(false);
    if (!res.ok) {
      if (box) setError(adminError(res.code, ar));
      else say(adminError(res.code, ar));
      return;
    }
    setBox(null);
    say(saved);
    changed();
  };
  const makeLink = async () => {
    setBusy(true);
    setError(null);
    const res = await makePasswordLink(id);
    setBusy(false);
    if (res.ok) setInvite(res.data);
    else setError(adminError(res.code, ar));
  };

  const look = async () => {
    if (busy) return;
    setBusy(true);
    const res = await allowShopView(id);
    setBusy(false);
    if (res.ok) openShopView({ ownerId: id, shopName: s.shopName });
    else say(adminError(res.code, ar));
  };
  // What they are on: the last renewal's length and how it was paid
  const plan = data.payments.find((p) => !p.undoneAt);
  const has = (Object.keys(FEATURE_LABELS) as FeatureKey[]).filter((k) => s.features[k]).map((k) => FEATURE_LABELS[k][ar ? "ar" : "en"]);

  const phone = s.phoneWa ? normalizeEgyptPhone(s.phoneWa) : null;
  const small = `${TILE_BUTTON} min-h-12 px-3 text-[15px]`;
  const fact = (label: string, value: string, bad = false) => (
    <div className="px-1 text-center">
      <dt className="text-[13px] font-bold text-[var(--ink-muted)]">{label}</dt>
      <dd className={`mt-0.5 text-base font-bold ${bad ? "text-[var(--danger)]" : "text-[var(--ink)]"}`}>{value}</dd>
    </div>
  );
  const sheet = (title: string, body: React.ReactNode, action?: { label: string; onClick: () => void; danger?: boolean; testId: string }) => (
    <Sheet title={title} onClose={() => setBox(null)} closeLabel={ar ? "إقفل" : "Close"} testId={`shop-${box}`}>
      <div className="space-y-5">
        {body}
        {error && <Problem>{error}</Problem>}
        {action && (
          <button type="button" disabled={busy} data-testid={action.testId} onClick={action.onClick} style={action.danger ? { backgroundColor: "#dc2626", color: "#fff" } : undefined} className="btn-primary min-h-[60px] w-full text-lg">
            {action.label}
          </button>
        )}
      </div>
    </Sheet>
  );
  const say2 = (text: string) => <p className="text-lg font-semibold leading-relaxed text-[var(--ink)]">{text}</p>;

  return (
    <div className="mx-auto max-w-2xl" data-testid="admin-shop">
      {back}
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--tile-lavender)] text-[var(--tile-lavender-ink)]">
          <IndustryEmblem category={s.category} className="h-7 w-7" />
        </span>
        <h1 className="min-w-0 flex-1 text-2xl font-bold leading-snug text-[var(--ink)] sm:text-3xl">{s.shopName}</h1>
        <StatusPill status={s.status} ar={ar} />
      </div>

      <section className={`${TILE} mt-6 space-y-4 p-5`}>
        <div>
          <p data-testid="shop-standing" className="text-2xl font-bold text-[var(--ink)]">
            {standing(s, ar)}
          </p>
          {running && <p data-testid="shop-until" className="mt-1 text-base font-semibold text-[var(--ink-secondary)]">{ar ? `لحد يوم ${day(s.accessExpiresAt!, ar)}` : `Until ${day(s.accessExpiresAt!, ar)}`}</p>}
        </div>
        {stopped && s.suspendedDays > 0 && (
          <button type="button" disabled={busy} data-testid="shop-resume" onClick={() => void run(() => resumeShop(id), ar ? "رجع يشتغل" : "Working again")} className="btn-primary min-h-14 w-full text-lg">
            <Play className="h-5 w-5" />
            {ar ? "رجّعه يشتغل" : "Resume"}
          </button>
        )}
        <button type="button" data-testid="shop-renew" onClick={() => renew(s)} className={`${stopped && s.suspendedDays > 0 ? TILE_BUTTON : "btn-primary"} min-h-14 w-full text-lg`}>
          {s.status === "new" ? (ar ? "فعّله" : "Activate") : ar ? "جدّد" : "Renew"}
        </button>
        {running && s.phoneWa && (
          <WhatsAppLink href={waLink(s.phoneWa, activeText(s, ar))} testId="shop-confirm">
            {ar ? "ابعتله إنه شغّال" : "Tell them it's active"}
          </WhatsAppLink>
        )}
        {running && (
          <button type="button" disabled={busy} data-testid="shop-view" onClick={() => void look()} className={`${TILE_BUTTON} min-h-14 w-full text-base`}>
            <Eye className="h-5 w-5" />
            {ar ? "افتح لوحته (للفرجة بس)" : "See their dashboard (view only)"}
          </button>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {!stopped && s.status !== "new" && (
            <button type="button" data-testid="shop-date" onClick={() => open("date")} className={small}>
              <CalendarClock className="h-4.5 w-4.5" />
              {ar ? "غيّر التاريخ" : "Change date"}
            </button>
          )}
          {last && (
            <button type="button" data-testid="shop-undo" onClick={() => open("undo")} className={small}>
              <Undo2 className="h-4.5 w-4.5" />
              {ar ? "رجّع آخر تجديد" : "Undo renewal"}
            </button>
          )}
          {running && (
            <button type="button" data-testid="shop-stop" onClick={() => open("stop")} className={`${small} !text-[var(--danger)]`}>
              <Pause className="h-4.5 w-4.5" />
              {ar ? "وقّفه" : "Stop"}
            </button>
          )}
        </div>
      </section>

      <dl className={`${TILE} mt-3 grid grid-cols-2 gap-y-4 px-3 py-4 sm:grid-cols-4`} data-testid="shop-use">
        {fact(ar ? "آخر ختم" : "Last stamp", s.lastStampAt ? describeAgo(s.lastStampAt, ar ? "ar" : "en") : ar ? "مفيش" : "None", s.idle)}
        {fact(ar ? "أختام الأسبوع" : "This week", String(s.stampsWeek), s.idle)}
        {fact(ar ? "الزباين" : "Customers", String(s.clientCount))}
        {fact(ar ? "الموظفين" : "Staff", String(data.staffCount))}
      </dl>

      <div className={`${TILE} mt-3 px-5 py-4`} data-testid="shop-plan">
        <p className="text-[13px] font-bold text-[var(--ink-muted)]">{ar ? "نوع الاشتراك" : "Subscription"}</p>
        <p className="mt-0.5 text-base font-bold text-[var(--ink)]">{plan ? [lengthOf(plan.days, ar), plan.verified ? methodLabel(plan, ar) : ""].filter(Boolean).join(" · ") : ar ? "لسه مااشتركش" : "None yet"}</p>
        {has.length > 0 && <p className="mt-0.5 text-[15px] font-semibold text-[var(--ink-secondary)]">{has.join(ar ? "، " : ", ")}</p>}
      </div>

      {s.contactId && (
        <>
          <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "المتابعة" : "Follow-up"}</h2>
          <div className={`${TILE} p-5`}>
            <TalkBox contactId={s.contactId} stage={s.stage ?? "new"} followUpOn={s.followUpOn} onChange={changed} />
          </div>
        </>
      )}

      <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "الدفعات" : "Payments"}</h2>
      {data.payments.length ? (
        <ul className={`${TILE} divide-y divide-[var(--border)] px-5`} data-testid="shop-payments">
          {data.payments.map((p) => (
            <PaymentRow key={p.id} p={p} showShop={false} />
          ))}
        </ul>
      ) : (
        <p className={`${TILE} px-5 py-8 text-center text-base font-semibold text-[var(--ink-muted)]`}>{ar ? "لسه مادفعش" : "No payments yet"}</p>
      )}

      <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "صاحب المحل" : "Owner"}</h2>
      <div className={`${TILE} px-5 py-3`}>
        <p className="py-2 text-lg font-bold text-[var(--ink)]">{s.ownerName}</p>
        {s.phoneWa && (
          <a href={`tel:${phone ?? s.phoneWa}`} className="flex min-h-12 items-center gap-3 text-base font-semibold text-[var(--ink)]">
            <Phone className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
            <span dir="ltr" className="tnum">
              {phone ? formatPhoneLocal(phone) : s.phoneWa}
            </span>
          </a>
        )}
        <p className="flex min-h-12 items-center gap-3 text-base font-semibold text-[var(--ink)]">
          <Mail className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
          <span dir="ltr" className="min-w-0 break-all">
            {s.email}
          </span>
        </p>
        {s.emailWaiting && (
          <p data-testid="email-waiting" className="-mt-2 pb-2 ps-8 text-[15px] font-bold text-[var(--danger)]">
            {ar ? "لسه ماأكدش الإيميل" : "Email not confirmed yet"}
          </p>
        )}
        <p className="pb-3 text-[15px] font-semibold text-[var(--ink-muted)]">
          {ar ? "سجّل" : "Joined"} {day(s.createdAt, ar)}
          {data.lastLoginAt && <> · {ar ? "آخر دخول" : "last sign-in"} {describeAgo(data.lastLoginAt, ar ? "ar" : "en")}</>}
        </p>
        <button type="button" data-testid="shop-password" onClick={() => open("password")} className={`${small} mb-2 w-full`}>
          <KeyRound className="h-4.5 w-4.5" />
          {ar ? "نسي كلمة المرور" : "Forgot the password"}
        </button>
      </div>

      <h2 className="mb-3 mt-8 text-xl font-bold text-[var(--ink)]">{ar ? "اللي حصل" : "What happened"}</h2>
      <div className={`${TILE} px-5 py-1`}>
        <Story events={data.timeline} onChange={changed} />
      </div>

      {box === "stop" &&
        sheet(ar ? "متأكد؟" : "Are you sure?", say2(ar ? `"${s.shopName}" هيقف دلوقتي. الأيام الباقية هتفضل محفوظة لحد ما ترجّعه.` : `"${s.shopName}" stops now. The days left are kept until you resume it.`), {
          label: ar ? "أيوه، وقّفه" : "Yes, stop it",
          danger: true,
          testId: "stop-yes",
          onClick: () => void run(() => suspendShop(id), ar ? "المحل اتوقّف" : "Stopped"),
        })}
      {box === "undo" &&
        last &&
        sheet(
          ar ? "ترجّع آخر تجديد؟" : "Undo the last renewal?",
          say2(ar ? `تجديد ${lengthOf(last.days, ar)} يوم ${day(last.grantedAt, ar)} هيتشال من مدة المحل ومن الفلوس.` : `The ${lengthOf(last.days, ar)} renewal of ${day(last.grantedAt, ar)} comes off the shop's time and the money.`),
          { label: ar ? "أيوه، رجّعه" : "Yes, undo it", danger: true, testId: "undo-yes", onClick: () => void run(() => undoRenewal(last.id), ar ? "اترجّع" : "Undone") },
        )}
      {box === "date" &&
        sheet(
          ar ? "الاشتراك لحد يوم" : "Subscription until",
          <div>
            <Label htmlFor="end-date">{ar ? "آخر يوم" : "Last day"}</Label>
            <input id="end-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input tnum h-14 w-full px-4 text-lg font-bold" />
            {date && date < cairoDay(new Date()) && <p className="mt-3 text-[15px] font-bold text-[var(--danger)]">{ar ? "اليوم ده فات، فالمحل هيقف دلوقتي." : "That day has passed, so the shop stops now."}</p>}
          </div>,
          { label: ar ? "احفظ" : "Save", testId: "date-save", onClick: () => (date ? void run(() => setEndDate(id, date), ar ? "التاريخ اتغيّر" : "Date changed") : setError(adminError("INVALID_DATE", ar))) },
        )}
      {box === "password" &&
        sheet(
          ar ? "كلمة مرور جديدة" : "New password",
          invite ? (
            <LinkBox token={invite.token} days={invite.days} shopName={s.shopName} phone={s.phoneWa} isNew={false} ar={ar} />
          ) : (
            say2(ar ? `رابط يفتحه صاحب المحل ويختار كلمة مرور جديدة بنفسه. شغّال ${dayCount(2, ar)}.` : "A link the owner opens to choose a new password. It works for 2 days.")
          ),
          invite ? undefined : { label: ar ? "اعمل الرابط" : "Make the link", testId: "make-link", onClick: () => void makeLink() },
        )}
    </div>
  );
}
