import { NextResponse } from "next/server";
import webpush from "web-push";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

  let queued = 0;
  if (Date.now() - lastEnqueueAt > 60_000) {
    lastEnqueueAt = Date.now();
    const { data, error: enqueueError } = await db.rpc("push_enqueue_due_reminders", {
      p_ignore_hour: false,
    });
    if (enqueueError) {
      return NextResponse.json({ ok: false, reason: enqueueError.message }, { status: 500 });
    }
    queued = Number(data ?? 0);
  }

  let sent = 0;
  let failed = 0;
  // A few batches per call keeps one request short
  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc("push_claim_batch", { p_limit: 100 });
    if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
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
    failed += results.filter((r) => r.status === "failed").length;
    await db.rpc("push_report_results", { p_results: results });
    if (batch.length < 100) break;
  }

  return NextResponse.json({ ok: true, queuedReminders: queued, sent, failed });
}

export async function POST() {
  return flush();
}

export async function GET() {
  return flush();
}
