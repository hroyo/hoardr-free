import { estimateClaim, estimateOpen, estimatePass, estimateRegret, estimateSave } from "./estimates.js";
import { availabilityRisk, feasibilityScaler, universalBase } from "./universal.js";
import type { FeedCandidate, FeedContext, FeedListingState, FeedProfileSlice, RankResult, RankedRow } from "./types.js";
import { countableTags } from "../../read-models/taste-tags.js";

/** Bump when the formula or weights change — travels in responses and onto
 * `last_served_ranker`, never persisted as a score. */
export const RANKER_VERSION = "for_you-2026-12-15.v1";

// Outcome weights (plan 21 §4) — claim is the funnel's prize, pass and
// regret subtract, availability + feasibility multiply at the end.
const W_OPEN = 1.0;
const W_SAVE = 1.6;
const W_CLAIM = 2.4;
const W_PASS = 1.2;
const W_REGRET = 1.0;
/** Wildcard cadence: roughly every ~10th emitted position is a surprise slot. */
const WILDCARD_EVERY = 10;
/** ~5% of wildcard slots are genuinely random — the control group (§3.11). */
const WILDCARD_CONTROL_RATE = 0.05;
/** Similarity diversity decay per same-cluster sibling already emitted. */
const DIVERSITY_DECAY = 0.8;

/** Wildcard score — surprise-ranked (scrollStopper/dealShock/scarcity/niche),
 * deliberately NOT the profile's taste: exploration provenance stays clean. */
function wildcardScore(candidate: FeedCandidate): number {
  const a = candidate.attrs;
  const num = (k: string) => (typeof a[k] === "number" ? (a[k] as number) : 0);
  const scarcity = { commonplace: 0, uncommon: 1, rare_find: 2, one_of_a_kind: 3 }[String(a.scarcityFeel ?? "")] ?? 0;
  const niche = a.appealBreadth === "hyper_niche" ? 1 : 0;
  return num("scrollStopper") + num("dealShock") + 0.8 * scarcity + niche;
}

/** Cluster signature for diversity — tags+size+style+category (audit §3.12:
 * canonical_category alone misses same-vibe-different-shelf pileups). */
function clusterKey(candidate: FeedCandidate): string {
  const tags = countableTags(candidate.attrs);
  const cat = tags.find((t) => t.startsWith("canonical_category:"))?.split(":")[1] ?? "misc";
  const style = tags.find((t) => t.startsWith("aesthetic_styles:"))?.split(":")[1] ?? "";
  const size = typeof candidate.attrs.sizeClass === "string" ? candidate.attrs.sizeClass : "";
  return `${cat}|${style}|${size}`;
}

/** Deterministic seeded pick for the ~5% control slots — a real PRNG would
 * make serves irreproducible; hash-based selection keeps control slots
 * stable per (user, day, candidate pool) and auditable after the fact. */
function seededUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

/**
 * `for_you` ranking — plan 21 §4:
 *   display_score = universal_base + w·estimates × availability × feasibility
 *   then wildcard slots, similarity diversity decay, and tail-sinking of
 *   passed/suppressed rows (never removed).
 * Cold start: an empty profile yields pure universal order — personalization
 * can never be worse than the baseline it must beat.
 */
