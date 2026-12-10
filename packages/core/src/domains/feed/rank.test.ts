import { describe, expect, it } from "vitest";
import { rankFeed, RANKER_VERSION } from "./rank.js";
import { universalBase } from "./universal.js";
import type { FeedCandidate, FeedContext, FeedListingState, FeedProfileSlice } from "./types.js";

const NOW = new Date("2026-12-15T12:00:00Z");
const ctx: FeedContext = { userId: "u1", now: NOW };

const candidate = (id: string, attrs: Record<string, unknown> = {}, ageHours = 0): FeedCandidate => ({
  listingId: id,
  createdAt: new Date(NOW.getTime() - ageHours * 3_600_000).toISOString(),
  attrs: { itemType: "furniture.storage", sizeClass: "car_fit", ...attrs }
});

const emptyProfile: FeedProfileSlice = { tagWeights: {}, physics: {} };
const emptyStates = new Map<string, FeedListingState>();

describe("rankFeed", () => {
  it("cold start: empty profile ⇒ pure universal order, never worse", () => {
    const candidates = [
      candidate("old", {}, 96),
      candidate("fresh-deal", { dealShock: 3, scrollStopper: 2 }),
      candidate("fresh-plain", {})
    ];
    const result = rankFeed(candidates, emptyProfile, emptyStates, ctx);
    // expected order = universal base descending
    const expected = [...candidates]
      .sort((a, b) => universalBase(b, NOW) - universalBase(a, NOW))
      .map((c) => c.listingId);
    expect(result.rows.map((r) => r.listingId)).toEqual(expected);
    expect(result.rankerVersion).toBe(RANKER_VERSION);
  });

  it("learned affinity promotes matching candidates above universal order", () => {
    const profile: FeedProfileSlice = {
      tagWeights: { "aesthetic_styles:mid_century": { pos: 6, neg: 0 } },
      physics: {}
    };
    const candidates = [
      candidate("teak", { aestheticStyles: ["mid_century"] }),
      candidate("plain", {})
    ];
    const result = rankFeed(candidates, profile, emptyStates, ctx);
    expect(result.rows[0]!.listingId).toBe("teak");
  });

  it("declared lacks demotes requirement-gated items continuously (no cliff)", () => {
    const profile: FeedProfileSlice = {
      tagWeights: {},
      physics: { lacks: { fireplace: 1 } }
    };
    const candidates = [
      candidate("mantel", { requires: { fireplace: 0.95 } }),
      candidate("chair", {})
    ];
    const result = rankFeed(candidates, profile, emptyStates, ctx);
    const mantel = result.rows.find((r) => r.listingId === "mantel")!;
    expect(mantel.components.feasibility).toBeCloseTo(1 - 0.7 * 0.95, 5);
    expect(mantel.reasons.some((r) => r.includes("no fireplace"))).toBe(true);
  });

  it("passed and suppressed rows sink to tail — present, never recommended", () => {
    const states = new Map<string, FeedListingState>([
      ["passed", { seenCount: 1, seenMs: 900, openedAt: null, savedAt: null, passedAt: "2026-12-15T10:00:00Z", claimedAt: null, suppressedAt: null }]
    ]);
    const result = rankFeed(
      [candidate("passed", { dealShock: 3, scrollStopper: 3 }), candidate("plain", {})],
      emptyProfile, states, ctx
    );
    expect(result.rows[0]!.listingId).toBe("plain");
    expect(result.rows[1]!.listingId).toBe("passed");
    expect(result.rows).toHaveLength(2);
  });

  it("wildcard slots land on the ~10th position with provenance flags", () => {
    const candidates = Array.from({ length: 12 }, (_, i) =>
      // The surprise pick is 5 days old — its scrollStopper alone can't win
      // the score order, so it stays pooled for the wildcard slot to pull.
      candidate(`c${i}`, i === 5 ? { scrollStopper: 3, scarcityFeel: "rare_find" } : {}, i === 5 ? 120 : 0));
    const result = rankFeed(candidates, emptyProfile, emptyStates, ctx);
    const wild = result.rows.find((r) => r.wildcard);
    expect(wild).toBeDefined();
    expect(wild!.order).toBe(9);
    expect(wild!.listingId).toBe("c5");
    expect(wild!.wildcardControl === false).toBe(true);
    expect(wild!.reasons[0]).toContain("slipped this in");
  });

  it("claimed categories saturate: sat weights raise the pass estimate", () => {
    const profile: FeedProfileSlice = {
      tagWeights: { "canonical_category:furniture": { pos: 3, neg: 0, sat: 1 } },
      physics: {}
    };
    const table = candidate("table");
    const withSat = rankFeed([table], profile, emptyStates, ctx).rows[0]!;
    const withoutSat = rankFeed([table], { tagWeights: { "canonical_category:furniture": { pos: 3, neg: 0 } }, physics: {} }, emptyStates, ctx).rows[0]!;
    expect(withSat.components.pass).toBeGreaterThan(withoutSat.components.pass);
    expect(withSat.score).toBeLessThan(withoutSat.score);
    expect(withSat.reasons).toContain("you already claimed one of these");
  });
});
