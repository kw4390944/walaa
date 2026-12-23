import { after, NextResponse } from "next/server";
import webpush from "web-push";
import { dailyBackup } from "@/lib/backup";
import { mailNewErrors } from "@/lib/error-mail";
import { reportServerError } from "@/lib/report-error-server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The daily copy may take longer than sending alerts does */
export const maxDuration = 300;

interface QueuedSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: string;
}

interface QueuedMessage {
  id: string;
  title: string;
  body: string;
  titleEn: string;
  bodyEn: string;
  url: string;
  kind: string;
  /** What a newer notification may replace on the phone: only the same shop's, of the same kind */
  tag?: string;
  subscriptions: QueuedSubscription[];
}

interface AdminAlert {
  id: string;
  tag: string;
  title: string;
  body: string;
  titleEn: string;
  bodyEn: string;
  url: string;
  devices: QueuedSubscription[] | null;
}

/** News for the admin's own phone: a shop signed up, a subscription is about to end. Never stops the customers' alerts. */
async function sendAdminAlerts(db: ReturnType<typeof createAdminSupabaseClient>) {
  const { data, error } = await db.rpc("service_admin_alerts");
  if (error) {
    await reportServerError(error, { source: "push", area: "admin", detail: "service_admin_alerts" });
    return;
  }
  const alerts = (Array.isArray(data) ? data : []) as AdminAlert[];
  if (!alerts.length) return;
  const results = await Promise.all(
    alerts.map(async (a) => {
      const gone: string[] = [];
      const errors: string[] = [];
      let ok = false;
      await Promise.all(
        (a.devices ?? []).map(async (d) => {
          const en = d.lang === "en";
          try {
            await webpush.sendNotification(
              { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
              JSON.stringify({ title: en ? a.titleEn : a.title, body: en ? a.bodyEn : a.body, url: a.url, tag: a.tag }),
              { TTL: 60 * 60 * 24, urgency: "normal" },
            );
            ok = true;
          } catch (err) {
            const code = (err as { statusCode?: number }).statusCode;
            if (code === 404 || code === 410) gone.push(d.id);
            errors.push(String(code ?? (err as Error).message ?? "error"));
          }
        }),
      );
      return { id: a.id, ok, error: errors.join(", ") || null, gone };
    }),
  );
  const { error: doneError } = await db.rpc("service_admin_alerts_done", { p_results: results });
  if (doneError) await reportServerError(doneError, { source: "push", area: "admin", detail: "service_admin_alerts_done" });
}

// Queueing reminders scans memberships: do it at most once a minute per server instance
let lastEnqueueAt = 0;

/**
 * Sends queued notifications. Safe to call by anyone, any time: it only queues
 * reminders that are due (once per client absence) and sends what is already queued.
 * Called after each stamp, and every 15 minutes by the database schedule (see supabase/setup).
 */
async function flush() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  // Push services want a contact: an https: address or mailto:. Fall back to the app's own address.
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const subject =
    process.env.VAPID_SUBJECT || (appUrl.startsWith("https://") ? appUrl : "https://tany-eg.vercel.app");
  if (!publicKey || !privateKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ ok: false, reason: "push not configured" });
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const db = createAdminSupabaseClient();

  await sendAdminAlerts(db);

  let queued = 0;
  if (Date.now() - lastEnqueueAt > 60_000) {
    lastEnqueueAt = Date.now();
    const { data, error: enqueueError } = await db.rpc("push_enqueue_due_reminders", {
      p_ignore_hour: false,
    });
    if (enqueueError) {
      await reportServerError(enqueueError, { source: "push", area: "customer", detail: "push_enqueue_due_reminders" });
      return NextResponse.json({ ok: false, reason: enqueueError.message }, { status: 500 });
    }
    queued = Number(data ?? 0);
  }

  let sent = 0;
  let failed = 0;
  // A few batches per call keeps one request short
  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc("push_claim_batch", { p_limit: 100 });
    if (error) {
      await reportServerError(error, { source: "push", area: "customer", detail: "push_claim_batch" });
      return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
    }
    const batch = (Array.isArray(data) ? data : []) as QueuedMessage[];
    if (batch.length === 0) break;

    const results = await Promise.all(
      batch.map(async (msg) => {
        if (msg.subscriptions.length === 0) {
          return { id: msg.id, status: "skipped", error: "no devices", goneSubscriptionIds: [] as string[] };
        }
        const gone: string[] = [];
        const errors: string[] = [];
        let delivered = 0;
        await Promise.all(
          msg.subscriptions.map(async (sub) => {
            const en = sub.lang === "en";
            const payload = JSON.stringify({
              title: en ? msg.titleEn : msg.title,
              body: en ? msg.bodyEn : msg.body,
              url: msg.url,
              tag: msg.tag ?? msg.kind,
            });
            try {
              await webpush.sendNotification(
                { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                payload,
                { TTL: 60 * 60 * 24, urgency: msg.kind === "inactivity_reminder" || msg.kind === "miss_you" ? "low" : "normal" },
              );
              delivered++;
            } catch (err) {
              const code = (err as { statusCode?: number }).statusCode;
              // 404/410: the device unsubscribed or the app was removed
              if (code === 404 || code === 410) gone.push(sub.id);
              errors.push(String(code ?? (err as Error).message ?? "error"));
            }
          }),
        );
        return {
          id: msg.id,
          status: delivered > 0 ? "sent" : "failed",
          error: errors.join(", ").slice(0, 400) || null,
          goneSubscriptionIds: gone,
        };
      }),
    );
    sent += results.filter((r) => r.status === "sent").length;
    const lost = results.filter((r) => r.status === "failed");
    failed += lost.length;
    // One phone that went away is normal; everybody at once is a fault
    if (lost.length >= 3 && lost.length === results.length) {
      await reportServerError(new Error("No alert in the batch was delivered"), { source: "push", area: "customer", detail: `${lost.length} · ${lost[0].error}` });
    }
    await db.rpc("push_report_results", { p_results: results });
    if (batch.length < 100) break;
  }

  return NextResponse.json({ ok: true, queuedReminders: queued, sent, failed });
}

// Asking the database whether these are due costs two calls: every few minutes is enough
let lastChoresAt = 0;

/** The daily copy and the message about new faults, after the answer has left */
function chores() {
  if (Date.now() - lastChoresAt < 5 * 60_000) return;
  lastChoresAt = Date.now();
  after(async () => {
    await mailNewErrors();
    await dailyBackup();
  });
}

export async function POST() {
  chores();
  return flush();
}

export async function GET() {
  chores();
  return flush();
}
