import { landingMetadata } from "./metadata";
import { StartClient } from "./start-client";

export const metadata = landingMetadata;

/** The landing page's first address; links to it are already shared, so it stays. */
export default function StartPage() {
  return <StartClient />;
}
