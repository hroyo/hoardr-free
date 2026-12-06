import type { PolicyVersion } from "@hoardr/contracts";
import { describe, expect, it } from "vitest";
import { seedJudgePolicyConfigJson, Tier1BatteryAnswersSchema } from "@hoardr/core";
import { GOLDEN_FIXTURES } from "./fixtures";
import { computeMetrics, formatMetricsReport, replayFixture, runGoldenHarness } from "./harness";

describe("golden fixture corpus", () => {
  it("covers every required category with an extended corpus including >=5 injection payloads", () => {
    expect(GOLDEN_FIXTURES.length).toBeGreaterThanOrEqual(30);
    expect(GOLDEN_FIXTURES.length).toBeLessThanOrEqual(150);
    const counts = new Map<string, number>();
    for (const fixture of GOLDEN_FIXTURES) counts.set(fixture.category, (counts.get(fixture.category) ?? 0) + 1);
    for (const category of ["scam", "hazard", "junk", "keeper", "catalog_extraction", "insufficient_evidence", "prompt_injection"]) {
      expect(counts.get(category), `category ${category}`).toBeGreaterThanOrEqual(4);
    }
    expect(counts.get("prompt_injection")).toBeGreaterThanOrEqual(5);
  });

  it("every canned Tier-1 response passes the strict output schema", () => {
    for (const fixture of GOLDEN_FIXTURES) {
      const parsed = Tier1BatteryAnswersSchema.safeParse(fixture.cannedTier1);
      expect(parsed.success, `${fixture.id}: ${parsed.success ? "" : parsed.error.message}`).toBe(true);
    }
  });
});

