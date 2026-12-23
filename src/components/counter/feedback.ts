/** One place for what the hand and ear notice (item 78 adds the sounds and the off switch). */
export function feedback(kind: "ok" | "bad") {
  if (typeof navigator !== "undefined") navigator.vibrate?.(kind === "ok" ? 60 : [80, 60, 80]);
}
