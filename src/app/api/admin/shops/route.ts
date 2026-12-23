import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { CATEGORY_PRESETS, normalizeEgyptPhone } from "@/lib/domain";
import { reportServerError } from "@/lib/report-error-server";
import { isValidEmail, normalizeEmail, STAFF_EMAIL_DOMAIN } from "@/lib/staff";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (code: string, status = 400) => NextResponse.json({ ok: false, code }, { status });

/**
 * The admin opens a shop for somebody: a login with a password nobody knows, and a one-time
 * link where the owner chooses their own. The shop itself is made by the sign-up trigger.
 * The caller's own session asks the database whether they are the admin.
 */
export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !process.env.SUPABASE_SERVICE_ROLE_KEY) return fail("NOT_CONFIGURED", 503);
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer \S+$/i.test(authorization)) return fail("NOT_AUTHENTICATED", 401);

  const caller = createClient(url, anon, { global: { headers: { authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: me } = await caller.rpc("admin_me");
  if (!me?.admin || me.needsCode) return fail("FORBIDDEN", 403);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("BAD_REQUEST");
  }
  const text = (key: string) => String(body[key] ?? "").trim();
  const shopName = text("shopName").slice(0, 60);
  const email = normalizeEmail(text("email"));
  const phone = text("phone") ? normalizeEgyptPhone(text("phone")) : "";
  if (!shopName) return fail("NAME_REQUIRED");
  if (!isValidEmail(email) || email.endsWith(`@${STAFF_EMAIL_DOMAIN}`)) return fail("INVALID_EMAIL");
  if (phone === null) return fail("INVALID_PHONE");
  if (!Object.hasOwn(CATEGORY_PRESETS, text("category"))) return fail("BAD_REQUEST");

  const db = createAdminSupabaseClient();
  const { data: created, error } = await db.auth.admin.createUser({
    email,
    password: `${crypto.randomUUID()}${crypto.randomUUID()}`.slice(0, 64),
    email_confirm: true,
    user_metadata: { shop_name: shopName, full_name: text("ownerName").slice(0, 60), category: text("category"), phone_wa: phone },
  });
  if (error || !created?.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists" || /already|exists|registered/i.test(error?.message ?? "")) return fail("EMAIL_TAKEN", 409);
    if (error?.code === "email_address_invalid") return fail("INVALID_EMAIL");
    await reportServerError(error ?? new Error("createUser: no user"), { area: "admin", detail: "add shop" });
    return fail("CREATE_FAILED", 500);
  }

  // As the admin, so the log says who added it. Without a link the shop still exists:
  // one can be made from its page.
  const { data: invite, error: inviteError } = await caller.rpc("admin_create_invite", { p_owner_id: created.user.id, p_new_shop: true });
  if (inviteError || !invite?.ok) await reportServerError(inviteError ?? new Error("invite refused"), { area: "admin", detail: "invite" });
  return NextResponse.json({ ok: true, ownerId: created.user.id, token: invite?.ok ? String(invite.token) : null });
}
