import type { Metadata } from "next";
import { ConfirmClient } from "./confirm-client";

export const metadata: Metadata = {
  title: "تاني",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ConfirmPage() {
  return <ConfirmClient />;
}
