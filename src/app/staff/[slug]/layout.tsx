import type { Metadata } from "next";

/** Staff who add their sign-in page to the home screen get the shop app. */
export const metadata: Metadata = {
  manifest: "/dashboard.webmanifest",
  appleWebApp: { capable: true, title: "تاني للمحل", statusBarStyle: "black-translucent" },
};

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return children;
}
