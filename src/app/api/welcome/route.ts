import { NextResponse } from "next/server";
import { passwordProblem } from "@/lib/password";
import { reportServerError } from "@/lib/report-error-server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (code: string, status = 400) => NextResponse.json({ ok: false, code }, { status, headers: { "cache-control": "no-store" } });

/**
 * The page behind a one-time link.
 * POST { token } says whose link it is; POST { token, password } sets the password and uses the link up.
 */
export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return fail("NOT_CONFIGURED", 503);
  let body: { token?: unknown; password?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return fail("BAD_REQUEST");
  }
  const token = String(body.token ?? "");
  if (!/^[0-9a-f]{64}$/.test(token)) return fail("LINK_OVER", 404);

  const db = createAdminSupabaseClient();
  const { data: info, error } = await db.rpc("service_invite_info", { p_token: token });
  if (error) {
    await reportServerError(error, { area: "welcome", detail: "info" });
    return fail("FAILED", 500);
  }
  if (!info?.email) return fail("LINK_OVER", 404);
  const who = { shopName: String(info.shopName ?? ""), email: String(info.email) };
  if (body.password === undefined) return NextResponse.json({ ok: true, ...who }, { headers: { "cache-control": "no-store" } });

  const password = String(body.password);
  if (passwordProblem(password, who)) return fail("WEAK_PASSWORD");
  // Taken first, so two taps can't both use it; given back if the password wasn't set
  const { data: ownerId, error: useError } = await db.rpc("service_use_invite", { p_token: token });
  if (useError || !ownerId) return fail(useError ? "FAILED" : "LINK_OVER", useError ? 500 : 404);
  const { error: setError } = await db.auth.admin.updateUserById(String(ownerId), { password });
  if (setError) {
    await db.rpc("service_use_invite", { p_token: token, p_release: true });
    await reportServerError(setError, { area: "welcome", detail: "password" });
    return fail("FAILED", 500);
  }
  return NextResponse.json({ ok: true, ...who }, { headers: { "cache-control": "no-store" } });
}
