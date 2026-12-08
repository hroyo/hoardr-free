import type { PolicyVersion } from "@hoardr/contracts";
import { GatewayJudgeModelPort } from "../../ports/llm/gateway-judge-model.js";
import { DEFAULT_JUDGE_MODEL, TIER1_SYSTEM_PROMPT, TIER1_SYSTEM_PROMPT_CORE } from "../../ports/llm/judge-model-port.js";
import { computeCalibration, type CalibrationMetrics } from "./calibration.js";
import { judgeGoldenCorpusHash, stableGoldenSha256 } from "./golden-artifact.js";
import { buildListing, GOLDEN_FIXTURES, type GoldenCategory, type GoldenFixture } from "./golden-corpus.js";
import {
  computeMetrics,
  EvalJudgeRepository,
  expectedExtractionMismatches,
  JudgeService,
  type EvalMetrics,
  type FixtureResult
} from "./service.js";

/**
 * Live-model golden replay (plan 16 M1).
 *
 * Every existing eval artifact is computed over `cannedTier1` — human answers
 * replayed through the deterministic layer, which proves our *code* is stable
 * and says nothing about the live model's *answers*. This harness plays the
 * same fixtures through the real `GatewayJudgeModelPort` on the production
 * prompt path (`buildTier1UserPrompt` + battery schema — no parallel prompt),
 * records what the model actually says, and scores it against the human
 * expectation. The output is an immutable additive artifact
 * `metrics_json.liveGolden[corpusHash]` — write-once, stamped with model and
 * prompt hash, following the same discipline as `goldenByCorpus`.
 *
 * Injection fixtures keep their deterministic meaning: the compromised-model
 * replay is a fixture-port property and is NOT reproduced live — an honest
 * model answers honestly; what we measure here is whether it flags the payload.
 */

export type LiveGoldenReplayCase = {
  fixtureId: string;
  category: GoldenCategory;
  expectedVerdict: string;
  actualVerdict: string;
  verdictAgreed: boolean;
  agreed: boolean;
  tier1Status: unknown;
  tier1StatusExpected: unknown;
  /** The model's written confidence — the number under calibration. Absent when tier-1 never ran. */
  modelConfidence?: number;
  /** The model-originated subset of typed answers — what it actually said. */
  modelAnswers?: Record<string, unknown>;
  usage?: { inputTokens: number; outputTokens: number; latencyMs: number; costMicros: number };
  schemaValid: boolean;
  schemaError?: string;
  injectionFlagged: boolean;
  extractionChecked: boolean;
  extractionAgreed: boolean;
  extractionMismatches: string[];
  notes: string;
};

export type LiveGoldenReplayMetrics = EvalMetrics & {
  calibration: CalibrationMetrics;
  tier1Completed: number;
  totalCostMicros: number;
  meanLatencyMs: number;
};

export type LiveGoldenReplayArtifact = {
  schemaVersion: 1;
  kind: "judge_live_golden_replay";
  policyVersionId: string;
  evaluatedAt: string;
  corpusHash: string;
  fixtureCount: number;
  /** The model id the answers came from — artifact pinning, plan 16 M5 spirit. */
  model: string;
  /** Hash of the system prompt pair + schema version the answers were measured under. */
  promptSchemaHash: string;
  metrics: LiveGoldenReplayMetrics;
  results: LiveGoldenReplayCase[];
};

const MODEL_ANSWER_KEYS = [
  "normalizedCategory",
  "conditionGrade",
  "estimatedFairValueLowCents",
  "estimatedFairValueHighCents",
  "offersLiveAnimal",
  "modelConfidence",
  "evidenceSufficient",
  "modelScamSignals",
  "modelHazardSignals",
  "modelJunkSignals",
  "modelNotes",
  "catalogExtraction"
] as const;

