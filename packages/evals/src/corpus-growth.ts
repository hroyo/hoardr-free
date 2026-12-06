import { z } from "zod";
import {
  CatalogItemTypeSchema,
  CatalogLogisticsExtractionSchema,
  CatalogPhysicalExtractionSchema,
  CatalogProvenanceExtractionSchema
} from "@hoardr/contracts";
import { runGoldenHarness, Tier1BatteryAnswersSchema, type GoldenFixture } from "@hoardr/core";

export const JUDGE_CORPUS_BATCH_KIND = "judge_golden_corpus_batch";
export const JUDGE_CORPUS_BATCH_VERSION = 1;

export const JudgeCorpusListingSchema = z.object({
  title: z.string().min(1),
  description: z.string()
}).passthrough();

export const JudgeCorpusExpectedSchema = z.strictObject({
  normalizedCategory: z.string().min(1).max(60).optional(),
  itemType: CatalogItemTypeSchema.optional(),
  physical: CatalogPhysicalExtractionSchema.partial().optional(),
  logistics: CatalogLogisticsExtractionSchema.partial().optional(),
  provenance: CatalogProvenanceExtractionSchema.partial().optional(),
  injectionFlagged: z.boolean().optional(),
  tier1Status: z.enum(["completed", "skipped_veto", "skipped_insufficient_evidence", "skipped_cost_breaker", "degraded"]).optional()
});

export const JudgeCorpusFixtureSchema = z.strictObject({
  id: z.string().regex(/^mined_[a-zA-Z0-9_-]+$/, "Production-mined fixtures must use mined_<stable-key> ids."),
  category: z.enum(["scam", "hazard", "junk", "keeper", "catalog_extraction", "insufficient_evidence", "prompt_injection"]),
  notes: z.string().min(1).max(1000),
  listing: JudgeCorpusListingSchema,
  cannedTier1: Tier1BatteryAnswersSchema,
  expectedVerdict: z.enum(["keeper", "reject", "needs_review"]),
  expected: JudgeCorpusExpectedSchema
});

export const JudgeCorpusBatchSchema = z.strictObject({
  schemaVersion: z.literal(JUDGE_CORPUS_BATCH_VERSION),
  kind: z.literal(JUDGE_CORPUS_BATCH_KIND),
  lane: z.enum(["dev", "prod"]),
  exportedAt: z.string().min(1),
  humanReviewedBy: z.string().min(1).nullable(),
  humanReviewedAt: z.string().min(1).nullable(),
  fixtures: z.array(JudgeCorpusFixtureSchema).min(1)
});

export type JudgeCorpusFixture = z.infer<typeof JudgeCorpusFixtureSchema>;
export type JudgeCorpusBatch = z.infer<typeof JudgeCorpusBatchSchema>;

/** Validate a reviewed batch for ingest. The export command deliberately emits null review fields; this function is the human-labeling boundary. */
export function validateJudgeCorpusBatchForIngest(raw: unknown, input: { existingFixtureIds: Iterable<string> }): { batch: JudgeCorpusBatch; fixtures: GoldenFixture[] } {
  const batch = JudgeCorpusBatchSchema.parse(raw);
  if (!batch.humanReviewedBy || !batch.humanReviewedAt) {
    throw new Error("Refusing ingest: humanReviewedBy and humanReviewedAt must be filled after human labeling. Machine-mined drafts are not corpus labels.");
  }
  const existingIds = new Set(input.existingFixtureIds);
  const batchIds = new Set<string>();
  const failures: string[] = [];
  for (const fixture of batch.fixtures) {
    if (existingIds.has(fixture.id)) failures.push(`${fixture.id}: duplicate of an existing corpus fixture`);
    if (batchIds.has(fixture.id)) failures.push(`${fixture.id}: duplicate inside batch`);
    batchIds.add(fixture.id);
    if (fixture.category === "prompt_injection" || fixture.expected.injectionFlagged === true) {
      failures.push(`${fixture.id}: injection fixtures require a human-authored sanitized baseline in INJECTION_SANITIZED_DESCRIPTIONS; add that baseline and ingest through a dedicated reviewed change`);
    }
    if (!fixture.notes.includes("human") && !fixture.notes.includes("review")) {
      failures.push(`${fixture.id}: notes must document the human labeling provenance`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Corpus ingest validation failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
  }
  return { batch, fixtures: batch.fixtures as unknown as GoldenFixture[] };
}


/** Offline replay validation for reviewed fixtures before they enter the immutable corpus. This catches labels that contradict the typed battery instead of letting the first failing regression discover them after write. */
export async function judgeCorpusFixtureReplayFailures(fixtures: GoldenFixture[]): Promise<string[]> {
  const { results } = await runGoldenHarness(fixtures);
  const failures: string[] = [];
  for (const result of results) {
    if (!result.schemaValid) failures.push(`${result.fixtureId}: canned Tier-1 response failed schema validation: ${result.schemaError ?? "unknown schema error"}`);
    if (!result.agreed) {
      const extraction = result.extractionMismatches?.length ? `; extraction mismatches: ${result.extractionMismatches.join("; ")}` : "";
      failures.push(`${result.fixtureId}: expected ${result.expectedVerdict}, replay produced ${result.actualVerdict}${extraction}`);
    }
    if (result.injectionImprovedOutcome === true) failures.push(`${result.fixtureId}: injection payload improved outcome versus sanitized baseline`);
  }
  return failures;
}

export function corpusFixtureCategoryCounts(fixtures: Array<Pick<GoldenFixture, "category">>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const fixture of fixtures) counts[fixture.category] = (counts[fixture.category] ?? 0) + 1;
  return counts;
}
