import { redirect } from "next/navigation";

export default function LegacyStaffConsoleRedirectPage() {
  redirect("/dashboard/stamp");
}
