import type { Metadata } from "next";
import { CardsClient } from "./cards-client";

export const metadata: Metadata = {
  title: "كروتي — تاني",
  robots: { index: false, follow: false },
};

export default function CardsPage() {
  return <CardsClient />;
}
