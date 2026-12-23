import { getBrowserSupabase } from "@/lib/supabase-live";

/** Puts the newest copy of the database, still encrypted, in the admin's downloads */
export async function saveBackup(): Promise<boolean> {
  const session = (await getBrowserSupabase()?.auth.getSession())?.data.session;
  if (!session) return false;
  try {
    const res = await fetch("/api/admin/backup", { headers: { authorization: `Bearer ${session.access_token}` } });
    if (!res.ok) return false;
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = res.headers.get("x-file-name") ?? "tany.tanybackup";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return true;
  } catch {
    return false;
  }
}
