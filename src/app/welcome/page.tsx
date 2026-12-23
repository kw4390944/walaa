import type { Metadata } from "next";
import { WelcomeClient } from "./welcome-client";

export const metadata: Metadata = {
  title: "تاني",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function WelcomePage() {
  return <WelcomeClient />;
}
