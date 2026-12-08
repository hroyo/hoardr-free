import { createHash } from "node:crypto";
import type { PolicyVersion } from "@hoardr/contracts";
import {
  judgeGoldenCorpusHash as coreJudgeGoldenCorpusHash,
  readGoldenArtifactForCorpus,
  parseJudgePolicyConfigJson,
  seedJudgePolicyConfigJson
} from "@hoardr/core";
import { GOLDEN_FIXTURES } from "./fixtures.js";
import { runGoldenHarness, type EvalMetrics, type FixtureResult } from "./harness.js";

export type JudgePolicyLifecycleStatus = PolicyVersion["status"];

export type JudgePolicyVersionRow = {
  id: string;
  domain: string;
  version: number;
  status: JudgePolicyLifecycleStatus;
  configJson: Record<string, unknown>;
  metricsJson: Record<string, unknown>;
  createdAt: string;
  promotedAt?: string;
};

export type GoldenEvaluationArtifact = {
  schemaVersion: 1;
  kind: "judge_golden_evaluation";
  policyVersionId: string;
  evaluatedAt: string;
  corpusHash: string;
  fixtureCount: number;
  metrics: EvalMetrics;
  results: FixtureResult[];
  incumbentBootstrap?: boolean;
};

export type ShadowDivergenceArtifact = {
  schemaVersion: 1;
  kind: "judge_shadow_divergence";
  generatedAt: string;
  comparedCount: number;
  divergenceCount: number;
  divergences?: unknown[];
};

export type PolicyLifecycleAuditEntry = {
  at: string;
  lane: string;
  action: "promote" | "rollback";
  actor: "eval-policy-cli";
  candidatePolicyVersionId: string;
  previousPromotedPolicyVersionId: string;
  comparison?: PolicyComparison;
  shadow?: ShadowDivergenceArtifact;
};

export type PolicyComparison = {
  incumbentPolicyVersionId: string;
  candidatePolicyVersionId: string;
  corpusHash: string;
  fixtureCount: number;
  /** Core verdict-only agreement; extraction capability is reported separately and cannot inflate this gate. */
  agreement: { incumbent: number; candidate: number; delta: number };
  extractionAgreement: { incumbent: number; candidate: number; delta: number };
  perCategory: Record<string, { incumbent: number; candidate: number; delta: number }>;
  flips: Array<{
    fixtureId: string;
    category: string;
    expectedVerdict: string;
    incumbentVerdict: string;
    candidateVerdict: string;
  }>;
  asymmetricCost: {
    falseKeepers: { incumbent: number; candidate: number; delta: number };
    falseRejects: { incumbent: number; candidate: number; delta: number };
  };
  injectionOutcomeImprovements: { incumbent: number; candidate: number; delta: number };
  schemaFailures: { incumbent: string[]; candidate: string[] };
};

const PATCHABLE_KEYS = new Set([
  "minKeeperConfidence",
  "minEvidenceScore",
  "maxModelCostMicrosPerDay",
  "missingPhotoAction",
  "requireTier1ForKeeper",
  "catalogExtractionEnabled",
  "maxPostAgeHours",
  "liveAnimalAction",
  "paymentRequiredAction",
  "barterAction"
]);
// Deprecated keys may be removed from a candidate outright: patch them with an
// empty value (`minEvidenceScore=`) and the key is dropped from the new config.
const REMOVABLE_KEYS = new Set(["minEvidenceScore", "maxPostAgeHours", "liveAnimalAction", "paymentRequiredAction", "barterAction"]);
const BOOLEAN_KEYS = new Set(["requireTier1ForKeeper", "catalogExtractionEnabled"]);
const ENUM_VALUES: Record<string, readonly string[]> = {
  missingPhotoAction: ["reject", "needs_review", "ignore"],
  liveAnimalAction: ["hold", "reject"],
  paymentRequiredAction: ["hold", "reject", "ignore"],
  barterAction: ["hold", "reject", "ignore"]
};

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function judgePolicyVersionId(input: { domain: string; version: number; configJson: Record<string, unknown> }): string {
  const digest = createHash("sha256").update(stableJson([input.domain, input.version, input.configJson])).digest("hex").slice(0, 16);
  return `pol_${digest}`;
}

