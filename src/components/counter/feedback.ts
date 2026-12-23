/** What the hand and ear notice after a scan: one short sound and buzz for done, another for a problem. */

/** Kept on this phone only */
const OFF_KEY = "tany-counter-quiet";

let context: AudioContext | null = null;

export function feedbackOn(): boolean {
  try {
    return window.localStorage.getItem(OFF_KEY) !== "1";
  } catch {
    return true;
  }
}

export function setFeedbackOn(on: boolean) {
  try {
    if (on) window.localStorage.removeItem(OFF_KEY);
    else window.localStorage.setItem(OFF_KEY, "1");
  } catch {
    // Private mode: stays as it was
  }
}

function audio(): AudioContext | null {
  try {
    context ??= new AudioContext();
    return context;
  } catch {
    return null;
  }
}

/** Phones allow sound only after a tap, so the first taps on the page open it. Returns the clean-up. */
export function listenForFirstTap(): () => void {
  const open = () => {
    if (!feedbackOn()) return;
    const ctx = audio();
    if (ctx && ctx.state !== "running") void ctx.resume().catch(() => {});
  };
  const events = ["touchend", "click", "keydown"] as const;
  events.forEach((e) => window.addEventListener(e, open, { passive: true }));
  return () => events.forEach((e) => window.removeEventListener(e, open));
}

type Note = { hz: number; at: number; length: number };
const SOUNDS: Record<"ok" | "bad", { wave: OscillatorType; volume: number; notes: Note[] }> = {
  // Two rising bell notes
  ok: { wave: "sine", volume: 0.35, notes: [{ hz: 880, at: 0, length: 0.14 }, { hz: 1318.5, at: 0.09, length: 0.26 }] },
  // Two low falling ones
  bad: { wave: "triangle", volume: 0.45, notes: [{ hz: 330, at: 0, length: 0.16 }, { hz: 220, at: 0.18, length: 0.28 }] },
};

function play(ctx: AudioContext, kind: "ok" | "bad") {
  const { wave, volume, notes } = SOUNDS[kind];
  for (const { hz, at, length } of notes) {
    const start = ctx.currentTime + 0.01 + at;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.type = wave;
    tone.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    tone.connect(gain).connect(ctx.destination);
    tone.start(start);
    tone.stop(start + length + 0.02);
  }
}

export function feedback(kind: "ok" | "bad") {
  if (typeof window === "undefined" || !feedbackOn()) return;
  // iPhones have no vibration: the sound alone does it there
  navigator.vibrate?.(kind === "ok" ? 60 : [80, 60, 80]);
  const ctx = audio();
  if (!ctx) return;
  if (ctx.state === "running") {
    play(ctx, kind);
    return;
  }
  // Asleep: wake it, but a sound that comes late says the wrong thing
  const asked = Date.now();
  void ctx
    .resume()
    .then(() => {
      if (Date.now() - asked < 400) play(ctx, kind);
    })
    .catch(() => {});
}
