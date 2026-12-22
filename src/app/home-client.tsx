"use client";

import { useEffect, useState } from "react";
import { isRunningStandalone } from "@/lib/use-install";
import { InstalledEntry } from "./installed-entry";
import { StartClient } from "./start/start-client";

/**
 * The bare address: the landing page in a browser. Inside a home-screen app it
 * opens the customer's card instead; the CSS keeps the landing page from
 * flashing there before this has decided.
 */
export function HomeClient() {
  const [installed, setInstalled] = useState(false);
  useEffect(() => setInstalled(isRunningStandalone()), []);

  if (installed) return <InstalledEntry />;
  return (
    <div className="browser-only">
      <StartClient />
    </div>
  );
}
