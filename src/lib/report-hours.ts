/** The shop's day starts here: 1 am belongs to the evening before it */
const DAY_START = 5;
/** Fewer bars than this look like a mistake, not a chart */
const MIN_BARS = 8;

export interface HourBar {
  hour: number;
  visits: number;
}

/** The hours to draw, in the order of a shop's day, from the first busy one to the last */
export function hourBars(hours: Record<string, number>): HourBar[] {
  const day = Array.from({ length: 24 }, (_, i) => {
    const hour = (i + DAY_START) % 24;
    return { hour, visits: Number(hours[String(hour)] ?? 0) };
  });
  let from = day.findIndex((b) => b.visits > 0);
  if (from < 0) return [];
  let to = day.length - 1;
  while (day[to].visits === 0) to--;
  while (to - from + 1 < MIN_BARS) {
    if (from > 0) from--;
    if (to - from + 1 < MIN_BARS && to < day.length - 1) to++;
  }
  return day.slice(from, to + 1);
}

/** The busiest hour, the earliest one when two are equal */
export function busiestHour(bars: HourBar[]): HourBar | null {
  return bars.reduce<HourBar | null>((top, b) => (b.visits > (top?.visits ?? 0) ? b : top), null);
}
