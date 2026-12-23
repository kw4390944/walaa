import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { backupIsOn, newestBackup } from "@/lib/backup";
import { reportServerError } from "@/lib/report-error-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

/** The admin takes the newest copy home. It stays encrypted: it opens only with BACKUP_KEY. */
export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization") ?? "";
  if (!url || !anon) return fail("NOT_CONFIGURED", 503);
  if (!/^Bearer \S+$/i.test(authorization)) return fail("NOT_AUTHENTICATED", 401);
  const caller = createClient(url, anon, { global: { headers: { authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: me } = await caller.rpc("admin_me");
  if (!me?.admin || me.needsCode) return fail("FORBIDDEN", 403);
  if (!backupIsOn()) return fail("NOT_CONFIGURED", 503);
  try {
    const copy = await newestBackup();
    if (!copy) return fail("NO_BACKUP", 404);
    return new Response(copy.body as BodyInit, {
      headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${copy.name}"`, "x-file-name": copy.name, "cache-control": "private, no-store" },
    });
  } catch (err) {
    await reportServerError(err, { area: "admin", detail: "backup download" });
    return fail("FAILED", 500);
  }
}
