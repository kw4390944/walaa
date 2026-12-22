import { HomeClient } from "./home-client";
import { landingMetadata } from "./start/metadata";

export const metadata = landingMetadata;

export default function HomePage() {
  return <HomeClient />;
}
