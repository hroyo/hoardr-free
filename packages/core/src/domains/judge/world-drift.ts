import { stableGoldenJson, stableGoldenSha256 } from "./golden-artifact.js";

export type JudgeWorldDistribution = {
  total: number;
  keeper: number;
  reject: number;
  needsReview: number;
  degraded: number;
  costMicros: number;
  confidenceBuckets: Record<string, number>;
  categories: Record<string, number>;
};

export type JudgeWorldDriftConfig = {
  minSampleCount: number;
  maxVerdictRateShift: number;
  maxDegradedRate: number;
  maxConfidenceHistogramShift: number;
  maxCategoryMixShift: number;
  maxCostMicrosPerDay: number;
};

export const DEFAULT_JUDGE_WORLD_DRIFT_CONFIG: JudgeWorldDriftConfig = {
  minSampleCount: 20,
  maxVerdictRateShift: 0.2,
  maxDegradedRate: 0.05,
  maxConfidenceHistogramShift: 0.25,
  maxCategoryMixShift: 0.25,
  maxCostMicrosPerDay: 4_000_000
};

function rate(count: number, total: number): number {
  return total === 0 ? 0 : count / total;
}

function mixShift(left: Record<string, number>, right: Record<string, number>, leftTotal: number, rightTotal: number): number {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  let sum = 0;
  for (const key of keys) sum += Math.abs(rate(left[key] ?? 0, leftTotal) - rate(right[key] ?? 0, rightTotal));
  return sum / 2;
}

export function emptyJudgeWorldDistribution(): JudgeWorldDistribution {
  return { total: 0, keeper: 0, reject: 0, needsReview: 0, degraded: 0, costMicros: 0, confidenceBuckets: {}, categories: {} };
}

export type JudgeWorldDriftResult = {
  status: "passed" | "failed" | "insufficient_evidence";
  checkedAt: string;
  failures: string[];
  current: JudgeWorldDistribution;
  baseline: JudgeWorldDistribution;
  measurements: Record<string, number>;
  resultFingerprint: string;
};

/** Compare a current production verdict window with the preceding baseline window. Pure evidence/alarm computation only — never policy mutation or rollback. */
export function evaluateJudgeWorldDrift(input: {
  current: JudgeWorldDistribution;
  baseline: JudgeWorldDistribution;
  config?: Partial<JudgeWorldDriftConfig>;
  now?: Date;
}): JudgeWorldDriftResult {
  const config = { ...DEFAULT_JUDGE_WORLD_DRIFT_CONFIG, ...input.config };
  const current = input.current;
  const baseline = input.baseline;
  const measurements = {
    keeperRateShift: Math.abs(rate(current.keeper, current.total) - rate(baseline.keeper, baseline.total)),
    rejectRateShift: Math.abs(rate(current.reject, current.total) - rate(baseline.reject, baseline.total)),
    needsReviewRateShift: Math.abs(rate(current.needsReview, current.total) - rate(baseline.needsReview, baseline.total)),
    degradedRate: rate(current.degraded, current.total),
    confidenceHistogramShift: mixShift(current.confidenceBuckets, baseline.confidenceBuckets, current.total, baseline.total),
    categoryMixShift: mixShift(current.categories, baseline.categories, current.total, baseline.total),
    costMicrosPerDay: current.costMicros
  };
  const failures: string[] = [];
  if (current.total >= config.minSampleCount && baseline.total >= config.minSampleCount) {
    if (measurements.keeperRateShift > config.maxVerdictRateShift) failures.push(`keeper rate shifted by ${measurements.keeperRateShift.toFixed(3)} beyond ${config.maxVerdictRateShift}`);
    if (measurements.rejectRateShift > config.maxVerdictRateShift) failures.push(`reject rate shifted by ${measurements.rejectRateShift.toFixed(3)} beyond ${config.maxVerdictRateShift}`);
    if (measurements.needsReviewRateShift > config.maxVerdictRateShift) failures.push(`needs_review rate shifted by ${measurements.needsReviewRateShift.toFixed(3)} beyond ${config.maxVerdictRateShift}`);
    if (measurements.confidenceHistogramShift > config.maxConfidenceHistogramShift) failures.push(`confidence histogram shifted by ${measurements.confidenceHistogramShift.toFixed(3)} beyond ${config.maxConfidenceHistogramShift}`);
    if (measurements.categoryMixShift > config.maxCategoryMixShift) failures.push(`category mix shifted by ${measurements.categoryMixShift.toFixed(3)} beyond ${config.maxCategoryMixShift}`);
  }
  if (current.total >= config.minSampleCount && measurements.degradedRate > config.maxDegradedRate) failures.push(`degraded Tier-1 frequency ${measurements.degradedRate.toFixed(3)} exceeds ${config.maxDegradedRate}`);
  if (measurements.costMicrosPerDay > config.maxCostMicrosPerDay) failures.push(`model cost ${measurements.costMicrosPerDay} micros exceeds configured daily drift band ${config.maxCostMicrosPerDay}`);
  const distributionEvidence = current.total >= config.minSampleCount && baseline.total >= config.minSampleCount;
  const status = failures.length > 0 ? "failed" : distributionEvidence ? "passed" : "insufficient_evidence";
  const resultFingerprint = stableGoldenSha256({ status, failures, measurements }).slice(0, 16);
  return { status, checkedAt: (input.now ?? new Date()).toISOString(), failures, current, baseline, measurements, resultFingerprint };
}

export function confidenceBucket(confidence: number): string {
  if (confidence < 0.3) return "0.0-0.3";
  if (confidence < 0.5) return "0.3-0.5";
  if (confidence < 0.68) return "0.5-0.68";
  if (confidence < 0.85) return "0.68-0.85";
  return "0.85-1.0";
}

export function buildJudgeWorldDriftAlarmCommand(result: JudgeWorldDriftResult, now = new Date()) {
  if (result.status !== "failed") throw new Error("world-drift alarms can only be built for failed checks");
  const occurredAt = now.toISOString();
  const day = occurredAt.slice(0, 10);
  return {
    commandName: "judge.worldDriftAlarm" as const,
    idempotencyKey: `judge-world-drift-alarm-${result.resultFingerprint}-${day}`,
    commandInput: { resultFingerprint: result.resultFingerprint, failures: result.failures, measurements: result.measurements },
    occurredAt,
    executeResult: {
      resultFingerprint: result.resultFingerprint,
      failures: result.failures,
      measurements: result.measurements,
      current: result.current,
      baseline: result.baseline,
      actionRequired: "human_review",
      autoRollback: false
    }
  };
}

export function stableWorldDriftJson(value: unknown): string {
  return stableGoldenJson(value);
}
