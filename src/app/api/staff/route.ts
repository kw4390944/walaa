import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { STAFF_EMAIL_DOMAIN, isValidStaffUsername, normalizeStaffUsername } from "@/lib/staff";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Staff logins (username + password) need Supabase's admin API, so they are made here.
 * The owner's own session token proves who is asking; the database checks again
 * (service_add_staff / service_staff_login) that they own an active shop.
 *
 * POST { action: "create", username, password, name, staffRole, permissions? }
 * POST { action: "password", memberId, password }
 */
type Body =
  | { action: "create"; username?: string; password?: string; name?: string; staffRole?: string; permissions?: Record<string, boolean> }
  | { action: "password"; memberId?: string; password?: string };

const fail = (code: string, status = 400) => NextResponse.json({ ok: false, code }, { status });

export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return fail("NOT_CONFIGURED", 503);
  }
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail("NOT_AUTHENTICATED", 401);

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return fail("BAD_REQUEST");
  }

  const db = createAdminSupabaseClient();
  const { data: who, error: whoErr } = await db.auth.getUser(token);
  if (whoErr || !who?.user) return fail("NOT_AUTHENTICATED", 401);
  const ownerId = who.user.id;
  if ((who.user.app_metadata as Record<string, unknown> | undefined)?.walaa_role === "staff") {
    return fail("PERMISSION_DENIED", 403);
  }

  const password = String(body.password ?? "");
  if (password.length < 8 || password.length > 72) return fail("WEAK_PASSWORD");

  if (body.action === "create") {
    const username = normalizeStaffUsername(String(body.username ?? ""));
    if (!isValidStaffUsername(username)) return fail("INVALID_USERNAME");
    const name = String(body.name ?? "").trim();
    if (!name || name.length > 40) return fail("INVALID_NAME");
    const staffRole = body.staffRole === "manager" ? "manager" : "cashier";

    const { data: created, error: createErr } = await db.auth.admin.createUser({
      email: `${username}@${STAFF_EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      app_metadata: { walaa_role: "staff" },
      user_metadata: { full_name: name },
    });
    if (createErr || !created?.user) {
      const taken = /already|exists|registered/i.test(createErr?.message ?? "");
      return fail(taken ? "USERNAME_TAKEN" : "CREATE_FAILED", taken ? 409 : 500);
    }

    const { data: member, error: addErr } = await db.rpc("service_add_staff", {
      p_owner_id: ownerId,
      p_user_id: created.user.id,
      p_username: username,
      p_name: name,
      p_staff_role: staffRole,
      p_permissions: body.permissions ?? null,
    });
    if (addErr) {
      // Undo the login so the username can be used again
      await db.auth.admin.deleteUser(created.user.id).catch(() => {});
      const code = /duplicate|unique/i.test(addErr.message)
        ? "USERNAME_TAKEN"
        : (addErr.message.match(/[A-Z_]{6,}/)?.[0] ?? "CREATE_FAILED");
      return fail(code, code === "ACCESS_REQUIRED" ? 403 : 400);
    }
    return NextResponse.json({ ok: true, member });
  }

  if (body.action === "password") {
    const memberId = String(body.memberId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(memberId)) return fail("BAD_REQUEST");
    const { data: userId, error } = await db.rpc("service_staff_login", {
      p_owner_id: ownerId,
      p_member_id: memberId,
    });
    if (error || !userId) return fail("STAFF_NOT_FOUND", 404);
    const { error: updErr } = await db.auth.admin.updateUserById(String(userId), { password });
    if (updErr) return fail("UPDATE_FAILED", 500);
    return NextResponse.json({ ok: true });
  }

  return fail("BAD_REQUEST");
}
