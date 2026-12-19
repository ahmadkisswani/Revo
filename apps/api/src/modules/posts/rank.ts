/** A post that could go into someone's For you list, with what ranking needs to know. */
export interface Candidate {
  id: string;
  /** Closeness to the person's taste, 0 to 1 (0 when it didn't come from their taste). */
  similarity: number;
  createdAt: string;
  likes: number;
  comments: number;
  /** About a car make in the person's garage. */
  garage: boolean;
  /** The person has already seen it. */
  seen: boolean;
}

/**
 * In each 10 places, 3 go to posts that didn't come from the person's taste (popular and
 * fresh ones, best first): about 70% "like what you enjoy", 30% popular and different.
 */
const OTHER_SLOTS = new Set([3, 6, 9]);

const score = (c: Candidate, now: number) => {
  const ageHours = Math.max(0, now - Date.parse(c.createdAt)) / 3_600_000;
  const fresh = Math.exp(-ageHours / 72);
  const popular = Math.min(1, Math.log1p(c.likes + 2 * c.comments) / Math.log(51));
  const value = 0.6 * c.similarity + 0.25 * fresh + 0.15 * popular + (c.garage ? 0.1 : 0);
  return c.seen ? value * 0.3 : value;
};

/**
 * The For you order (ADR 0023): close to your taste, fresh, popular, your garage's cars; seen
 * posts lower. When there is a taste, places 4, 7 and 10 of every 10 go to the best posts that
 * didn't come from it.
 */
export function rankForYou(candidates: Candidate[], now: number): string[] {
  const unique = [...new Map(candidates.map((c) => [c.id, c])).values()];
  const ranked = unique
    .map((c) => ({ c, s: score(c, now) }))
    .sort((a, b) => b.s - a.s || a.c.id.localeCompare(b.c.id))
    .map((entry) => entry.c);
  if (!ranked.some((c) => c.similarity > 0)) return ranked.map((c) => c.id);

  const different = ranked.filter((c) => c.similarity === 0);
  const close = ranked.filter((c) => c.similarity > 0);
  const order: string[] = [];
  while (close.length > 0 || different.length > 0) {
    const takeDifferent = OTHER_SLOTS.has(order.length % 10) || close.length === 0;
    const next =
      takeDifferent && different.length > 0 ? different.shift()! : (close.shift() ?? different.shift()!);
    order.push(next.id);
  }
  return order;
}
