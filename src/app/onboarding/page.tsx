import { redirect } from "next/navigation";

export default function BusinessOnboardingPage() {
  redirect("/login?view=signup");
}
