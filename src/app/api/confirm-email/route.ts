import { NextResponse } from "next/server";
import { sendEmailCheck } from "@/lib/email-check";
import { reportServerError } from "@/lib/report-error-server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const answer = (body: { ok: boolean; code?: string }, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/** POST { token } confirms the email behind the link; without one, the signed-in owner gets a new message. */
export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return answer({ ok: false, code: "NOT_CONFIGURED" }, 503);
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const db = createAdminSupabaseClient();
  if (body.token !== undefined) {
    if (!/^[0-9a-f]{64}$/.test(String(body.token))) return answer({ ok: false, code: "LINK_OVER" }, 404);
    const { data, error } = await db.rpc("service_confirm_email", { p_token: String(body.token) });
    if (error) {
      await reportServerError(error, { area: "system", detail: "service_confirm_email" });
      return answer({ ok: false, code: "FAILED" }, 500);
    }
    return data ? answer({ ok: true }) : answer({ ok: false, code: "LINK_OVER" }, 404);
  }
  const jwt = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const { data: me } = jwt ? await db.auth.getUser(jwt) : { data: null };
  if (!me?.user) return answer({ ok: false, code: "NOT_AUTHENTICATED" }, 401);
  const sent = await sendEmailCheck(db, me.user.id);
  return answer(sent, sent.ok ? 200 : 400);
}
