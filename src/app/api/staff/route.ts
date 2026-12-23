import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { STAFF_EMAIL_DOMAIN, isValidEmail, normalizeEmail } from "@/lib/staff";
import { passwordProblem } from "@/lib/password";
import { reportServerError } from "@/lib/report-error-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Staff logins (email + password) need Supabase's admin API, so they are made here.
 * The owner's own session token proves who is asking; the database checks again
 * (service_add_staff / service_staff_login) that they own an active shop.
 *
 * An email that already has an account (an owner, or staff anywhere) is always refused:
 * an existing login is never attached to a shop or changed from here.
 *
 * POST { action: "create", email, password, name, staffRole, permissions? }
 * POST { action: "password", memberId, password }
 * POST { action: "email", memberId, email }
 */
type Body =
  | { action: "create"; email?: string; password?: string; name?: string; staffRole?: string; permissions?: Record<string, boolean> }
  | { action: "password"; memberId?: string; password?: string }
  | { action: "email"; memberId?: string; email?: string };

/** A real address: the made-up staff domain is only for old username logins */
function readEmail(raw: unknown): string | null {
  const email = normalizeEmail(String(raw ?? ""));
  return isValidEmail(email) && !email.endsWith(`@${STAFF_EMAIL_DOMAIN}`) ? email : null;
}

function emailProblem(err: { code?: string; message?: string } | null): string | null {
  if (err?.code === "email_exists" || err?.code === "user_already_exists") return "EMAIL_TAKEN";
  if (/already|exists|registered/i.test(err?.message ?? "")) return "EMAIL_TAKEN";
  if (err?.code === "email_address_invalid") return "INVALID_EMAIL";
  return null;
}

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

  const password = body.action === "email" ? "" : String(body.password ?? "");
  if (body.action !== "email" && passwordProblem(password, { email: body.action === "create" ? body.email : null })) {
    return fail("WEAK_PASSWORD");
  }

  if (body.action === "create") {
    const email = readEmail(body.email);
    if (!email) return fail("INVALID_EMAIL");
    const name = String(body.name ?? "").trim();
    if (!name || name.length > 40) return fail("INVALID_NAME");
    const staffRole = body.staffRole === "manager" ? "manager" : "cashier";

    const { data: created, error: createErr } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { walaa_role: "staff" },
      user_metadata: { full_name: name },
    });
    if (createErr || !created?.user) {
      const problem = emailProblem(createErr);
      if (!problem) await reportServerError(createErr ?? new Error("createUser: no user"), { area: "staff", detail: "create" });
      return fail(problem ?? "CREATE_FAILED", problem === "EMAIL_TAKEN" ? 409 : problem ? 400 : 500);
    }

    const { data: member, error: addErr } = await db.rpc("service_add_staff", {
      p_owner_id: ownerId,
      p_user_id: created.user.id,
      p_username: null,
      p_name: name,
      p_staff_role: staffRole,
      p_permissions: body.permissions ?? null,
    });
    if (addErr) {
      // Undo the login so the email can be used again
      await db.auth.admin.deleteUser(created.user.id).catch(() => {});
      const code = addErr.message.match(/[A-Z_]{6,}/)?.[0] ?? "CREATE_FAILED";
      return fail(code, code === "ACCESS_REQUIRED" ? 403 : 400);
    }
    return NextResponse.json({ ok: true, member });
  }

  if (body.action === "password" || body.action === "email") {
    const memberId = String(body.memberId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(memberId)) return fail("BAD_REQUEST");
    const { data: userId, error } = await db.rpc("service_staff_login", {
      p_owner_id: ownerId,
      p_member_id: memberId,
    });
    if (error || !userId) return fail("STAFF_NOT_FOUND", 404);
    if (body.action === "email") {
      const email = readEmail(body.email);
      if (!email) return fail("INVALID_EMAIL");
      const { error: emailErr } = await db.auth.admin.updateUserById(String(userId), { email, email_confirm: true });
      if (emailErr) {
        const problem = emailProblem(emailErr);
        if (!problem) await reportServerError(emailErr, { area: "staff", detail: "email" });
        return fail(problem ?? "UPDATE_FAILED", problem === "EMAIL_TAKEN" ? 409 : problem ? 400 : 500);
      }
      return NextResponse.json({ ok: true });
    }
    const { error: updErr } = await db.auth.admin.updateUserById(String(userId), { password });
    if (updErr) {
      await reportServerError(updErr, { area: "staff", detail: "password" });
      return fail("UPDATE_FAILED", 500);
    }
    return NextResponse.json({ ok: true });
  }

  return fail("BAD_REQUEST");
}
