"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, Gift, QrCode, Search, Undo2, UserPlus, UserRound } from "lucide-react";
import { useAppState } from "@/lib/design-context";
import { extractStampCode, ScanGate } from "@/lib/scan-gate";
import { counterError, forName, stampWord } from "@/lib/counter-text";
import { flushPushQueue } from "@/lib/push-client";
import {
  addCustomer,
  cardOf,
  findByCode,
  getCard,
  giveGift,
  giveReward,
  giveStamp,
  myDay,
  newRequestId,
  readCard,
  readStamp,
  undo,
  type CounterCard,
  type MyDay,
  type StampDone,
} from "@/lib/api/staff";
import type { Business, ServicePick } from "@/lib/types";
import { MyBranch } from "./branches/my-branch";
import { CustomerPanel, personName, readyGifts, type ReadyGift } from "./counter/customer-panel";
import { feedback, listenForFirstTap } from "./counter/feedback";
import { FindCustomer } from "./counter/find-customer";
import { MyDayList } from "./counter/my-day";
import { MyProfile } from "./counter/my-profile";
import { NewCustomer } from "./counter/new-customer";
import { QrCamera } from "./counter/qr-camera";
import { FailScreen, ResultScreen, type Outcome } from "./counter/result-screen";
import { Sheet } from "./counter/sheet";
import { ShopCode } from "./counter/shop-code";

const RESULT_MS = 2000;
const UNDO_STAMP_MS = 5000;
const UNDO_GIFT_MS = 10_000;
/** A ready gift stays reachable under the camera for this long */
const KEEP_GIFT_MS = 30_000;
const NOTE_MS = 2800;

interface StampJob {
  code?: string;
  card?: CounterCard;
  services?: ServicePick[];
  confirm?: boolean;
  requestId: string;
}

type Panel =
  | { kind: "find" }
  | { kind: "code" }
  | { kind: "new" }
  | { kind: "day" }
  | { kind: "me" }
  | { kind: "customer"; card: CounterCard; note?: string | null };

type Question =
  | { kind: "again"; job: StampJob; card: CounterCard; minutes: number | null }
  | { kind: "gift"; card: CounterCard; gift: ReadyGift; requestId: string };

interface Last {
  outcome: Outcome;
  card: CounterCard;
  undoUntil: number;
  keepUntil: number;
}

/**
 * The counter: the camera first, everything else one tap away.
 * Nothing says "done" before the server has said so.
 */
