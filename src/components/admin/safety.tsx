"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BellRing, Check, Copy, ShieldCheck } from "lucide-react";
import QRCode from "qrcode";
import { useAdmin } from "@/components/admin/admin-context";
import { CodeField } from "@/components/admin/code-step";
import { Problem, TILE, TILE_BUTTON } from "@/components/admin/ui";
import { Sheet } from "@/components/counter/sheet";
import { Switch } from "@/components/shop/switch";
import { adminError } from "@/lib/admin-text";
import { checkCode, getAdminMe, startTwoStep, stopTwoStep } from "@/lib/api/two-step";
import { adminHasPush, isPushConfigured, isPushSupported, pushNeedsInstall, subscribeAdminToPush, unsubscribeAdminFromPush } from "@/lib/push-client";

type Setup = { factorId: string; secret: string; picture: string; uri: string };

/** Sets up or turns off the code from the phone */
function TwoStepSheet({ on, onClose, onDone }: { on: boolean; onClose: () => void; onDone: () => void }) {
  const { ar, say } = useAdmin();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (on) return;
    let gone = false;
    void (async () => {
      const res = await startTwoStep();
      if (gone) return;
      if (!res.ok) return setError(adminError(res.code, ar));
      const picture = await QRCode.toDataURL(res.uri, { margin: 2, width: 480 });
      if (!gone) setSetup({ ...res, picture });
    })();
    return () => {
      gone = true;
    };
  }, [on, ar]);

  const finish = async (code: string) => {
    const res = on ? await stopTwoStep(code) : await checkCode(code, setup?.factorId);
    if (res.ok) {
      say(on ? (ar ? "الكود اتقفل" : "The code is off") : ar ? "تمام، حسابك بقى أأمن" : "Your account is safer now");
      onDone();
    }
    return res;
  };
  const step = (n: number, text: string) => (
    <p className="flex items-center gap-3 text-base font-bold text-[var(--ink)]">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ffc629] text-[#2a1140]">{n}</span>
      {text}
    </p>
  );

  return (
    <Sheet title={on ? (ar ? "تقفل الكود؟" : "Turn the code off?") : ar ? "كود من موبايلك" : "A code from your phone"} onClose={onClose} closeLabel={ar ? "إقفل" : "Close"} testId="two-step">
      {on ? (
        <div className="space-y-4">
          <p className="text-base font-semibold text-[var(--ink)]">{ar ? "اكتب الكود اللي في التطبيق عشان تقفله." : "Enter the code from the app to turn it off."}</p>
          <CodeField ar={ar} onCode={finish} label={ar ? "الكود" : "Code"} />
        </div>
      ) : error ? (
        <Problem>{error}</Problem>
      ) : !setup ? (
        <div className={`${TILE} h-64 animate-pulse`} />
      ) : (
        <div className="space-y-5">
          {step(1, ar ? "نزّل Google Authenticator" : "Get Google Authenticator")}
          {step(2, ar ? "دوس + وامسح الكود ده" : "Tap + and scan this")}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.picture} alt={ar ? "كود التطبيق" : "Code for the app"} data-testid="two-step-qr" className="mx-auto h-48 w-48 rounded-2xl" />
          <div className={`${TILE} p-4`}>
            <p className="text-[15px] font-bold text-[var(--ink)]">{ar ? "لو فاتحها من نفس الموبايل" : "On this same phone?"}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <a href={setup.uri} className={`${TILE_BUTTON} h-12 px-2 text-[15px]`}>
                {ar ? "افتح التطبيق" : "Open the app"}
              </a>
              <button
                type="button"
                data-testid="two-step-copy"
                onClick={() => void navigator.clipboard.writeText(setup.secret).then(() => setCopied(true), () => setCopied(false))}
                className={`${TILE_BUTTON} h-12 px-2 text-[15px]`}
              >
                {copied ? <Check className="h-4.5 w-4.5" /> : <Copy className="h-4.5 w-4.5" />}
                {copied ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخ المفتاح" : "Copy the key"}
              </button>
            </div>
            <p dir="ltr" data-testid="two-step-secret" className="tnum mt-3 select-all break-all text-center text-[15px] font-bold text-[var(--ink)]">
              {setup.secret}
            </p>
            <p className="mt-2 text-[13px] font-semibold text-[var(--ink-secondary)]">{ar ? "اكتب المفتاح ده في ورقة عندك. هيرجّعك لو الموبايل ضاع." : "Keep this key on paper. It gets you back in if you lose the phone."}</p>
          </div>
          {step(3, ar ? "اكتب الـ 6 أرقام اللي ظهرت" : "Enter the 6 digits it shows")}
          <CodeField ar={ar} onCode={finish} label={ar ? "الكود" : "Code"} />
        </div>
      )}
    </Sheet>
  );
}

