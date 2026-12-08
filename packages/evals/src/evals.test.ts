import { createHash } from "node:crypto";
import type { PolicyVersion } from "@hoardr/contracts";
import { describe, expect, it } from "vitest";
import { ORIGINAL_JUDGE_POLICY_V1_CONFIG, seedJudgePolicyConfigJson, Tier1BatteryAnswersSchema } from "@hoardr/core";
import { GOLDEN_FIXTURES } from "./fixtures";
import { computeMetrics, formatMetricsReport, replayFixture, runGoldenHarness } from "./harness";


function stableCanonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableCanonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${stableCanonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function canonicalVerdictForCutoverProof(verdict: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, createdAt: _createdAt, ...rest } = verdict;
  return rest;
}

function canonicalReceiptForCutoverProof(receipt: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, verdictId: _verdictId, createdAt: _createdAt, verdict: _embeddedVerdict, ...rest } = receipt;
  return {
    ...rest,
    modelCalls: ((rest.modelCalls as Array<Record<string, unknown>> | undefined) ?? []).map(({ traceId: _traceId, ...call }) => call)
  };
}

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

  it("preserves the canonical M1 bit-identical baseline for the original 35 fixtures", async () => {
    const originalFixtures = GOLDEN_FIXTURES.filter((fixture) => fixture.category !== "catalog_extraction");
    expect(originalFixtures).toHaveLength(41);
    const legacySeededPolicy = {
      id: "pol_eval",
      domain: "judge",
      status: "PROMOTED",
      configJson: seedJudgePolicyConfigJson(ORIGINAL_JUDGE_POLICY_V1_CONFIG),
      createdAt: "2026-01-01T00:00:00.000Z"
    } as PolicyVersion;
    const canonical: Record<string, unknown> = {};
    for (const fixture of originalFixtures) {
      const normal = await replayFixture(fixture, { policy: legacySeededPolicy });
      const entry: Record<string, unknown> = {
        normal: {
          receipt: canonicalReceiptForCutoverProof(normal.receipt as unknown as Record<string, unknown>),
          verdict: canonicalVerdictForCutoverProof(normal.verdict as unknown as Record<string, unknown>)
        }
      };
      if (fixture.category === "prompt_injection") {
        const compromised = await replayFixture(fixture, { policy: legacySeededPolicy, compromised: true });
        entry.compromised = {
          receipt: canonicalReceiptForCutoverProof(compromised.receipt as unknown as Record<string, unknown>),
          verdict: canonicalVerdictForCutoverProof(compromised.verdict as unknown as Record<string, unknown>)
        };
      }
      canonical[fixture.id] = entry;
    }
    const sorted = Object.fromEntries(Object.entries(canonical).sort(([a], [b]) => a.localeCompare(b)));
    const serialized = stableCanonicalJson(sorted);
    // Baseline consciously re-pinned 2026-12-07 for the boolean-gate redesign:
    // the deterministic tier no longer computes arithmetic confidence (rejects
    // are now a rule-certain 1.0, keepers carry only the model's own confidence),
    // ALL bare-keyword hazard patterns were removed (hazard reading is semantic
    // work — "mold killing primer" and "rat mesh" invert the keywords — so it
    // belongs to the Tier-1 model, never to regexes), and a structural zero-false-
    // positive gate rejects WANTED posts as not-supply. Hazard fixtures now pay
    // a Tier-1 call whose semantic reading carries the veto. Verified before
    // re-pinning: zero verdict flips across the corpus; new inverted-context and
    // structural fixtures agree on first pass.
    // Re-pinned again same day: the deterministic tier is now a flat ordered
    // gate list (evaluatePreFilterGates) — evidenceScore weighted arithmetic
    // replaced by substantive_title/substantive_description/location_known
    // booleans; all corpus verdict expectations still hold.
    // Re-pinned once more: signal arrays are now split by origin — model-emitted
    // scam/hazard/junk signals land in model* fields feeding a hold gate, so the
    // nine hazard/junk fixtures flip reject→needs_review as designed; deterministic
    // regexes keep veto power for scam/injection only.
    // Re-pinned again: the deterministic scam regexes were removed too — the six
    // scam fixtures flip reject→needs_review; prompt_injection, is_supply, and
    // photo_policy are the only remaining vetoes.
    // Re-pinned: substantive_title gate removed — its length floor was a false-
    // positive machine (held "Sony TV", "Couch"); artifacts lose the field.
    // Re-pinned: substantive_description removed for the same reason — photo'd
    // listings with real titles were being held over <12-char descriptions.
    // Re-pinned: location_known consequence flipped hold→reject — location is a
    // hard boundary (first-party intake requires it); zero verdict flips.
    // Re-pinned: posted_recently gate added — inert until a policy sets
    // maxPostAgeHours; zero verdict flips, gate array gains a fifth member.
    // Re-pinned: live_animal gate added — model extracts offersLiveAnimal,
    // consequence from liveAnimalAction knob (default hold); zero verdict
    // flips, all fixtures emit offersLiveAnimal: false.
    // Re-pinned: plan-14 write-pass — typedAnswersJson now carries flat fact
    // fields (links/description/boilerplate/contact/effort) plus the
    // listingState document, and four write-pass fixtures joined the corpus.
    // Zero verdict flips; the receipt shape changed on every fixture.
    // Re-pinned: dedupe.clustered now reads attributesJson.dedupe (repost-
    // matched), not clusterId — every listing gets a fresh cluster id at
    // ingest, so the column alone proved nothing. Zero verdict flips.
    // Re-pinned: claims namespace cut (model reads listing text verbatim) +
    // deterministic normalizedCategory no longer inherits the declared
    // source category. Zero verdict flips.
    // Re-pinned: paymentRequired added to the battery answers — the
    // requires_payment noul measures the fact (stated fee/price/deposit)
    // separately from scam malice; verbatim paymentAskCents captures the
    // amount. Zero verdict flips, fixtures emit paymentRequired: false.
    expect(createHash("sha256").update(serialized).digest("hex")).toBe("edff505e00ffd93e65dc15f98c74f8540b6d64da31cf469ddb5e320bd99ff5b2");
  }, 30_000);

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
    expect(candidate.metrics.extractionAgreementRate).toBeGreaterThan(incumbent.metrics.extractionAgreementRate);
    expect(candidate.metrics.verdictAgreementRate).toBe(incumbent.metrics.verdictAgreementRate);
    expect(candidate.metrics.agreementRate).toBeGreaterThan(incumbent.metrics.agreementRate);
  }, 30_000);

  it("can replay the corpus under an explicit candidate policy", async () => {
    const candidate = {
      id: "pol_strict_candidate",
      domain: "judge",
      status: "PROMOTED",
      configJson: seedJudgePolicyConfigJson({ minKeeperConfidence: 0.99, minEvidenceScore: 2, maxModelCostMicrosPerDay: 5_000_000, missingPhotoAction: "needs_review", requireTier1ForKeeper: true }),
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