export function StaffView({ business: businessProp }: { business?: Business; embedded?: boolean }) {
  const state = useAppState();
  const { can, viewer, applyServerCard } = state;
  const business = businessProp ?? state.activeBusiness;
  const locale = state.locale;
  const ar = locale === "ar";
  const service = business.stampMode === "service";
  const canStamp = can("stamp");
  const canRedeem = can("redeem");
  const canAdd = can("add_customers");
  const canScan = canStamp || canRedeem;
  const closeLabel = ar ? "إغلاق" : "Close";

  const [panel, setPanel] = useState<Panel | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [result, setResult] = useState<Outcome | null>(null);
  const [last, setLast] = useState<Last | null>(null);
  const [failed, setFailed] = useState<{ retry: () => void } | null>(null);
  const [note, setNote] = useState<{ tone: "bad" | "ok"; text: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [day, setDay] = useState<MyDay | null>(null);
  const [dayFailed, setDayFailed] = useState(false);

  // ------------------------------------------------------------------ small tools
  const say = useCallback((tone: "bad" | "ok", text: string) => setNote({ tone, text }), []);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), NOTE_MS);
    return () => window.clearTimeout(t);
  }, [note]);

  const loadDay = useCallback(async () => {
    if (!canScan) return;
    setDayFailed(false);
    const d = await myDay();
    if (d) setDay(d);
    else setDayFailed(true);
  }, [canScan]);
  useEffect(() => {
    void loadDay();
  }, [loadDay]);

  // The strip under the camera counts its own seconds, and goes away by itself
  useEffect(() => {
    if (!last) return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= Math.max(last.undoUntil, last.keepUntil)) setLast(null);
    }, 250);
    return () => window.clearInterval(t);
  }, [last]);

  // The full-screen answer leaves by itself, except when a gift is waiting for a decision
  useEffect(() => {
    if (!result || (result.kind === "stamp" && result.gift !== null)) return;
    const t = window.setTimeout(() => setResult(null), RESULT_MS);
    return () => window.clearTimeout(t);
  }, [result]);

  // The customer's phone hears about it once the undo time is over
  const pushTimer = useRef(0);
  const pushLater = useCallback((ms: number) => {
    window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(flushPushQueue, ms);
  }, []);

  // ------------------------------------------------------------------ stamping
  const gate = useRef(new ScanGate());
  const busyRef = useRef(false);
  useEffect(listenForFirstTap, []);

  /** Scans whose answer never came: the next try must not count twice */
  const openIds = useRef(new Map<string, string>());

  const showStamp = useCallback(
    (done: StampDone) => {
      const { card } = done;
      applyServerCard(card.row, true);
      const gifts = readyGifts(card, business, locale);
      const gift = service ? done.gift : done.earned ? (gifts[gifts.length - 1]?.title ?? (ar ? "هدية" : "Gift")) : null;
      const outcome: Outcome = {
        kind: "stamp",
        cardId: card.id,
        name: personName(card),
        stamps: card.stamps,
        required: service ? 0 : card.required,
        extra: done.double
          ? ar
            ? "النهارده الختم بختمين"
            : "Double stamps today"
          : done.delta > 1
            ? `+ ${stampWord(done.delta, locale)}`
            : null,
        txId: done.txId,
        gift,
      };
      const t = Date.now();
      setNow(t);
      setResult(outcome);
      setLast({ outcome, card, undoUntil: t + UNDO_STAMP_MS, keepUntil: canRedeem && gifts.length ? t + KEEP_GIFT_MS : 0 });
      setNote(null);
      feedback("ok");
      pushLater(UNDO_STAMP_MS + 1000);
      if (!done.repeated) setDay((d) => (d ? { ...d, count: d.count + 1 } : d));
    },
    [applyServerCard, business, locale, service, ar, canRedeem, pushLater],
  );

  const stamp = useCallback(
    async (job: StampJob) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setQuestion(null);
      setFailed(null);
      setSaving(ar ? "بيتسجّل…" : "Saving…");
      const res = await giveStamp({
        code: job.card ? undefined : job.code,
        cardId: job.card?.id,
        services: job.services,
        confirm: job.confirm,
        requestId: job.requestId,
      });
      busyRef.current = false;
      setSaving(null);
      const settle = (s: "done" | "failed") => job.code && gate.current.settle(job.code, s);
      const card = cardOf(res) ?? job.card ?? null;

      if (res.ok) {
        settle("done");
        if (job.code) openIds.current.delete(job.code);
        setPanel(null);
        showStamp(readStamp(res.data));
        return;
      }
      if (res.code === "COOLDOWN" && card) {
        settle("done");
        const at = res.data?.last_stamp_at ? Date.parse(String(res.data.last_stamp_at)) : NaN;
        setQuestion({
          kind: "again",
          job: { ...job, card },
          card,
          minutes: Number.isNaN(at) ? null : Math.max(0, Math.round((Date.now() - at) / 60_000)),
        });
        feedback("bad");
        return;
      }
      if (res.code === "PICK_SERVICE" && card) {
        settle("done");
        setPanel({ kind: "customer", card });
        return;
      }
      settle("failed");
      feedback("bad");
      if (res.code === "NETWORK" || res.code === "FAILED") {
        if (job.code) openIds.current.set(job.code, job.requestId);
        setFailed({ retry: () => void stamp(job) });
      } else say("bad", counterError(res.code, locale));
    },
    [ar, locale, say, showStamp],
  );

  const openCard = useCallback(
    async (load: () => ReturnType<typeof getCard>, code?: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setSaving(ar ? "ثانية واحدة…" : "One second…");
      const res = await load();
      busyRef.current = false;
      setSaving(null);
      if (code) gate.current.settle(code, res.ok ? "done" : "failed");
      const card = cardOf(res);
      if (res.ok && card) setPanel({ kind: "customer", card });
      else {
        feedback("bad");
        say("bad", res.ok || res.code === "NETWORK" ? (ar ? "النت مش واصل" : "No connection") : counterError(res.code, locale));
      }
    },
    [ar, locale, say],
  );

  const covered = panel !== null || question !== null || result !== null || failed !== null;
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const onSee = useCallback(
    (text: string) => {
      const code = extractStampCode(text);
      const key = code ?? "?";
      if (coveredRef.current || busyRef.current) {
        gate.current.touch(key);
        return;
      }
      if (!gate.current.take(key)) return;
      if (!code) {
        gate.current.settle(key, "failed");
        feedback("bad");
        say("bad", counterError("INVALID_CODE", locale));
        return;
      }
      if (canStamp) void stamp({ code, requestId: openIds.current.get(code) ?? newRequestId() });
      else void openCard(() => findByCode(code), code);
    },
    [canStamp, locale, openCard, say, stamp],
  );

  // /dashboard/stamp?card=<id>: the owner pressed "stamp" on a customer's page
  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current || !canScan) return;
    const id = new URLSearchParams(window.location.search).get("card");
    if (!id) return;
    openedRef.current = true;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (/^[0-9a-f-]{36}$/i.test(id)) void openCard(() => getCard(id));
  }, [canScan, openCard]);

  // ------------------------------------------------------------------ gifts
  const give = async (q: Extract<Question, { kind: "gift" }>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setQuestion(null);
    setFailed(null);
    setSaving(ar ? "بيتسجّل…" : "Saving…");
    const res =
      q.gift.cost !== null && q.gift.id
        ? await giveGift(q.card.id, q.gift.id, q.requestId)
        : await giveReward(q.card.id, q.gift.id, q.requestId);
    busyRef.current = false;
    setSaving(null);
    if (!res.ok) {
      feedback("bad");
      if (res.code === "NETWORK" || res.code === "FAILED") setFailed({ retry: () => void give(q) });
      else {
        // The screen was behind: show the card as it is now
        const fresh = cardOf(res);
        if (fresh && panel?.kind === "customer") setPanel({ kind: "customer", card: fresh });
        say("bad", counterError(res.code, locale));
      }
      return;
    }
    const card = cardOf(res) ?? q.card;
    applyServerCard(card.row);
    const outcome: Outcome = {
      kind: "gift",
      cardId: card.id,
      name: personName(card),
      title: q.gift.title,
      txId: res.data.transaction_id ? String(res.data.transaction_id) : null,
    };
    const t = Date.now();
    setNow(t);
    setPanel(null);
    setResult(outcome);
    setLast({ outcome, card, undoUntil: t + UNDO_GIFT_MS, keepUntil: 0 });
    feedback("ok");
  };

  const askGift = (card: CounterCard, gift: ReadyGift) => setQuestion({ kind: "gift", card, gift, requestId: newRequestId() });
  const openGifts = (card: CounterCard) => {
    setResult(null);
    const gifts = readyGifts(card, business, locale);
    if (gifts.length === 1) askGift(card, gifts[0]);
    else setPanel({ kind: "customer", card });
  };

  // ------------------------------------------------------------------ undo
  const takeBack = async (txId: string, gift: boolean) => {
    setResult(null);
    setSaving(ar ? "بنرجّعه…" : "Undoing…");
    const res = await undo(txId);
    setSaving(null);
    if (!res.ok) {
      feedback("bad");
      say("bad", res.code === "NETWORK" || res.code === "FAILED" ? (ar ? "مارجعش، جرّب تاني" : "Not undone, try again") : counterError(res.code, locale));
      // Time for another try
      setLast((l) => (l?.outcome.txId === txId && res.code === "NETWORK" ? { ...l, undoUntil: Date.now() + UNDO_STAMP_MS } : l));
      return;
    }
    const card = cardOf(res);
    if (card) applyServerCard(card.row);
    setLast((l) => (l?.outcome.txId === txId ? null : l));
    say("ok", gift ? (ar ? "الهدية رجعت" : "Gift taken back") : ar ? "الختم رجع" : "Stamp taken back");
    void loadDay();
  };

  // ------------------------------------------------------------------ new customer
  const add = async (phone: string, name: string): Promise<string | null> => {
    const res = await addCustomer(phone, name, !service);
    const card = cardOf(res);
    if (res.ok) {
      if (service || !res.data.transaction_id) {
        // Stamps depend on what they had: ask, with the customer already open
        if (card) {
          applyServerCard(card.row);
          setPanel(canStamp ? { kind: "customer", card } : null);
        }
        if (!canStamp) say("ok", ar ? "الزبون اتسجّل" : "Customer added");
        return null;
      }
      setPanel(null);
      showStamp(readStamp(res.data));
      return null;
    }
    if (res.code === "ALREADY_EXISTS" && card) {
      if (canScan) setPanel({ kind: "customer", card, note: ar ? "الرقم ده متسجّل عندك قبل كده" : "This number is already registered" });
      else return null;
      return null;
    }
    return res.code;
  };

  // ------------------------------------------------------------------ screen
  const undoLeft = last ? last.undoUntil - now : 0;
  const Chevron = ar ? ChevronLeft : ChevronRight;
  const actions = [
    canScan && { key: "find", icon: Search, text: ar ? "بالرقم" : "By number" },
    canStamp && { key: "code", icon: QrCode, text: ar ? "كود المحل" : "Shop code" },
    canAdd && { key: "new", icon: UserPlus, text: ar ? "زبون جديد" : "Add new" },
  ].filter(Boolean) as { key: "find" | "code" | "new"; icon: typeof Search; text: string }[];
  const lastGifts = last ? readyGifts(last.card, business, locale) : [];

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3" data-testid="counter">
      <h1 className="sr-only">{ar ? "الختم" : "Stamp"}</h1>
      <MyBranch />

      {canScan && (
        <QrCamera active={panel?.kind !== "code"} onSee={onSee} onUseNumber={() => setPanel({ kind: "find" })} locale={locale}>
          {last && !result && (
            <div
              data-testid="last-strip"
              style={{ backgroundColor: "var(--bg-sheet)", color: "var(--ink)" }}
              className="absolute inset-x-3 top-3 flex min-h-[60px] items-center gap-2 rounded-2xl py-2 pe-2 ps-4 shadow-lg"
            >
              <span className="min-w-0 flex-1 text-start">
                <span className="block truncate text-base font-extrabold">
                  <bdi>{last.outcome.name}</bdi>
                </span>
                <span className="tnum block truncate text-sm font-semibold text-[var(--ink-muted)]">
                  {last.outcome.kind === "gift"
                    ? last.outcome.title
                    : lastGifts.length
                      ? ar
                        ? "الهدية جاهزة"
                        : "Gift ready"
                      : last.outcome.required
                        ? ar
                          ? `${last.outcome.stamps} من ${last.outcome.required}`
                          : `${last.outcome.stamps} of ${last.outcome.required}`
                        : stampWord(last.outcome.stamps, locale)}
                </span>
              </span>
              {canRedeem && last.outcome.kind === "stamp" && lastGifts.length > 0 && (
                <button
                  type="button"
                  onClick={() => openGifts(last.card)}
                  data-testid="strip-give"
                  style={{ backgroundColor: "var(--brand-yellow)", color: "#2a1140" }}
                  className="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[15px] font-extrabold"
                >
                  <Gift className="h-4 w-4" />
                  {ar ? "سلّم" : "Give"}
                </button>
              )}
              {undoLeft > 0 && last.outcome.txId && (
                <button
                  type="button"
                  onClick={() => void takeBack(last.outcome.txId!, last.outcome.kind === "gift")}
                  data-testid="strip-undo"
                  aria-label={ar ? "رجوع" : "Undo"}
                  className="btn-secondary h-11 min-w-11 shrink-0 px-3 text-[15px]"
                >
                  <Undo2 className="h-4 w-4" />
                  {/* No room for the word next to the gift button on small phones */}
                  <span className={last.outcome.kind === "stamp" && canRedeem && lastGifts.length ? "hidden min-[430px]:inline" : ""}>
                    {ar ? "رجوع" : "Undo"}
                  </span>
                </button>
              )}
            </div>
          )}
        </QrCamera>
      )}

      <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${actions.length || 1}, minmax(0, 1fr))` }}>
        {actions.map(({ key, icon: Icon, text }) => (
          <button
            key={key}
            type="button"
            onClick={() => setPanel({ kind: key })}
            data-testid={`open-${key}`}
            className="flex min-h-[78px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[22px] bg-[var(--bg-subtle)] px-1 text-[15px] font-bold text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] active:scale-[.98]"
          >
            <Icon className="h-6 w-6" strokeWidth={2} />
            <span className="max-w-full truncate">{text}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2.5">
        {canScan && (
          <button
            type="button"
            onClick={() => {
              setPanel({ kind: "day" });
              void loadDay();
            }}
            data-testid="open-day"
            className="flex h-13 min-h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[18px] border border-[var(--border)] px-4 text-[15px] font-bold text-[var(--ink)] hover:bg-[var(--bg-subtle)]"
          >
            <span className="truncate">
              {ar ? "ختمت النهارده" : "Stamped today"}{" "}
              <span data-testid="day-count" className="tnum text-lg font-extrabold">
                {day ? day.count : "–"}
              </span>
            </span>
            <Chevron className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" />
          </button>
        )}
        {viewer.kind === "staff" && (
          <button
            type="button"
            onClick={() => setPanel({ kind: "me" })}
            aria-label={ar ? "حسابي" : "My account"}
            data-testid="open-me"
            className="btn-secondary h-[52px] w-[52px] shrink-0"
          >
            <UserRound className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* ---------------------------------------------------------------- sheets */}
      {panel?.kind === "find" && (
        <Sheet title={ar ? "بالرقم" : "By number"} onClose={() => setPanel(null)} closeLabel={closeLabel} testId="sheet-find">
          <FindCustomer business={business} locale={locale} onPick={(card) => setPanel({ kind: "customer", card })} />
        </Sheet>
      )}
      {panel?.kind === "customer" && (
        <Sheet title={canStamp ? (ar ? "ختم" : "Stamp") : ar ? "الهدايا" : "Gifts"} onClose={() => setPanel(null)} closeLabel={closeLabel} testId="sheet-customer">
          <CustomerPanel
            key={panel.card.id}
            card={panel.card}
            business={business}
            locale={locale}
            canStamp={canStamp}
            canRedeem={canRedeem}
            note={panel.note}
            onStamp={(services) => void stamp({ card: panel.card, services, requestId: newRequestId() })}
            onGive={(gift) => askGift(panel.card, gift)}
          />
        </Sheet>
      )}
      {panel?.kind === "new" && (
        <Sheet title={ar ? "زبون جديد" : "New customer"} onClose={() => setPanel(null)} closeLabel={closeLabel} testId="sheet-new">
          <NewCustomer locale={locale} stamps={!service} onAdd={add} />
        </Sheet>
      )}
      {panel?.kind === "code" && (
        <Sheet title={ar ? "كود المحل" : "Shop code"} onClose={() => setPanel(null)} closeLabel={closeLabel} testId="sheet-code">
          <ShopCode
            business={business}
            locale={locale}
            onClaim={(a) => {
              // A card handed to a new phone uses the code too, without a stamp when it was stamped just before
              if (!a.card || !a.transactionId) return;
              showStamp({
                card: readCard(a.card as Record<string, unknown>),
                txId: a.transactionId ? String(a.transactionId) : null,
                delta: Number(a.delta ?? 1),
                double: false,
                earned: Number(a.rewardsEarned ?? 0) > 0,
                gift: null,
                repeated: false,
              });
            }}
          />
        </Sheet>
      )}
      {panel?.kind === "day" && (
        <Sheet
          title={day ? (ar ? `ختمت النهارده ${day.count}` : `Stamped today: ${day.count}`) : ar ? "ختمت النهارده" : "Stamped today"}
          onClose={() => setPanel(null)}
          closeLabel={closeLabel}
          testId="sheet-day"
        >
          <MyDayList
            day={day}
            failed={dayFailed}
            locale={locale}
            onReload={() => void loadDay()}
            onUndo={(id) => takeBack(id, day?.last.find((t) => t.id === id)?.type === "reward_redeem")}
          />
        </Sheet>
      )}
      {panel?.kind === "me" && (
        <Sheet title={ar ? "حسابي" : "My account"} onClose={() => setPanel(null)} closeLabel={closeLabel} testId="sheet-me">
          <MyProfile viewer={viewer} shopName={ar ? business.nameAr : business.name} locale={locale} />
        </Sheet>
      )}

      {/* ---------------------------------------------------------------- questions */}
      {question?.kind === "again" && (
        <Sheet title={ar ? "متأكد؟" : "Are you sure?"} onClose={() => setQuestion(null)} closeLabel={closeLabel} testId="ask-again">
          <p className="text-center text-xl font-bold leading-relaxed text-[var(--ink)]">
            <span className="block text-3xl font-extrabold">
              <bdi>{personName(question.card)}</bdi>
            </span>
            <span className="tnum mt-2 block">{agoText(question.minutes, ar)}</span>
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setQuestion(null)} className="btn-secondary min-h-[56px] text-lg">
              {ar ? "لأ" : "No"}
            </button>
            <button
              type="button"
              onClick={() => void stamp({ ...question.job, confirm: true })}
              data-testid="again-yes"
              className="btn-primary min-h-[56px] text-lg"
            >
              {ar ? "اختم تاني" : "Stamp again"}
            </button>
          </div>
        </Sheet>
      )}
      {question?.kind === "gift" && (
        <Sheet title={ar ? "تسلّم الهدية؟" : "Give the gift?"} onClose={() => setQuestion(null)} closeLabel={closeLabel} testId="ask-gift">
          <div className="flex flex-col items-center text-center">
            <span style={{ backgroundColor: "var(--brand-yellow)", color: "#2a1140" }} className="flex h-20 w-20 items-center justify-center rounded-full">
              <Gift className="h-10 w-10" />
            </span>
            <p className="mt-4 break-words text-3xl font-extrabold leading-tight text-[var(--ink)]">{question.gift.title}</p>
            <p className="mt-2 text-xl font-bold text-[var(--ink-secondary)]">
              {ar ? (
                question.card.name ? (
                  forName(question.card.name, locale)
                ) : (
                  <bdi dir="ltr">{personName(question.card)}</bdi>
                )
              ) : (
                <>
                  for <bdi>{personName(question.card)}</bdi>
                </>
              )}
            </p>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setQuestion(null)} className="btn-secondary min-h-[56px] text-lg">
              {ar ? "لسه" : "Not yet"}
            </button>
            <button type="button" onClick={() => void give(question)} data-testid="gift-yes" className="btn-primary min-h-[56px] text-lg">
              {ar ? "سلّمتها" : "Given"}
            </button>
          </div>
        </Sheet>
      )}

      {/* ---------------------------------------------------------------- answers */}
      {result && (
        <ResultScreen
          outcome={result}
          canUndo={undoLeft > 0 && last?.outcome.txId === result.txId}
          canGive={canRedeem}
          onUndo={() => void takeBack(result.txId!, result.kind === "gift")}
          onGive={() => last && openGifts(last.card)}
          onClose={() => setResult(null)}
          locale={locale}
        />
      )}
      {failed && <FailScreen onRetry={failed.retry} onClose={() => setFailed(null)} locale={locale} />}
      {(saving || note) && <Banner text={saving ?? note!.text} tone={saving ? "wait" : note!.tone} />}
    </div>
  );
}

function agoText(minutes: number | null, ar: boolean): string {
  if (minutes === null) return ar ? "لسه مختوم" : "Stamped a moment ago";
  if (minutes < 1) return ar ? "لسه مختوم دلوقتي" : "Stamped just now";
  if (minutes >= 60) {
    const h = Math.round(minutes / 60);
    if (!ar) return `Stamped ${h} hour${h === 1 ? "" : "s"} ago`;
    return h === 1 ? "اتختم من ساعة" : h === 2 ? "اتختم من ساعتين" : `اتختم من ${h} ${h <= 10 ? "ساعات" : "ساعة"}`;
  }
  if (!ar) return `Stamped ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  return minutes === 1 ? "اتختم من دقيقة" : minutes === 2 ? "اتختم من دقيقتين" : `اتختم من ${minutes} ${minutes <= 10 ? "دقايق" : "دقيقة"}`;
}

/** Short words over everything: saving, or what went wrong */
function Banner({ text, tone }: { text: string; tone: "wait" | "ok" | "bad" }) {
  const colors =
    tone === "bad" ? { backgroundColor: "#b91c1c", color: "#fff" } : tone === "ok" ? { backgroundColor: "#14723c", color: "#fff" } : { backgroundColor: "#2a1140", color: "#fff" };
  return createPortal(
    <div style={{ top: "calc(var(--safe-top) + 0.75rem)" }} className="pointer-events-none fixed inset-x-0 z-[80] flex justify-center px-4">
      <p
        role={tone === "bad" ? "alert" : "status"}
        data-testid="banner"
        data-tone={tone}
        style={colors}
        className="flex min-h-[52px] max-w-full items-center gap-2.5 rounded-full px-6 py-2.5 text-lg font-extrabold shadow-xl"
      >
        {tone === "wait" && <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-[3px] border-white/35 border-t-white" />}
        {tone === "bad" && <AlertTriangle className="h-5 w-5 shrink-0" />}
        {text}
      </p>
    </div>,
    document.body,
  );
}
