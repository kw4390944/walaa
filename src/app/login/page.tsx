import { LoginClient } from "./login-client";

/** Rendered per request so /login?view=signup opens on the right screen with no flash. */
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginClient />;
}
