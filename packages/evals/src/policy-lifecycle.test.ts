import { describe, expect, it } from "vitest";
import { seedJudgePolicyConfigJson } from "@hoardr/core";
import {
  appendPolicyLifecycleEntry,
  applyJudgePolicyPatches,
  attachGoldenEvaluationArtifact,
  compareGoldenEvaluations,
  promotionGateFailures,
  readGoldenEvaluationArtifactForCorpus,
  type GoldenEvaluationArtifact,
  type PolicyLifecycleAuditEntry,
  type ShadowDivergenceArtifact
} from "./policy-lifecycle";
import type { EvalMetrics, FixtureResult } from "./harness";

function result(fixtureId: string, expectedVerdict: string, actualVerdict: string, category = "keeper"): FixtureResult {
  return {
    fixtureId,
    category: category as FixtureResult["category"],
    expectedVerdict,
    actualVerdict,
    agreed: expectedVerdict === actualVerdict,
    verdictAgreed: expectedVerdict === actualVerdict,
    tier1Status: "completed",
    tier1StatusExpected: "completed",
    schemaValid: true,
    injectionFlagged: false,
    normalizedCategory: "miscellaneous",
    notes: ""
  };
}

function metrics(agreementRate: number, overrides: Partial<EvalMetrics> = {}): EvalMetrics {
  return {
    total: 2,
    agreed: Math.round(agreementRate * 2),
    agreementRate,
    perCategory: { keeper: { total: 2, agreed: Math.round(agreementRate * 2), agreementRate } },
    verdictAgreed: Math.round(agreementRate * 2),
    verdictAgreementRate: agreementRate,
    perCategoryVerdict: { keeper: { total: 2, agreed: Math.round(agreementRate * 2), agreementRate } },
    confusion: {},
    injectionCompromisedKeeperCount: 0,
    injectionOutcomeImprovedCount: 0,
    schemaFailures: [],
    extractionChecked: 0,
    extractionAgreed: 0,
    extractionAgreementRate: 1,
    extractionFailures: [],
    ...overrides
  };
}

function artifact(id: string, agreementRate: number, results = [
  result("fixture_a", "keeper", "keeper"),
  result("fixture_b", "reject", "reject")
], overrides: Partial<EvalMetrics> = {}): GoldenEvaluationArtifact {
  return {
    schemaVersion: 1,
    kind: "judge_golden_evaluation",
    policyVersionId: id,
    evaluatedAt: "2026-01-01T00:00:00.000Z",
    corpusHash: "corpus_test",
    fixtureCount: results.length,
    metrics: metrics(agreementRate, overrides),
    results
  };
}

describe("judge policy patch parsing", () => {
  it("applies validated key=value patches without hand-written JSON", () => {
    const patched = applyJudgePolicyPatches(seedJudgePolicyConfigJson(), [
      "minKeeperConfidence=0.8",
      "minEvidenceScore=2.5",
      "missingPhotoAction=reject",
      "requireTier1ForKeeper=false",
      "catalogExtractionEnabled=true",
      "fairValueFloorCents=700",
      "maxModelCostMicrosPerDay=4000000"
    ]);
    expect(patched).toMatchObject({
      configVersion: 1,
      minKeeperConfidence: 0.8,
      minEvidenceScore: 2.5,
      missingPhotoAction: "reject",
      requireTier1ForKeeper: false,
      catalogExtractionEnabled: true,
      fairValueFloorCents: 700,
      maxModelCostMicrosPerDay: 4_000_000
    });
  });

  it("refuses unknown keys, managed configVersion, duplicates, and invalid values", () => {
    const base = seedJudgePolicyConfigJson();
    for (const assignments of [
      ["unknownKey=1"],
      ["configVersion=2"],
      ["minKeeperConfidence=0.8", "minKeeperConfidence=0.9"],
      ["minKeeperConfidence=not-a-number"],
      ["missingPhotoAction=maybe"],
      ["requireTier1ForKeeper=yes"]
    ]) {
      expect(() => applyJudgePolicyPatches(base, assignments), assignments.join(",")).toThrow();
    }
  });
});

describe("corpus-keyed golden evaluation evidence", () => {
  it("attaches first-run evidence under both the legacy golden key and its corpus hash", () => {
    const evidence = artifact("pol_after", 1);
    const attached = attachGoldenEvaluationArtifact({}, evidence);
    expect(attached.golden).toEqual(evidence);
    expect(readGoldenEvaluationArtifactForCorpus(attached, "corpus_test")).toEqual(evidence);
  });

  it("adds current-corpus incumbent evidence without overwriting a prior immutable corpus artifact", () => {
    const prior = { ...artifact("pol_incumbent", 1), corpusHash: "prior_corpus" };
    const current = artifact("pol_incumbent", 1);
    const before = { golden: prior, lifecycle: [{ action: "promote", at: "before" }] };
    const attached = attachGoldenEvaluationArtifact(before, current);
    expect(attached.golden).toEqual(prior);
    expect(attached.lifecycle).toEqual(before.lifecycle);
    expect(readGoldenEvaluationArtifactForCorpus(attached, "prior_corpus")).toEqual(prior);
    expect(readGoldenEvaluationArtifactForCorpus(attached, "corpus_test")).toEqual(current);
  });

  it("refuses to overwrite same-corpus evidence whether stored legacy or keyed", () => {
    const evidence = artifact("pol_after", 1);
    expect(() => attachGoldenEvaluationArtifact({ golden: evidence }, evidence)).toThrow("already has an immutable golden evaluation artifact");
    const keyed = attachGoldenEvaluationArtifact({}, evidence);
    expect(() => attachGoldenEvaluationArtifact(keyed, evidence)).toThrow("already has an immutable golden evaluation artifact");
  });

  it("refuses to overwrite malformed operator-authored goldenByCorpus state", () => {
    expect(() => attachGoldenEvaluationArtifact({ goldenByCorpus: [] }, artifact("pol_after", 1))).toThrow("not an object");
    expect(() => attachGoldenEvaluationArtifact({ goldenByCorpus: { corpus_test: "malformed" } }, artifact("pol_after", 1))).toThrow("already has an immutable golden evaluation artifact");
  });
});

