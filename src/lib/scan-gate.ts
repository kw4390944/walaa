/** Pull a 6-character stamp code out of a scanned QR or typed text. */
export function extractStampCode(raw: string): string | null {
  const text = raw.trim().toUpperCase().replace(/^WALAA:CARD:/, "");
  const clean = text.replace(/[^0-9A-Z]/g, "");
  return clean.length === 6 ? clean : null;
}

type Entry = { seenAt: number; settledAt: number; state: "busy" | "done" | "failed" };

/**
 * Decides when a code in front of the camera counts as a new scan.
 * - It is handled once, not once per video frame.
 * - After a mistake or a lost connection it is read again 2 seconds later, camera still open.
 * - After a stamp the phone usually stays in front for a moment: that is not a second visit,
 *   so the code has to leave the picture for 2 seconds first.
 */
export class ScanGate {
  private codes = new Map<string, Entry>();
  constructor(private readonly waitMs = 2000) {}

  /** The code is in the picture. True = handle it now. */
  take(code: string, now = Date.now()): boolean {
    const e = this.codes.get(code);
    if (e) {
      const since = e.state === "failed" ? now - e.settledAt : now - e.seenAt;
      e.seenAt = now;
      if (e.state === "busy" || since < this.waitMs) return false;
    }
    this.codes.set(code, { seenAt: now, settledAt: now, state: "busy" });
    return true;
  }

  /** The code is in the picture while something else is on the screen. */
  touch(code: string, now = Date.now()) {
    const e = this.codes.get(code);
    if (e) e.seenAt = now;
  }

  settle(code: string, state: "done" | "failed", now = Date.now()) {
    const e = this.codes.get(code);
    if (e) {
      e.state = state;
      e.settledAt = now;
    }
  }
}
