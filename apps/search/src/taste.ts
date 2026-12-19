/**
 * A person's taste: one vector that points the way of the posts and people they enjoyed.
 * Old taste fades a little with every new signal, so interests can change over time.
 */

/** How much of the old taste is kept each time something new is learned. */
const KEEP = 0.9;
/** Interest tags lose half their weight every 30 days. */
const HALF_LIFE_MS = 30 * 86_400_000;

const unit = (v: number[]): number[] => {
  const size = Math.hypot(...v);
  return size > 0 ? v.map((x) => x / size) : v;
};

/** The old taste (or none) moved toward these vectors, each pulling by its weight. */
export function blend(old: number[] | null, items: { values: number[]; weight: number }[]): number[] {
  const usable = items.filter((item) => item.values.length > 0 && item.weight > 0);
  if (usable.length === 0) return old ?? [];
  const size = old?.length ?? usable[0]!.values.length;
  const sum = old ? old.map((x) => x * KEEP) : new Array<number>(size).fill(0);
  const total = usable.reduce((all, item) => all + item.weight, 0);
  for (const item of usable) {
    const v = unit(item.values);
    // Each new thing pulls as a share of everything learned now; the old taste stays the anchor.
    const pull = old ? item.weight / (total + 2) : item.weight / total;
    for (let i = 0; i < size; i++) sum[i]! += (v[i] ?? 0) * pull;
  }
  return unit(sum);
}

/** An interest's score after fading since `oldAt`, plus what was just added (times in ms). */
export function fadedScore(old: number, oldAt: number, add: number, now: number): number {
  return old * 0.5 ** (Math.max(0, now - oldAt) / HALF_LIFE_MS) + add;
}