/** The two things only the admin can turn on: alerts on this phone, and the sign-in code. */
export function Safety({ onlyMissing = false }: { onlyMissing?: boolean }) {
  const { ar, say } = useAdmin();
  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [twoStep, setTwoStep] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState<string | null>(null);

  const load = useCallback(() => {
    void adminHasPush().then(setAlerts);
    void getAdminMe().then((res) => setTwoStep(res.ok ? res.data.twoStep : null));
  }, []);
  useEffect(load, [load]);

  const toggle = async () => {
    if (busy) return;
    setHelp(null);
    if (pushNeedsInstall()) {
      setHelp(ar ? "على الآيفون: دوس زرار المشاركة، وبعده «إضافة إلى الشاشة الرئيسية»، وافتح من الأيقونة الجديدة." : "On iPhone: tap Share, then Add to Home Screen, and open it from the new icon.");
      return;
    }
    setBusy(true);
    if (alerts) {
      const off = await unsubscribeAdminFromPush();
      if (off) setAlerts(false);
      else say(adminError("NETWORK", ar));
    } else {
      const res = await subscribeAdminToPush(ar ? "ar" : "en");
      if (res === "ok") {
        setAlerts(true);
        say(ar ? "هيوصلك إشعار تجربة دلوقتي" : "A test alert is on its way");
      } else if (res === "denied") setHelp(ar ? "الإشعارات مقفولة. افتحها للموقع من إعدادات المتصفح." : "Alerts are blocked. Allow them for this site in the browser's settings.");
      else if (res === "unsupported") setHelp(ar ? "المتصفح ده مابيبعتش إشعارات. جرّب Chrome." : "This browser can't show alerts. Try Chrome.");
      else setHelp(adminError("NETWORK", ar));
    }
    setBusy(false);
  };

  const canAlert = isPushConfigured() && (isPushSupported() || pushNeedsInstall());
  // The home page only asks for alerts on something carried around
  const askAlerts = canAlert && alerts === false && window.matchMedia("(pointer: coarse)").matches;
  if (onlyMissing && !askAlerts && twoStep !== false && !open) return null;

  const row = (Icon: typeof BellRing, title: string, more: string, control: React.ReactNode, below?: React.ReactNode) => (
    <li className="py-4">
      <div className="flex items-center gap-3.5">
        <Icon className="h-6 w-6 shrink-0 text-[var(--ink)]" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold text-[var(--ink)]">{title}</span>
          <span className="block text-[15px] font-semibold text-[var(--ink-secondary)]">{more}</span>
        </span>
        {control}
      </div>
      {below}
    </li>
  );

  return (
    <>
      <ul className={`${TILE} divide-y divide-[var(--border)] px-5`} data-testid="safety">
        {(onlyMissing ? askAlerts || (busy && canAlert) : true) &&
          row(
            BellRing,
            ar ? "تنبيهات على الموبايل ده" : "Alerts on this phone",
            canAlert ? (ar ? "محل سجّل، أو اشتراك باقي عليه 3 أيام" : "A new shop, or 3 days left on a subscription") : ar ? "مش شغّالة على المتصفح ده" : "Not available in this browser",
            <Switch on={alerts === true} disabled={!canAlert || alerts === null || busy} onClick={() => void toggle()} label={ar ? "تنبيهات على الموبايل ده" : "Alerts on this phone"} testId="admin-alerts" />,
            help && <p data-testid="alerts-help" className="mt-3 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-[15px] font-bold leading-relaxed text-[var(--ink)]">{help}</p>,
          )}
        {(onlyMissing ? twoStep === false : true) &&
          row(
            ShieldCheck,
            ar ? "كود مع كلمة المرور" : "A code with your password",
            twoStep ? (ar ? "شغّال" : "On") : ar ? "عشان محدش يدخل غيرك" : "So nobody else gets in",
            <button type="button" disabled={twoStep === null} data-testid="two-step-open" onClick={() => setOpen(true)} className={`${twoStep ? TILE_BUTTON : "btn-primary"} h-11 shrink-0 px-5 text-[15px]`}>
              {twoStep ? (ar ? "اقفله" : "Turn off") : ar ? "شغّله" : "Turn on"}
            </button>,
          )}
      </ul>
      {open && (
        <TwoStepSheet
          on={twoStep === true}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            load();
          }}
        />
      )}
    </>
  );
}