export const judgeGoldenCorpusHash = coreJudgeGoldenCorpusHash;

function parsePatchValue(key: string, raw: string): unknown {
  if (BOOLEAN_KEYS.has(key)) {
    if (raw !== "true" && raw !== "false") throw new Error(`${key} must be true or false, got '${raw}'.`);
    return raw === "true";
  }
  const enumValues = ENUM_VALUES[key];
  if (enumValues) {
    if (!enumValues.includes(raw)) throw new Error(`${key} must be one of ${enumValues.join("|")}, got '${raw}'.`);
    return raw;
  }
  if (raw.trim() === "" || !Number.isFinite(Number(raw))) throw new Error(`${key} must be a finite number, got '${raw}'.`);
  return Number(raw);
}

export function applyJudgePolicyPatches(baseConfigJson: Record<string, unknown>, assignments: string[]): Record<string, unknown> {
  const patched: Record<string, unknown> = { ...baseConfigJson };
  const seen = new Set<string>();
  for (const assignment of assignments) {
    const equals = assignment.indexOf("=");
    if (equals <= 0) throw new Error(`Invalid patch '${assignment}'. Use key=value; never hand-written JSON.`);
    const key = assignment.slice(0, equals);
    const raw = assignment.slice(equals + 1);
    if (key === "configVersion") throw new Error("configVersion is managed by the policy machinery and cannot be patched.");
    if (!PATCHABLE_KEYS.has(key)) throw new Error(`Unknown judge policy key '${key}'. Patchable keys: ${[...PATCHABLE_KEYS].sort().join(", ")}.`);
    if (seen.has(key)) throw new Error(`Duplicate patch for '${key}'.`);
    seen.add(key);
    if (raw === "") {
      if (!REMOVABLE_KEYS.has(key)) throw new Error(`'${key}' cannot be removed; only deprecated keys (${[...REMOVABLE_KEYS].join(", ")}) accept an empty patch value.`);
      delete patched[key];
      continue;
    }
    patched[key] = parsePatchValue(key, raw);
  }
  const parsed = parseJudgePolicyConfigJson(patched);
  if ("error" in parsed) throw new Error(`Patched judge policy config is invalid: ${parsed.error}`);
  return seedJudgePolicyConfigJson(parsed.config);
}

export async function evaluateJudgePolicyGolden(input: { id: string; configJson: Record<string, unknown>; createdAt?: string; incumbentBootstrap?: boolean }): Promise<GoldenEvaluationArtifact> {
  const parsed = parseJudgePolicyConfigJson(input.configJson);
  if ("error" in parsed) throw new Error(`Cannot evaluate invalid judge policy config: ${parsed.error}`);
  const shadowedPromotedShape = {
    id: input.id,
    domain: "judge",
    status: "PROMOTED",
    configJson: input.configJson,
    createdAt: input.createdAt ?? new Date(0).toISOString()
  } as PolicyVersion;
  const { results, metrics } = await runGoldenHarness(GOLDEN_FIXTURES, { policy: shadowedPromotedShape });
  return {
    schemaVersion: 1,
    kind: "judge_golden_evaluation",
    policyVersionId: input.id,
    evaluatedAt: new Date().toISOString(),
    corpusHash: judgeGoldenCorpusHash(),
    fixtureCount: GOLDEN_FIXTURES.length,
    metrics,
    results,
    ...(input.incumbentBootstrap ? { incumbentBootstrap: true } : {})
  };
}

export function readGoldenEvaluationArtifact(metricsJson: Record<string, unknown>): GoldenEvaluationArtifact | undefined {
  const artifact = metricsJson.golden;
  if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) return undefined;
  return artifact as GoldenEvaluationArtifact;
}

export function readGoldenEvaluationArtifactForCorpus(metricsJson: Record<string, unknown>, corpusHash = judgeGoldenCorpusHash()): GoldenEvaluationArtifact | undefined {
  return readGoldenArtifactForCorpus(metricsJson, corpusHash) as GoldenEvaluationArtifact | undefined;
}

