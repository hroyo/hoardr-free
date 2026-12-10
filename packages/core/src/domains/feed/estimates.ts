import { countableTags } from "../../read-models/taste-tags.js";
import type { Estimate, FeedCandidate, FeedListingState, FeedProfileSlice } from "./types.js";

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Signed taste affinity — Σ(pos−neg) over the candidate's countable tags,
 * tanh-squashed to [−1,1] so broad facet bags can't run away. `sat` tags
 * count as their own penalty channel (claimed category → saturated demand). */
function tagEvidence(candidate: FeedCandidate, profile: FeedProfileSlice): { affinity: number; saturation: number; topTags: string[] } {
  let sum = 0;
  let sat = 0;
  const scored: { tag: string; net: number }[] = [];
  for (const tag of countableTags(candidate.attrs)) {
    const w = profile.tagWeights[tag];
    if (!w) continue;
    const net = w.pos - w.neg;
    if (net !== 0) scored.push({ tag, net });
    sum += net;
    if (w.sat !== undefined && w.sat > 0) sat += w.sat;
  }
  scored.sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return { affinity: Math.tanh(sum / 6), saturation: Math.min(1, sat), topTags: scored.slice(0, 3).map((s) => s.tag) };
}

const label = (tag: string) => tag.slice(tag.indexOf(":") + 1).replaceAll("_", " ");

/** P(open | served) — the funnel's top. Novelty counts (seenCount damps),
 * taste affinity pulls, logistics distance pushes back. */
export function estimateOpen(candidate: FeedCandidate, profile: FeedProfileSlice, state: FeedListingState | undefined): Estimate {
  const { affinity, topTags } = tagEvidence(candidate, profile);
  const novelty = 1 / (1 + (state?.seenCount ?? 0));
  const score = clamp01(0.35 + 0.4 * Math.max(0, affinity) * novelty - 0.15 * (state?.seenCount ?? 0) * 0.1);
  const reasons = topTags.filter((t) => (profile.tagWeights[t]?.pos ?? 0) > (profile.tagWeights[t]?.neg ?? 0)).slice(0, 1)
    .map((t) => `you keep opening ${label(t)}`);
  return { score, reasons };
}

/** P(save | open) — conditional naming is deliberate (audit §3.2): reads as
 * "likely to save given open," so a conditional chain can replace the
 * weighted sum when the data earns it. */
export function estimateSave(candidate: FeedCandidate, profile: FeedProfileSlice, state: FeedListingState | undefined): Estimate {
  const { affinity, topTags } = tagEvidence(candidate, profile);
  const boosted = state?.openedAt ? 0.1 : 0;
  const score = clamp01(0.15 + 0.5 * Math.max(0, affinity) + boosted);
  const reasons = topTags.filter((t) => (profile.tagWeights[t]?.pos ?? 0) >= 2).slice(0, 1)
    .map((t) => `strong on ${label(t)}`);
  return { score, reasons };
}

/** P(claim | save) — the outcome that matters. Desire dims (dealShock,
 * fixPayoff) and distance do real work here. */
export function estimateClaim(candidate: FeedCandidate, profile: FeedProfileSlice, state: FeedListingState | undefined): Estimate {
  const { affinity } = tagEvidence(candidate, profile);
  const deal = typeof candidate.attrs.dealShock === "number" ? candidate.attrs.dealShock : 0;
  const near = candidate.distanceMeters !== undefined && candidate.distanceMeters <= 5000 ? 0.1 : 0;
  const saved = state?.savedAt ? 0.15 : 0;
  const score = clamp01(0.05 + 0.45 * Math.max(0, affinity) + 0.08 * deal + near + saved);
  const reasons: string[] = deal >= 2 ? ["a real find at this price"] : [];
  return { score, reasons };
}

/** P(pass | served) — negative affinity plus already-passed state. Pass
 * likelihood subtracts from display score; a prior pass sinks to tail
 * regardless (rank.ts), this measures the propensity. */
export function estimatePass(candidate: FeedCandidate, profile: FeedProfileSlice, state: FeedListingState | undefined): Estimate {
  const { affinity, saturation } = tagEvidence(candidate, profile);
  const prior = state?.passedAt ? 1 : 0;
  // `sat` pulls toward pass: claimed demand is satisfied demand — "no second
  // dining tables" (claim folds record sat on category-aware eligible tags).
  const score = clamp01(0.2 + 0.5 * Math.max(0, -affinity) + 0.5 * saturation + 0.8 * prior);
  const reasons: string[] = saturation > 0 ? ["you already claimed one of these"] : [];
  return { score, reasons };
}

/** P(regret | claim) — quality flags + logistics mismatch drive post-claim
 * regret, the loss term that keeps "looks good, goes wrong" honest. */
export function estimateRegret(candidate: FeedCandidate, profile: FeedProfileSlice): Estimate {
  const flags = Array.isArray(candidate.attrs.qualityFlags) ? candidate.attrs.qualityFlags.length : 0;
  const logistics = typeof profile.physics.logisticsBias === "number" ? profile.physics.logisticsBias : 0;
  const score = clamp01(0.1 + 0.15 * flags + logistics);
  const reasons: string[] = flags > 0 ? ["flagged rough by the judge"] : [];
  return { score, reasons };
}