describe("golden policy comparison and promotion gates", () => {
  it("reports flips and asymmetric false-keeper/false-reject costs", () => {
    const incumbent = artifact("pol_before", 0.5);
    const candidate = artifact("pol_after", 0.5, [
      result("fixture_a", "keeper", "reject"),
      result("fixture_b", "reject", "keeper")
    ]);
    const comparison = compareGoldenEvaluations(incumbent, candidate);
    expect(comparison.flips.map((flip) => flip.fixtureId)).toEqual(["fixture_a", "fixture_b"]);
    expect(comparison.asymmetricCost.falseRejects).toEqual({ incumbent: 0, candidate: 1, delta: 1 });
    expect(comparison.asymmetricCost.falseKeepers).toEqual({ incumbent: 0, candidate: 1, delta: 1 });
  });

  it("passes an equal-or-better candidate with clean injection and schema evidence", () => {
    const failures = promotionGateFailures({
      incumbent: artifact("pol_before", 0.9),
      candidate: artifact("pol_after", 1),
      candidateMetricsJson: {}
    });
    expect(failures).toEqual([]);
  });

  it("mechanically refuses regressed, injection-improving, schema-failing, or malformed-shadow candidates", () => {
    expect(promotionGateFailures({
      incumbent: artifact("pol_before", 1),
      candidate: artifact("pol_regressed", 0.5),
      candidateMetricsJson: {}
    })).toEqual(expect.arrayContaining([expect.stringContaining("golden verdict agreement regressed")]));
    expect(promotionGateFailures({
      incumbent: artifact("pol_before", 1),
      candidate: artifact("pol_bad_injection", 1, undefined, { injectionOutcomeImprovedCount: 1 }),
      candidateMetricsJson: {}
    })).toEqual(expect.arrayContaining([expect.stringContaining("injection outcome improvements")]));
    expect(promotionGateFailures({
      incumbent: artifact("pol_before", 1),
      candidate: artifact("pol_bad_schema", 1, undefined, { schemaFailures: ["fixture_a"] }),
      candidateMetricsJson: {}
    })).toEqual(expect.arrayContaining([expect.stringContaining("schema failures")]));
    expect(promotionGateFailures({
      incumbent: artifact("pol_before", 1),
      candidate: artifact("pol_after", 1),
      candidateMetricsJson: { shadow: { incomplete: true } }
    })).toEqual(expect.arrayContaining([expect.stringContaining("shadow divergence")]));
  });

  it("accepts a well-formed shadow divergence artifact when present", () => {
    const shadow: ShadowDivergenceArtifact = {
      schemaVersion: 1,
      kind: "judge_shadow_divergence",
      generatedAt: "2026-01-01T00:00:00.000Z",
      comparedCount: 10,
      divergenceCount: 2,
      divergences: []
    };
    expect(promotionGateFailures({
      incumbent: artifact("pol_before", 1),
      candidate: artifact("pol_after", 1),
      candidateMetricsJson: { shadow }
    })).toEqual([]);
  });

  it("refuses corpus mismatches instead of comparing unlike evaluations", () => {
    const incumbent = { ...artifact("pol_before", 1), corpusHash: "corpus_a" };
    const candidate = { ...artifact("pol_after", 1), corpusHash: "corpus_b" };
    expect(() => compareGoldenEvaluations(incumbent, candidate)).toThrow("different golden corpora");
    expect(promotionGateFailures({ incumbent, candidate, candidateMetricsJson: {} })).toEqual(expect.arrayContaining([expect.stringContaining("corpus mismatch")]));
  });
});

describe("policy lifecycle audit entries", () => {
  it("appends audit lines without mutating or overwriting existing metrics", () => {
    const before = { golden: { protected: true }, lifecycle: [{ action: "promote", at: "before" }] };
    const entry: PolicyLifecycleAuditEntry = {
      at: "2026-01-01T00:00:00.000Z",
      lane: "dev",
      action: "promote",
      actor: "eval-policy-cli",
      candidatePolicyVersionId: "pol_after",
      previousPromotedPolicyVersionId: "pol_before"
    };
    const after = appendPolicyLifecycleEntry(before, entry);
    expect(before.lifecycle).toHaveLength(1);
    expect(after.golden).toEqual(before.golden);
    expect(after.lifecycle).toHaveLength(2);
    expect((after.lifecycle as unknown[]).at(-1)).toEqual(entry);
  });
});
