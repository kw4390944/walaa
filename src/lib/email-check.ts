import { appAddress, escapeHtml, mailIsOn, mailPage, sendMail } from "@/lib/mail";
import { reportServerError } from "@/lib/report-error-server";
import type { createAdminSupabaseClient } from "@/lib/supabase/admin";

/** Server only. Sends a new owner the link that shows the email is theirs. */
export async function sendEmailCheck(db: ReturnType<typeof createAdminSupabaseClient>, ownerId: string): Promise<{ ok: boolean; code?: string }> {
  if (!mailIsOn()) return { ok: false, code: "NOT_CONFIGURED" };
  const { data, error } = await db.rpc("service_email_check", { p_owner_id: ownerId });
  if (error) {
    await reportServerError(error, { area: "system", detail: "service_email_check" });
    return { ok: false, code: "FAILED" };
  }
  if (!data?.ok) return { ok: false, code: String(data?.code ?? "FAILED") };
  // After the #, so the link's secret never reaches a server log
  const href = `${appAddress()}/confirm#${data.token}`;
  try {
    await sendMail({
      to: data.email,
      subject: "أكّد إيميلك في تاني",
      text: `أهلاً، سجّلت محل «${data.shopName}» في تاني.\nافتح الرابط ده عشان نتأكد إن الإيميل بتاعك:\n${href}\n\nلو مش انت اللي سجّلت، سيب الرسالة دي.`,
      html: mailPage("أكّد إيميلك", `سجّلت محل «${escapeHtml(String(data.shopName))}» في تاني. دوس على الزرار عشان نتأكد إن الإيميل بتاعك.<br><span style="font-size:14px;color:#6b5a7d">لو مش انت اللي سجّلت، سيب الرسالة دي.</span>`, { href, text: "أيوه، ده إيميلي" }),
    });
    return { ok: true };
  } catch (err) {
    await reportServerError(err, { area: "system", detail: "email check" });
    return { ok: false, code: "FAILED" };
  }
}