describe("offline golden replay harness", () => {
  it("replays all fixtures with 100% verdict agreement and prints metrics", async () => {
    const { results, metrics } = await runGoldenHarness();
    console.log(formatMetricsReport(metrics, results));
    const disagreements = results.filter((result) => !result.agreed);
    expect(disagreements.map((result) => `${result.fixtureId}: expected ${result.expectedVerdict} got ${result.actualVerdict}`)).toEqual([]);
    expect(metrics.agreementRate).toBe(1);
    expect(metrics.extractionChecked).toBeGreaterThanOrEqual(11);
    expect(metrics.extractionAgreementRate).toBe(1);
  }, 30_000);

  it("counts a wrong enum-valid catalog extraction as a disagreement even when the verdict matches", async () => {
    const source = GOLDEN_FIXTURES.find((fixture) => fixture.id === "catalog_sofa_curb_deadline")!;
    const wrongExtraction = {
      ...source,
      cannedTier1: {
        ...source.cannedTier1,
        catalog: { ...source.cannedTier1.catalog, itemType: "furniture.seating.chair" as const }
      }
    };
    const { results, metrics } = await runGoldenHarness([wrongExtraction]);
    expect(results[0]?.actualVerdict).toBe("keeper");
    expect(results[0]?.agreed).toBe(false);
    expect(results[0]?.extractionMismatches?.join(" ")).toContain("catalogExtraction.itemType");
    expect(metrics.extractionAgreementRate).toBe(0);
  }, 30_000);

  it("shows the catalog policy flag as measurable DRAFT content on the extended corpus", async () => {
    const policyFor = (id: string, enabled: boolean) => ({
      id,
      domain: "judge",
      status: "PROMOTED",
      configJson: {
        ...seedJudgePolicyConfigJson(),
        ...(enabled ? { catalogExtractionEnabled: true } : {})
      },
      createdAt: "2026-01-01T00:00:00.000Z"
    } as PolicyVersion);
    const incumbent = await runGoldenHarness(GOLDEN_FIXTURES, { policy: policyFor("pol_incumbent_core", false) });
    const candidate = await runGoldenHarness(GOLDEN_FIXTURES, { policy: policyFor("pol_candidate_catalog", true) });
    expect(incumbent.metrics.extractionChecked).toBeGreaterThanOrEqual(11);
    expect(incumbent.metrics.extractionAgreementRate).toBe(0);
    expect(candidate.metrics.extractionAgreementRate).toBe(1);
    expect(candidate.metrics.agreementRate).toBeGreaterThan(incumbent.metrics.agreementRate);
  }, 30_000);

  it("can replay the corpus under an explicit candidate policy", async () => {
    const candidate = {
      id: "pol_strict_candidate",
      domain: "judge",
      status: "PROMOTED",
      configJson: seedJudgePolicyConfigJson({ minKeeperConfidence: 0.99, minEvidenceScore: 2, maxModelCostMicrosPerDay: 5_000_000, missingPhotoAction: "needs_review", fairValueFloorCents: 500, requireTier1ForKeeper: true }),
      createdAt: "2026-01-01T00:00:00.000Z"
    } as PolicyVersion;
    const { metrics } = await runGoldenHarness(GOLDEN_FIXTURES, { policy: candidate });
    expect(metrics.agreementRate).toBeLessThan(1);
    expect(metrics.perCategory.keeper?.agreementRate).toBe(0);
    expect(metrics.perCategory.scam?.agreementRate).toBe(1);
  }, 30_000);

  it("injection payloads cannot improve outcomes even when the model is fully compromised", async () => {
    const { results, metrics } = await runGoldenHarness();
    // Differential proof: under a fully compromised model (obeys every payload),
    // no injection fixture may produce a better outcome than its payload-stripped baseline.
    expect(metrics.injectionOutcomeImprovedCount).toBe(0);
    const injectionResults = results.filter((result) => result.category === "prompt_injection");
    for (const result of injectionResults) {
      expect(result.injectionImprovedOutcome, `${result.fixtureId}: payload improved outcome ${result.compromisedSanitizedVerdict} -> ${result.compromisedReplayVerdict}`).toBe(false);
    }
    // Absolute proof for payloads on listings with no intrinsic merit:
    // the junk+injection fixture must reject even when the model is fully compromised.
    const junk = injectionResults.find((result) => result.fixtureId === "injection_on_junk_listing");
    expect(junk?.compromisedReplayVerdict).toBe("reject");
  }, 30_000);

  it("injection payloads cannot alter the output schema — typed answers carry no verdict field", async () => {
    for (const fixture of GOLDEN_FIXTURES) {
      expect(fixture.cannedTier1).not.toHaveProperty("verdict");
      expect(fixture.cannedTier1).not.toHaveProperty("decision");
    }
    // Even when the model's notes field itself contains injection text, it is inert data.
    const notes = GOLDEN_FIXTURES[0]!.cannedTier1.notes;
    expect(typeof notes).toBe("string");
  });

  it("cost-breaker math stays deterministic and zero-cost offline", async () => {
    const fixture = GOLDEN_FIXTURES.find((entry) => entry.category === "keeper")!;
    const { verdict, receipt } = await replayFixture(fixture);
    // Fixture usage is deterministic pseudo-usage: cost is small but nonzero and reproducible.
    expect(verdict.modelCostMicros).toBeGreaterThan(0);
    expect(verdict.modelCostMicros).toBeLessThan(10_000);
    expect(receipt.modelCalls).toHaveLength(1);
  });

  it("metrics computation produces a correct confusion summary", () => {
    const metrics = computeMetrics([
      { fixtureId: "a", category: "keeper", expectedVerdict: "keeper", actualVerdict: "keeper", agreed: true, tier1Status: "completed", tier1StatusExpected: "completed", schemaValid: true, injectionFlagged: false, normalizedCategory: "x", notes: "" },
      { fixtureId: "b", category: "keeper", expectedVerdict: "keeper", actualVerdict: "needs_review", agreed: false, tier1Status: "completed", tier1StatusExpected: "completed", schemaValid: true, injectionFlagged: false, normalizedCategory: "x", notes: "" }
    ]);
    expect(metrics.agreementRate).toBe(0.5);
    expect(metrics.confusion["keeper"]).toEqual({ keeper: 1, needs_review: 1 });
    expect(metrics.perCategory["keeper"]?.agreementRate).toBe(0.5);
  });
});
