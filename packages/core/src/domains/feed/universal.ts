import type { FeedCandidate } from "./types.js";

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Freshness multiplier — exponential decay, ~72h e-folding. A 3-day-old
 * free listing is meaningfully less likely to still be there; the proxy is
 * deliberately gentle (curb drops die in hours, furniture lingers). */
export function availabilityRisk(candidate: FeedCandidate, now: Date): number {
  const ageHours = Math.max(0, (now.getTime() - new Date(candidate.createdAt).getTime()) / 3_600_000);
  return 0.4 + 0.6 * Math.exp(-ageHours / 72);
}

/** Score-free universal ordering — the baseline every personalized step must
 * beat (plan 21 Slice 0/§4): freshness + deal shock + scroll-stoppingness,
 * minus quality flags. An empty profile must rank exactly by this. */
export function universalBase(candidate: FeedCandidate, now: Date): number {
  const attrs = candidate.attrs;
  const ageHours = Math.max(0, (now.getTime() - new Date(candidate.createdAt).getTime()) / 3_600_000);
  const freshness = 6 * Math.exp(-ageHours / 72);
  const dealShock = typeof attrs.dealShock === "number" ? attrs.dealShock : 0;
  const scrollStopper = typeof attrs.scrollStopper === "number" ? attrs.scrollStopper : 0;
  const flags = Array.isArray(attrs.qualityFlags) ? attrs.qualityFlags.length : 0;
  return freshness + 1.5 * dealShock + scrollStopper - 1.5 * flags;
}

/** Continuous feasibility scaler (audit §3.7/§5): ownership gates multiply
 * desire, never subtract — and never cliff. A `lacks`∩`requires` hit scales
 * down by the verified requirement probability; an `owns`∩`requires` hit
 * scales up by own-strength. Returns the multiplier + human reasons. */
export function feasibilityScaler(
  attrs: Record<string, unknown>,
  physics: Record<string, unknown>
): { factor: number; reasons: string[] } {
  const requires = attrs.requires as Record<string, number> | undefined;
  if (!requires || typeof requires !== "object") return { factor: 1, reasons: [] };
  const lacks = (physics.lacks as Record<string, number> | undefined) ?? {};
  const owns = (physics.owns as Record<string, number> | undefined) ?? {};
  let factor = 1;
  const reasons: string[] = [];
  for (const [tag, prob] of Object.entries(requires)) {
    const p = clamp01(prob);
    if (p < 0.5) continue;
    if (lacks[tag] !== undefined) {
      factor *= 1 - 0.7 * p;
      reasons.push(`demoted — you taught no ${tag.replaceAll("_", " ")}`);
    } else if (owns[tag] !== undefined) {
      const strength = clamp01(owns[tag]);
      factor *= 1 + 0.3 * p * strength;
      reasons.push(`promoted — you have a ${tag.replaceAll("_", " ")}`);
    }
  }
  return { factor, reasons };
}
