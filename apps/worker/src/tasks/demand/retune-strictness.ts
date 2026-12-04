import type { PolicyVersion } from "@hoardr/contracts";

export type DemandOutcomeRatio = {
  userId: string;
  claimedCount: number;
  passedCount: number;
};

export type StrictnessRetuneProposal = {
  userId: string;
  direction: "raise" | "lower" | "hold";
  reason: string;
  proposedConfigJson: Record<string, unknown>;
};

/**
 * Pure strictness-retune decision logic for the demand worker. The executor
 * that calls this must write proposals only as new DRAFT policy_versions and
 * must never mutate taste profile weights inline.
 */
export function proposeStrictnessRetune(
  outcome: DemandOutcomeRatio,
  currentPolicy: Pick<PolicyVersion, "configJson">
): StrictnessRetuneProposal {
  const total = outcome.claimedCount + outcome.passedCount;
  const current = typeof currentPolicy.configJson["strictnessThreshold"] === "number"
    ? currentPolicy.configJson["strictnessThreshold"] as number
    : 0.55;
  if (total < 10) {
    return {
      userId: outcome.userId,
      direction: "hold",
      reason: "Not enough claimed/passed outcomes to retune strictness safely.",
      proposedConfigJson: { ...currentPolicy.configJson, strictnessThreshold: current }
    };
  }
  const passRatio = outcome.passedCount / total;
  const direction = passRatio > 0.8 ? "raise" : passRatio < 0.35 ? "lower" : "hold";
  const delta = direction === "lower" ? -0.05 : direction === "raise" ? 0.05 : 0;
  const strictnessThreshold = Math.round(Math.max(0.45, Math.min(0.85, current + delta)) * 100) / 100;
  return {
    userId: outcome.userId,
    direction,
    reason: direction === "hold"
      ? `Pass ratio ${passRatio.toFixed(2)} is inside the healthy band.`
      : `Pass ratio ${passRatio.toFixed(2)} suggests strictness should ${direction}.`,
    proposedConfigJson: { ...currentPolicy.configJson, strictnessThreshold }
  };
}
