import { areaText } from "@/lib/admin-text";
import { appAddress, escapeHtml, mailIsOn, mailPage, sendMail } from "@/lib/mail";
import { reportServerError } from "@/lib/report-error-server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

interface Fault {
  id: string;
  area: string | null;
  message: string;
  path: string | null;
  times: number;
  shopName: string | null;
}

/** New faults in one message, once an hour at most (the database counts). Never throws. */
export async function mailNewErrors(): Promise<void> {
  if (!mailIsOn() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const db = createAdminSupabaseClient();
  const { data, error } = await db.rpc("service_errors_to_mail");
  if (error) return reportServerError(error, { area: "system", detail: "service_errors_to_mail" });
  const faults = (Array.isArray(data) ? data : []) as Fault[];
  if (!faults.length) return;
  const title = faults.length === 1 ? "حصل عطل في تاني" : `حصل ${faults.length} أعطال في تاني`;
  const shown = faults.slice(0, 10);
  const where = (f: Fault) => [areaText(f.area, true), f.shopName, f.times > 1 ? `اتكرر ${f.times} مرة` : null].filter(Boolean).join(" · ");
  try {
    await sendMail({
      to: process.env.ALERTS_EMAIL || process.env.SMTP_USER!,
      subject: title,
      text: `${shown.map((f) => `${where(f)}\n${f.message}\n${f.path ?? ""}`).join("\n\n")}\n\n${appAddress()}/admin/system`,
      html: mailPage(
        title,
        shown
          .map((f) => `<p style="margin:0 0 14px"><b>${escapeHtml(where(f))}</b><br><span dir="ltr" style="display:block;text-align:left;font-size:13px;color:#6b5a7d">${escapeHtml(f.message)}${f.path ? `<br>${escapeHtml(f.path)}` : ""}</span></p>`)
          .join("") + (faults.length > shown.length ? `<p>و${faults.length - shown.length} كمان في صفحة السيستم</p>` : ""),
        { href: `${appAddress()}/admin/system`, text: "افتح صفحة السيستم" },
      ),
    });
  } catch (err) {
    await db.rpc("service_errors_not_mailed", { p_ids: faults.map((f) => f.id) });
    await reportServerError(err, { area: "system", detail: "error mail" });
  }
}
