"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Label, LoadFailed, Problem, TILE, TILE_BUTTON } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { adminError } from "@/lib/admin-text";
import { addLink, getLinks, removeLink, type PostLink } from "@/lib/api/visitors";
import { postLink } from "@/lib/visitors-text";

function CopyLink({ code, ar, big }: { code: string; ar: boolean; big?: boolean }) {
  const { say } = useAdmin();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(postLink(window.location.origin, code)).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      },
      () => say(ar ? "ماتنسخش" : "Couldn't copy"),
    );
  return (
    <button type="button" data-testid="link-copy" onClick={copy} className={big ? "btn-primary min-h-14 w-full text-lg" : `${TILE_BUTTON} h-11 flex-1 px-4 text-[15px]`}>
      {copied ? <Check className="h-4.5 w-4.5" /> : <Copy className="h-4.5 w-4.5" />}
      {copied ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخ الرابط" : "Copy the link"}
    </button>
  );
}

function NewLink({ onClose, onMade }: { onClose: () => void; onMade: () => void }) {
  const { ar } = useAdmin();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError(ar ? "اكتب اسم البوست" : "Write the post's name");
    setBusy(true);
    setError(null);
    const res = await addLink(name.trim());
    setBusy(false);
    if (!res.ok) return setError(adminError(res.code, ar));
    setCode(res.data.code);
    onMade();
  };

  return (
    <Sheet title={code ? name.trim() : ar ? "رابط لبوست أو إعلان" : "A link for a post or ad"} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="new-link">
      {code ? (
        <div className="space-y-4">
          <p dir="ltr" data-testid="link-made" className="select-all break-all rounded-2xl bg-[var(--bg-subtle)] px-4 py-4 text-center text-lg font-bold text-[var(--ink)]">
            {postLink(window.location.origin, code)}
          </p>
          <CopyLink code={code} ar={ar} big />
          <p className="text-center text-[15px] font-semibold text-[var(--ink-secondary)]">{ar ? "حطه في البوست، وهنعد كل اللي ييجي منه." : "Put it in the post, and we count everyone who comes from it."}</p>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-5">
          <div>
            <Label htmlFor="link-name">{ar ? "اسمه إيه؟" : "What is it called?"}</Label>
            <input
              id="link-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="off"
              placeholder={ar ? "مثلًا: إعلان الحلاقين" : "For example: barbers ad"}
              className="field-input h-13 w-full px-4 text-lg font-bold"
            />
          </div>
          {error && <Problem>{error}</Problem>}
          <button type="submit" disabled={busy} data-testid="link-save" className="btn-primary min-h-[60px] w-full text-lg">
            {busy ? (ar ? "بيتعمل…" : "Making it…") : ar ? "اعمل الرابط" : "Make the link"}
          </button>
        </form>
      )}
    </Sheet>
  );
}

/** A link for every post or ad, with what each one brought since it was made. */
export function PostLinks({ beat }: { beat: number }) {
  const { ar, version, say } = useAdmin();
  const [links, setLinks] = useState<PostLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const res = await getLinks();
    setFailed(!res.ok);
    if (res.ok) setLinks(res.data);
  }, []);
  useEffect(() => void load(), [load, version, beat]);

  const remove = async (l: PostLink) => {
    const res = await removeLink(l.id, true);
    if (!res.ok) return say(adminError(res.code, ar));
    await load();
    say(ar ? "اتشال من القايمة" : "Removed from the list", { label: ar ? "رجّعه" : "Undo", run: () => void removeLink(l.id, false).then(load) });
  };
  const count = (n: number, label: string) => (
    <span className="min-w-0">
      <span className="tnum block text-2xl font-bold leading-tight text-[var(--ink)]">{n}</span>
      <span className="block text-[15px] font-semibold text-[var(--ink-muted)]">{label}</span>
    </span>
  );

  return (
    <section data-testid="post-links">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[var(--ink)]">{ar ? "كل بوست جاب كام؟" : "What each post brought"}</h2>
        <button type="button" data-testid="link-add" onClick={() => setAdding(true)} className="btn-primary h-11 shrink-0 px-4 text-[15px]">
          <Plus className="h-4.5 w-4.5" />
          {ar ? "رابط جديد" : "New link"}
        </button>
      </div>
      {!links ? (
        failed && <LoadFailed ar={ar} onRetry={() => void load()} />
      ) : links.length === 0 ? (
        <p className={`${TILE} px-5 py-9 text-center text-base font-semibold text-[var(--ink-muted)]`}>
          {ar ? "اعمل رابط لكل بوست، وهتعرف أنهي واحد بيجيب ناس." : "Make a link for each post to see which one brings people."}
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {links.map((l) => (
            <li key={l.id} data-testid="link-row" className={`${TILE} p-5`}>
              <p className="break-words text-lg font-bold text-[var(--ink)]">
                <bdi>{l.name}</bdi>
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {count(l.people, ar ? "دخلوا" : "came")}
                {count(l.whatsapp, ar ? "داسوا واتساب" : "WhatsApp")}
                {count(l.signups, ar ? "سجّلوا" : "signed up")}
              </div>
              <div className="mt-4 flex gap-2">
                <CopyLink code={l.code} ar={ar} />
                <button type="button" data-testid="link-remove" onClick={() => void remove(l)} aria-label={ar ? `شيل ${l.name}` : `Remove ${l.name}`} className={`${TILE_BUTTON} h-11 w-11 shrink-0`}>
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && <NewLink onClose={() => setAdding(false)} onMade={() => void load()} />}
    </section>
  );
}
