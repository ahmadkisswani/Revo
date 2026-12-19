import { describe, expect, it } from "vitest";
import { rankForYou, type Candidate } from "../src/modules/posts/rank";

const now = Date.parse("2026-12-19T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
const base = (id: string, extra: Partial<Candidate> = {}): Candidate => ({
  id,
  similarity: 0,
  createdAt: hoursAgo(1),
  likes: 0,
  comments: 0,
  garage: false,
  seen: false,
  ...extra,
});

describe("For you order", () => {
  it("puts posts close to your taste first", () => {
    const order = rankForYou([base("plain"), base("match", { similarity: 0.8 })], now);
    expect(order[0]).toBe("match");
  });

  it("puts a seen post below the same post unseen", () => {
    const order = rankForYou(
      [base("seen", { similarity: 0.7, seen: true }), base("new", { similarity: 0.6 })],
      now,
    );
    expect(order).toEqual(["new", "seen"]);
  });

  it("favours popular and fresh posts when there is no taste yet", () => {
    const order = rankForYou(
      [
        base("old", { createdAt: hoursAgo(24 * 10) }),
        base("popular", { likes: 40, comments: 5 }),
        base("fresh"),
      ],
      now,
    );
    expect(order).toEqual(["popular", "fresh", "old"]);
  });

  it("gives places 4, 7 and 10 to posts from outside your taste", () => {
    const close = Array.from({ length: 12 }, (_, i) => base(`t${i}`, { similarity: 0.9 - i * 0.01 }));
    const others = ["o1", "o2", "o3"].map((id, i) => base(id, { likes: 30 - i * 10 }));
    const order = rankForYou([...close, ...others], now);
    expect([order[3], order[6], order[9]]).toEqual(["o1", "o2", "o3"]);
    expect(order.slice(0, 3)).toEqual(["t0", "t1", "t2"]);
    expect(new Set(order).size).toBe(15);
  });
});
