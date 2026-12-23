"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Megaphone, Send } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Loading, LoadFailed, PageTitle, Problem, TILE, TILE_BUTTON } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { AnnouncementStrip } from "@/components/shop/announcement";
import { adminError, day, shopCount } from "@/lib/admin-text";
import { endAnnouncement, getAnnouncements, sendAnnouncement, type Announcement } from "@/lib/api/admin";

const MAX = 400;

/** One message on top of every owner's dashboard, until each of them closes it. */
export default function AdminMessagePage() {
  const { ar, version, changed, say } = useAdmin();
  const [data, setData] = useState<{ shops: number; items: Announcement[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void getAnnouncements().then((res) => {
      if (gone) return;
      setFailed(!res.ok);
      if (res.ok) setData(res.data);
    });
    return () => {
      gone = true;
    };
  }, [version, attempt]);

  if (failed) return <LoadFailed ar={ar} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <Loading />;

  const Back = ar ? ArrowRight : ArrowLeft;
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await sendAnnouncement(text.trim());
    setBusy(false);
    if (!res.ok) return setError(adminError(res.code, ar));
    setChecking(false);
    setText("");
    say(ar ? "وصلت لكل المحلات" : "Every shop has it");
    changed();
  };
  const end = async (id: string) => {
    const res = await endAnnouncement(id);
    say(res.ok ? (ar ? "اتشالت من عند المحلات" : "Taken off the shops' dashboards") : adminError(res.code, ar));
    if (res.ok) changed();
  };

  return (
    <div className="mx-auto max-w-2xl" data-testid="admin-message">
      <Link href="/admin/shops" className="mb-4 inline-flex min-h-11 items-center gap-2 text-[15px] font-bold text-[var(--ink-secondary)]">
        <Back className="h-4.5 w-4.5" />
        {ar ? "المحلات" : "Shops"}
      </Link>
      <PageTitle>{ar ? "رسالة لكل المحلات" : "Message to every shop"}</PageTitle>
      <textarea
        value={text}
        maxLength={MAX}
        rows={4}
        dir="auto"
        data-testid="message-text"
        aria-label={ar ? "الرسالة" : "Message"}
        placeholder={ar ? "اكتب الخبر هنا" : "Write the news here"}
        onChange={(e) => setText(e.target.value)}
        className="field-input w-full resize-none px-4 py-3 text-lg font-semibold"
      />
      <p className="mt-2 text-[15px] font-semibold text-[var(--ink-muted)]">{ar ? "بتظهر فوق عند صاحب المحل لحد ما يقفلها." : "It stays on top of the owner's dashboard until they close it."}</p>
      <button type="button" disabled={!text.trim()} data-testid="message-next" onClick={() => setChecking(true)} className="btn-primary mt-4 min-h-14 w-full text-lg">
        <Megaphone className="h-5 w-5" />
        {ar ? "شوف شكلها وابعت" : "Check it and send"}
      </button>

      {data.items.length > 0 && (
        <>
          <h2 className="mb-3 mt-9 text-xl font-bold text-[var(--ink)]">{ar ? "اللي بعته" : "Sent"}</h2>
          <ul className="space-y-3" data-testid="message-list">
            {data.items.map((a) => (
              <li key={a.id} className={`${TILE} p-5`}>
                <p dir="auto" className="whitespace-pre-line break-words text-start text-base font-bold text-[var(--ink)]">
                  {a.body}
                </p>
                <div className="mt-2 flex min-h-11 items-center justify-between gap-3">
                  <p className="text-[15px] font-semibold text-[var(--ink-muted)]">
                    {day(a.at, ar)} · {a.closed ? (ar ? `قفلها ${shopCount(a.closed, ar)}` : `Closed by ${shopCount(a.closed, ar)}`) : ar ? "محدش قفلها لسه" : "Nobody closed it yet"}
                  </p>
                  {a.live && (
                    <button type="button" data-testid="message-end" onClick={() => void end(a.id)} className={`${TILE_BUTTON} h-11 shrink-0 px-4 text-[15px]`}>
                      {ar ? "شيلها" : "Take down"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {checking && (
        <Sheet title={ar ? "هتظهر كده" : "It will look like this"} onClose={() => setChecking(false)} closeLabel={ar ? "إقفل" : "Close"} testId="message-check">
          <div className="space-y-5">
            <AnnouncementStrip body={text.trim()} ar={ar} />
            {error && <Problem>{error}</Problem>}
            <button type="button" disabled={busy || !data.shops} data-testid="message-send" onClick={() => void send()} className="btn-primary min-h-[60px] w-full text-lg">
              <Send className="h-5 w-5 rtl:-scale-x-100" />
              {data.shops ? (ar ? `ابعت لـ ${shopCount(data.shops, ar)}` : `Send to ${shopCount(data.shops, ar)}`) : ar ? "مفيش محلات شغّالة" : "No active shops"}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