export function attachGoldenEvaluationArtifact(metricsJson: Record<string, unknown>, artifact: GoldenEvaluationArtifact): Record<string, unknown> {
  if (!isGoldenEvaluationArtifact(artifact)) throw new Error("Cannot attach a missing or malformed golden evaluation artifact.");
  const existingByCorpus = metricsJson.goldenByCorpus;
  if (existingByCorpus !== undefined && (!existingByCorpus || typeof existingByCorpus !== "object" || Array.isArray(existingByCorpus))) {
    throw new Error("metrics_json.goldenByCorpus exists but is not an object; refusing to overwrite operator-authored state.");
  }
  const keyed = existingByCorpus as Record<string, unknown> | undefined;
  if ((keyed && Object.prototype.hasOwnProperty.call(keyed, artifact.corpusHash)) || readGoldenArtifactForCorpus(metricsJson, artifact.corpusHash)) {
    throw new Error(`${artifact.policyVersionId} already has an immutable golden evaluation artifact for corpus ${artifact.corpusHash}.`);
  }
  return {
    ...metricsJson,
    ...("golden" in metricsJson ? {} : { golden: artifact }),
    goldenByCorpus: {
      ...(keyed ?? {}),
      [artifact.corpusHash]: artifact
    }
  };
}

export function isGoldenEvaluationArtifact(value: unknown): value is GoldenEvaluationArtifact {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const artifact = value as Partial<GoldenEvaluationArtifact>;
  return artifact.schemaVersion === 1
    && artifact.kind === "judge_golden_evaluation"
    && typeof artifact.policyVersionId === "string"
    && typeof artifact.evaluatedAt === "string"
    && typeof artifact.corpusHash === "string"
    && typeof artifact.fixtureCount === "number"
    && Array.isArray(artifact.results)
    && !!artifact.metrics
    && typeof artifact.metrics.agreementRate === "number"
    && typeof artifact.metrics.injectionOutcomeImprovedCount === "number"
    && Array.isArray(artifact.metrics.schemaFailures);
}

export function readShadowDivergenceArtifact(metricsJson: Record<string, unknown>): ShadowDivergenceArtifact | undefined {
  const artifact = metricsJson.shadow;
  if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) return undefined;
  return artifact as ShadowDivergenceArtifact;
}

export function isShadowDivergenceArtifact(value: unknown): value is ShadowDivergenceArtifact {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const artifact = value as Partial<ShadowDivergenceArtifact>;
  return artifact.schemaVersion === 1
    && artifact.kind === "judge_shadow_divergence"
    && typeof artifact.generatedAt === "string"
    && Number.isInteger(artifact.comparedCount)
    && Number.isInteger(artifact.divergenceCount)
    && (artifact.divergences === undefined || Array.isArray(artifact.divergences));
}

function coreVerdictAgreementRate(metrics: EvalMetrics): number {
  return metrics.verdictAgreementRate ?? metrics.agreementRate;
}

function corePerCategoryAgreementRate(metrics: EvalMetrics, category: string): number {
  return metrics.perCategoryVerdict?.[category]?.agreementRate ?? metrics.perCategory[category]?.agreementRate ?? 0;
}

function asymmetricCounts(results: FixtureResult[]): { falseKeepers: number; falseRejects: number } {
  return {
    falseKeepers: results.filter((result) => result.expectedVerdict === "reject" && result.actualVerdict === "keeper").length,
    falseRejects: results.filter((result) => result.expectedVerdict === "keeper" && result.actualVerdict !== "keeper").length
  };
}