export function rankFeed(
  candidates: FeedCandidate[],
  profile: FeedProfileSlice,
  states: ReadonlyMap<string, FeedListingState>,
  ctx: FeedContext
): RankResult {
  type Scored = { candidate: FeedCandidate; row: RankedRow; cluster: string; tail: boolean };
  const scored: Scored[] = candidates.map((candidate) => {
    const state = states.get(candidate.listingId);
    const universal = universalBase(candidate, ctx.now);
    const open = estimateOpen(candidate, profile, state);
    const save = estimateSave(candidate, profile, state);
    const claim = estimateClaim(candidate, profile, state);
    const pass = estimatePass(candidate, profile, state);
    const regret = estimateRegret(candidate, profile);
    const linear = universal + W_OPEN * open.score + W_SAVE * save.score + W_CLAIM * claim.score
      - W_PASS * pass.score - W_REGRET * regret.score;
    const availability = availabilityRisk(candidate, ctx.now);
    const feasibility = feasibilityScaler(candidate.attrs, profile.physics);
    const score = linear * availability * feasibility.factor;
    const tail = Boolean(state?.passedAt ?? state?.suppressedAt ?? state?.claimedAt);
    // Reason priority: the *why it moved* facts first (lacks/owns/sat), then
    // the taste-evidence tags — cap at 2 keeps cards readable.
    const reasons = [...feasibility.reasons, ...pass.reasons, ...open.reasons, ...save.reasons, ...claim.reasons, ...regret.reasons];
    return {
      candidate,
      cluster: clusterKey(candidate),
      tail,
      row: {
        listingId: candidate.listingId,
        order: 0,
        score,
        components: {
          universal, open: open.score, save: save.score, claim: claim.score,
          pass: pass.score, regret: regret.score, availability,
          feasibility: feasibility.factor, diversity: 1
        },
        wildcard: false,
        wildcardControl: false,
        reasons: tail ? ["you passed on this — kept for reference"] : reasons.slice(0, 2)
      }
    };
  });

  // Tail rows (passed/suppressed/claimed) sort below everything — present,
  // never recommended. Within-tail order still follows score.
  const live = scored.filter((s) => !s.tail);
  const tail = scored.filter((s) => s.tail);
  live.sort((a, b) => b.row.score - a.row.score);
  tail.sort((a, b) => b.row.score - a.row.score);

  // Wildcard reservation — before diversity decay, every ~10th emitted slot
  // is reserved for a surprise pick: the highest wildcardScore not already
  // in the live order's top block, or (5%) a seeded-random control pick.
  const ordered: Scored[] = [];
  const remaining = [...live];
  const daySeed = `${ctx.userId}:${ctx.now.toISOString().slice(0, 10)}`;
  while (remaining.length > 0) {
    const nextPosition = ordered.length + 1;
    if (nextPosition % WILDCARD_EVERY === 0 && remaining.length > 1) {
      const isControl = seededUnit(`${daySeed}:${nextPosition}`) < WILDCARD_CONTROL_RATE;
      let pickIndex = -1;
      if (isControl) {
        pickIndex = Math.floor(seededUnit(`${daySeed}:control:${nextPosition}`) * remaining.length);
      } else {
        let best = -Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const w = wildcardScore(remaining[i]!.candidate);
          if (w > best) { best = w; pickIndex = i; }
        }
        if (best <= 0) pickIndex = -1;
      }
      if (pickIndex >= 0) {
        const [pick] = remaining.splice(pickIndex, 1);
        pick!.row.wildcard = true;
        pick!.row.wildcardControl = isControl;
        pick!.row.reasons = [isControl ? "wild card — the control group" : "your hoardr slipped this in", ...pick!.row.reasons.slice(0, 1)];
        ordered.push(pick!);
        continue;
      }
    }
    // Similarity diversity decay — greedy: each emitted row demotes unscored
    // siblings in its cluster so the pile can't pile up one vibe.
    remaining.forEach((s) => {
      s.row.components.diversity *= ordered.some((o) => o.cluster === s.cluster)
        ? DIVERSITY_DECAY : 1;
    });
    let bestIdx = 0;
    let bestEffective = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const effective = remaining[i]!.row.score * remaining[i]!.row.components.diversity;
      if (effective > bestEffective) { bestEffective = effective; bestIdx = i; }
    }
    const [next] = remaining.splice(bestIdx, 1);
    next!.row.score = next!.row.score * next!.row.components.diversity;
    ordered.push(next!);
  }

  const rows = [...ordered, ...tail].map((s, i) => { s.row.order = i; return s.row; });
  return { rankerVersion: RANKER_VERSION, rows };
}