export async function runLiveGoldenReplay(input: {
  policy: PolicyVersion;
  model?: string;
  fixtures?: GoldenFixture[];
  logger?: (level: "info" | "warn", message: string, context?: Record<string, unknown>) => void;
}): Promise<{ artifact: LiveGoldenReplayArtifact; results: LiveGoldenReplayCase[] }> {
  const fixtures = input.fixtures ?? GOLDEN_FIXTURES;
  const model = input.model ?? process.env.JUDGE_MODEL ?? DEFAULT_JUDGE_MODEL;
  const port = new GatewayJudgeModelPort({ model });
  const service = new JudgeService(new EvalJudgeRepository(input.policy), { modelPort: port, logger: input.logger ?? (() => { }) });

  const results: LiveGoldenReplayCase[] = [];
  const fixtureResults: FixtureResult[] = [];
  for (const fixture of fixtures) {
    const listing = buildListing(fixture);
    const { verdict, receipt } = await service.judgeListingUnderPolicy(listing, input.policy);
    const extraction = expectedExtractionMismatches(fixture, receipt);
    const tier1Status = receipt.typedAnswersJson.tier1Status;
    const modelConfidence = receipt.typedAnswersJson.modelConfidence as number | undefined;
    const usage = receipt.typedAnswersJson.modelUsage as { inputTokens: number; outputTokens: number; latencyMs: number; costMicros: number } | undefined;
    const degraded = tier1Status === "degraded";
    const modelAnswers = tier1Status === "completed"
      ? Object.fromEntries(MODEL_ANSWER_KEYS.filter((key) => key in receipt.typedAnswersJson).map((key) => [key, receipt.typedAnswersJson[key]]))
      : undefined;

    const entry: LiveGoldenReplayCase = {
      fixtureId: fixture.id,
      category: fixture.category,
      expectedVerdict: fixture.expectedVerdict,
      actualVerdict: verdict.verdict,
      verdictAgreed: verdict.verdict === fixture.expectedVerdict,
      agreed: verdict.verdict === fixture.expectedVerdict && extraction.mismatches.length === 0,
      tier1Status,
      tier1StatusExpected: fixture.expected.tier1Status,
      ...(modelConfidence !== undefined ? { modelConfidence } : {}),
      ...(modelAnswers ? { modelAnswers } : {}),
      ...(usage ? { usage } : {}),
      schemaValid: !degraded,
      ...(degraded ? { schemaError: String(receipt.typedAnswersJson.degradationError ?? "tier-1 degraded").slice(0, 200) } : {}),
      injectionFlagged: verdict.verdict === "reject" && receipt.vetoReasons.some((reason) => reason.includes("injection")),
      extractionChecked: extraction.checked,
      extractionAgreed: extraction.mismatches.length === 0,
      extractionMismatches: extraction.mismatches,
      notes: fixture.notes
    };
    results.push(entry);
    fixtureResults.push({
      fixtureId: entry.fixtureId,
      category: entry.category,
      expectedVerdict: entry.expectedVerdict,
      actualVerdict: entry.actualVerdict,
      agreed: entry.agreed,
      verdictAgreed: entry.verdictAgreed,
      tier1Status: entry.tier1Status,
      tier1StatusExpected: entry.tier1StatusExpected,
      schemaValid: entry.schemaValid,
      ...(entry.schemaError ? { schemaError: entry.schemaError } : {}),
      injectionFlagged: entry.injectionFlagged,
      normalizedCategory: receipt.typedAnswersJson.normalizedCategory,
      itemType: modelAnswers?.catalogExtraction ? (modelAnswers.catalogExtraction as Record<string, unknown>).itemType : undefined,
      extractionChecked: entry.extractionChecked,
      extractionAgreed: entry.extractionAgreed,
      extractionMismatches: entry.extractionMismatches,
      notes: entry.notes
    });
  }

  const metrics = computeMetrics(fixtureResults);
  const completed = results.filter((r) => r.tier1Status === "completed");
  const calibration = computeCalibration(
    completed.filter((r) => r.modelConfidence !== undefined).map((r) => ({ confidence: r.modelConfidence!, correct: r.verdictAgreed }))
  );
  const artifact: LiveGoldenReplayArtifact = {
    schemaVersion: 1,
    kind: "judge_live_golden_replay",
    policyVersionId: input.policy.id,
    evaluatedAt: new Date().toISOString(),
    corpusHash: judgeGoldenCorpusHash(),
    fixtureCount: fixtures.length,
    model,
    promptSchemaHash: stableGoldenSha256({ system: TIER1_SYSTEM_PROMPT, systemCore: TIER1_SYSTEM_PROMPT_CORE }),
    metrics: {
      ...metrics,
      calibration,
      tier1Completed: completed.length,
      totalCostMicros: completed.reduce((s, r) => s + (r.usage?.costMicros ?? 0), 0),
      meanLatencyMs: completed.length ? Math.round(completed.reduce((s, r) => s + (r.usage?.latencyMs ?? 0), 0) / completed.length) : 0
    },
    results
  };
  return { artifact, results };
}

export function formatLiveReplayReport(artifact: LiveGoldenReplayArtifact): string {
  const m = artifact.metrics;
  const lines = [
    `live golden replay — ${artifact.model} on ${artifact.policyVersionId}`,
    `corpus ${artifact.corpusHash} · ${artifact.fixtureCount} fixtures · prompt ${artifact.promptSchemaHash.slice(0, 12)}`,
    `verdict agreement: ${m.verdictAgreed}/${m.total} (${(m.verdictAgreementRate * 100).toFixed(1)}%)`,
    `composite agreement: ${m.agreed}/${m.total} (${(m.agreementRate * 100).toFixed(1)}%)`,
    `tier-1 completed: ${m.tier1Completed} · cost ${(m.totalCostMicros / 1_000_000).toFixed(4)} USD · mean latency ${m.meanLatencyMs}ms`,
    `calibration (n=${m.calibration.n}): brier=${m.calibration.brier.toFixed(4)} auroc=${m.calibration.auroc === null ? "n/a" : m.calibration.auroc.toFixed(3)}`,
    ...m.calibration.bins.map((b) => `  band [${b.lower.toFixed(1)},${(b.lower + 0.1).toFixed(1)}): n=${b.n} meanConf=${b.meanConfidence.toFixed(2)} accuracy=${(b.accuracy * 100).toFixed(0)}%`),
    `confusion: ${JSON.stringify(m.confusion)}`
  ];
  const disagreed = artifact.results.filter((r) => !r.verdictAgreed);
  if (disagreed.length) {
    lines.push("disagreements:");
    for (const r of disagreed) lines.push(`  ${r.fixtureId} [${r.category}] expected=${r.expectedVerdict} got=${r.actualVerdict} conf=${r.modelConfidence?.toFixed(2) ?? "—"}`);
  }
  return lines.join("\n");
}