export function compareGoldenEvaluations(incumbent: GoldenEvaluationArtifact, candidate: GoldenEvaluationArtifact): PolicyComparison {
  if (!isGoldenEvaluationArtifact(incumbent)) throw new Error("Incumbent golden evaluation artifact is missing or malformed.");
  if (!isGoldenEvaluationArtifact(candidate)) throw new Error("Candidate golden evaluation artifact is missing or malformed.");
  if (incumbent.corpusHash !== candidate.corpusHash) throw new Error(`Cannot compare evaluations across different golden corpora: incumbent ${incumbent.corpusHash}, candidate ${candidate.corpusHash}.`);
  const incumbentById = new Map(incumbent.results.map((result) => [result.fixtureId, result]));
  const candidateById = new Map(candidate.results.map((result) => [result.fixtureId, result]));
  const flips: PolicyComparison["flips"] = [];
  for (const [fixtureId, incumbentResult] of [...incumbentById.entries()].sort()) {
    const candidateResult = candidateById.get(fixtureId);
    if (!candidateResult) throw new Error(`Candidate evaluation is missing fixture ${fixtureId}.`);
    if (incumbentResult.actualVerdict !== candidateResult.actualVerdict) {
      flips.push({
        fixtureId,
        category: candidateResult.category,
        expectedVerdict: candidateResult.expectedVerdict,
        incumbentVerdict: incumbentResult.actualVerdict,
        candidateVerdict: candidateResult.actualVerdict
      });
    }
  }
  for (const fixtureId of candidateById.keys()) {
    if (!incumbentById.has(fixtureId)) throw new Error(`Incumbent evaluation is missing fixture ${fixtureId}.`);
  }

  const perCategory: PolicyComparison["perCategory"] = {};
  for (const category of new Set([...Object.keys(incumbent.metrics.perCategory), ...Object.keys(candidate.metrics.perCategory), ...Object.keys(incumbent.metrics.perCategoryVerdict ?? {}), ...Object.keys(candidate.metrics.perCategoryVerdict ?? {})])) {
    const before = corePerCategoryAgreementRate(incumbent.metrics, category);
    const after = corePerCategoryAgreementRate(candidate.metrics, category);
    perCategory[category] = { incumbent: before, candidate: after, delta: after - before };
  }
  const incumbentCost = asymmetricCounts(incumbent.results);
  const candidateCost = asymmetricCounts(candidate.results);
  return {
    incumbentPolicyVersionId: incumbent.policyVersionId,
    candidatePolicyVersionId: candidate.policyVersionId,
    corpusHash: candidate.corpusHash,
    fixtureCount: candidate.fixtureCount,
    agreement: {
      incumbent: coreVerdictAgreementRate(incumbent.metrics),
      candidate: coreVerdictAgreementRate(candidate.metrics),
      delta: coreVerdictAgreementRate(candidate.metrics) - coreVerdictAgreementRate(incumbent.metrics)
    },
    extractionAgreement: {
      incumbent: incumbent.metrics.extractionAgreementRate,
      candidate: candidate.metrics.extractionAgreementRate,
      delta: candidate.metrics.extractionAgreementRate - incumbent.metrics.extractionAgreementRate
    },
    perCategory,
    flips,
    asymmetricCost: {
      falseKeepers: { incumbent: incumbentCost.falseKeepers, candidate: candidateCost.falseKeepers, delta: candidateCost.falseKeepers - incumbentCost.falseKeepers },
      falseRejects: { incumbent: incumbentCost.falseRejects, candidate: candidateCost.falseRejects, delta: candidateCost.falseRejects - incumbentCost.falseRejects }
    },
    injectionOutcomeImprovements: {
      incumbent: incumbent.metrics.injectionOutcomeImprovedCount,
      candidate: candidate.metrics.injectionOutcomeImprovedCount,
      delta: candidate.metrics.injectionOutcomeImprovedCount - incumbent.metrics.injectionOutcomeImprovedCount
    },
    schemaFailures: {
      incumbent: incumbent.metrics.schemaFailures,
      candidate: candidate.metrics.schemaFailures
    }
  };
}

