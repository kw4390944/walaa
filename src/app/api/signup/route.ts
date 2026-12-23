import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { checkBotId } from "botid/server";
import { CATEGORY_PRESETS } from "@/lib/domain";
import { sendEmailCheck } from "@/lib/email-check";
import { passwordProblem } from "@/lib/password";
import { reportServerError } from "@/lib/report-error-server";
import { isValidEmail, normalizeEmail, STAFF_EMAIL_DOMAIN } from "@/lib/staff";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (code: string, status = 400) => NextResponse.json({ ok: false, code }, { status });

/** Hidden check by the host, only there. If the check itself is down, real owners still get in. */
async function isRobot(): Promise<boolean> {
  if (!process.env.VERCEL) return false;
  try {
    return (await checkBotId()).isBot;
  } catch (err) {
    await reportServerError(err, { area: "system", detail: "robot check" });
    return false;
  }
}

/**
 * Registers a shop. It goes through here and not straight to the sign-in service, so that
 * programs can be stopped and every rule is checked. The sign-up trigger makes the shop,
 * which opens only after the admin activates it.
 */
export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return fail("NOT_CONFIGURED", 503);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("BAD_REQUEST");
  }
  const text = (key: string, max: number) => String(body[key] ?? "").trim().slice(0, max);
  // `website` is a box nobody can see: only a program fills it
  if (text("website", 10) || (await isRobot())) return fail("ROBOT", 403);

  const shopName = text("shopName", 60);
  const category = text("category", 20);
  const phone = text("phone", 30);
  const email = normalizeEmail(text("email", 300));
  const password = String(body.password ?? "");
  if (!shopName) return fail("NAME_REQUIRED");
  if (!Object.hasOwn(CATEGORY_PRESETS, category)) return fail("BAD_REQUEST");
  if ((phone.match(/\p{Nd}/gu) ?? []).length < 10) return fail("INVALID_PHONE");
  if (!isValidEmail(email) || email.endsWith(`@${STAFF_EMAIL_DOMAIN}`)) return fail("INVALID_EMAIL");
  if (passwordProblem(password, { email, phone, shopName })) return fail("WEAK_PASSWORD");

  const db = createAdminSupabaseClient();
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const who = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY).update(address).digest("hex").slice(0, 32);
  const { data: allowed, error: limitError } = await db.rpc("service_signup_allowed", { p_who: who });
  if (limitError) {
    await reportServerError(limitError, { area: "system", detail: "service_signup_allowed" });
    return fail("FAILED", 500);
  }
  if (!allowed) return fail("TOO_MANY", 429);

  const { data: created, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { shop_name: shopName, full_name: text("ownerName", 50) || shopName, category, phone_wa: phone },
  });
  if (error || !created?.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") return fail("EMAIL_TAKEN", 409);
    if (error?.code === "email_address_invalid") return fail("INVALID_EMAIL");
    if (error?.code === "weak_password") return fail("WEAK_PASSWORD");
    await reportServerError(error ?? new Error("createUser: no user"), { area: "system", detail: "sign up" });
    return fail("FAILED", 500);
  }
  // A message that didn't leave doesn't undo the registration: it can be sent again
  await sendEmailCheck(db, created.user.id);
  return NextResponse.json({ ok: true });
}