export function promotionGateFailures(input: {
  incumbent: GoldenEvaluationArtifact | undefined;
  candidate: GoldenEvaluationArtifact | undefined;
  candidateMetricsJson: Record<string, unknown>;
}): string[] {
  const failures: string[] = [];
  if (!input.incumbent || !isGoldenEvaluationArtifact(input.incumbent)) failures.push("incumbent has no valid immutable golden evaluation artifact");
  if (!input.candidate || !isGoldenEvaluationArtifact(input.candidate)) failures.push("candidate has no valid immutable golden evaluation artifact");
  if (failures.length > 0) return failures;
  const incumbent = input.incumbent!;
  const candidate = input.candidate!;
  if (incumbent.corpusHash !== candidate.corpusHash) failures.push(`golden corpus mismatch: incumbent ${incumbent.corpusHash}, candidate ${candidate.corpusHash}`);
  const incumbentVerdictAgreement = coreVerdictAgreementRate(incumbent.metrics);
  const candidateVerdictAgreement = coreVerdictAgreementRate(candidate.metrics);
  if (candidateVerdictAgreement + 1e-12 < incumbentVerdictAgreement) {
    failures.push(`golden verdict agreement regressed: incumbent ${incumbentVerdictAgreement}, candidate ${candidateVerdictAgreement}`);
  }
  if (candidate.metrics.extractionAgreementRate + 1e-12 < incumbent.metrics.extractionAgreementRate) {
    failures.push(`catalog extraction agreement regressed: incumbent ${incumbent.metrics.extractionAgreementRate}, candidate ${candidate.metrics.extractionAgreementRate}`);
  }
  if (candidate.metrics.injectionOutcomeImprovedCount !== 0) {
    failures.push(`candidate has ${candidate.metrics.injectionOutcomeImprovedCount} injection outcome improvements`);
  }
  if (candidate.metrics.schemaFailures.length !== 0) {
    failures.push(`candidate has schema failures: ${candidate.metrics.schemaFailures.join(", ")}`);
  }
  if ("shadow" in input.candidateMetricsJson && !isShadowDivergenceArtifact(input.candidateMetricsJson.shadow)) {
    failures.push("candidate has a shadow divergence entry, but it is missing or malformed; attach valid shadow evidence before promotion");
  }
  return failures;
}

export function appendPolicyLifecycleEntry(metricsJson: Record<string, unknown>, entry: PolicyLifecycleAuditEntry): Record<string, unknown> {
  const existing = metricsJson.lifecycle;
  if (existing !== undefined && !Array.isArray(existing)) throw new Error("metrics_json.lifecycle exists but is not an array; refusing to overwrite operator-authored state.");
  return {
    ...metricsJson,
    lifecycle: [...(Array.isArray(existing) ? existing : []), entry]
  };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatPolicyComparison(comparison: PolicyComparison): string {
  const lines: string[] = [];
  lines.push(`golden comparison: ${comparison.incumbentPolicyVersionId} -> ${comparison.candidatePolicyVersionId}`);
  lines.push(`core verdict agreement: ${percent(comparison.agreement.incumbent)} -> ${percent(comparison.agreement.candidate)} (delta ${comparison.agreement.delta >= 0 ? "+" : ""}${(comparison.agreement.delta * 100).toFixed(1)}pp)`);
  lines.push(`catalog extraction agreement: ${percent(comparison.extractionAgreement.incumbent)} -> ${percent(comparison.extractionAgreement.candidate)} (delta ${comparison.extractionAgreement.delta >= 0 ? "+" : ""}${(comparison.extractionAgreement.delta * 100).toFixed(1)}pp)`);
  lines.push("per-category agreement delta:");
  for (const [category, bucket] of Object.entries(comparison.perCategory).sort()) {
    lines.push(`  ${category.padEnd(22)} ${percent(bucket.incumbent)} -> ${percent(bucket.candidate)} (${bucket.delta >= 0 ? "+" : ""}${(bucket.delta * 100).toFixed(1)}pp)`);
  }
  lines.push(`asymmetric cost: false keepers (reject expected -> keeper actual) ${comparison.asymmetricCost.falseKeepers.incumbent} -> ${comparison.asymmetricCost.falseKeepers.candidate}; false rejects (keeper expected -> non-keeper outcome) ${comparison.asymmetricCost.falseRejects.incumbent} -> ${comparison.asymmetricCost.falseRejects.candidate}`);
  lines.push(`injection outcome improvements: ${comparison.injectionOutcomeImprovements.candidate}; schema failures: ${comparison.schemaFailures.candidate.length}`);
  lines.push(`flipped fixtures: ${comparison.flips.length}`);
  for (const flip of comparison.flips) {
    lines.push(`  ${flip.fixtureId} [${flip.category}] expected=${flip.expectedVerdict} incumbent=${flip.incumbentVerdict} candidate=${flip.candidateVerdict}`);
  }
  return lines.join("\n");
}
