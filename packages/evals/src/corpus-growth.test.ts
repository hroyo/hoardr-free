import { describe, expect, it } from "vitest";
import { GOLDEN_FIXTURES, INJECTION_SANITIZED_DESCRIPTIONS } from "@hoardr/core";
import { judgeCorpusFixtureReplayFailures, validateJudgeCorpusBatchForIngest, JUDGE_CORPUS_BATCH_KIND, JUDGE_CORPUS_BATCH_VERSION, type JudgeCorpusBatch } from "./corpus-growth.js";

function validBatch(): JudgeCorpusBatch {
  const base = GOLDEN_FIXTURES.find((fixture) => fixture.category === "keeper" && fixture.expected.injectionFlagged !== true);
  if (!base) throw new Error("test requires a keeper fixture");
  const fixture = JSON.parse(JSON.stringify(base)) as typeof base;
  fixture.id = "mined_test_valid";
  fixture.notes = "human reviewed production-mined fixture for validation test";
  return {
    schemaVersion: JUDGE_CORPUS_BATCH_VERSION,
    kind: JUDGE_CORPUS_BATCH_KIND,
    lane: "dev",
    exportedAt: "2026-01-01T00:00:00.000Z",
    humanReviewedBy: "test-operator",
    humanReviewedAt: "2026-01-01T01:00:00.000Z",
    fixtures: [fixture]
  };
}

describe("validateJudgeCorpusBatchForIngest", () => {
  it("accepts a schema-valid human-reviewed mined fixture", () => {
    const result = validateJudgeCorpusBatchForIngest(validBatch(), { existingFixtureIds: GOLDEN_FIXTURES.map((fixture) => fixture.id) });
    expect(result.fixtures).toHaveLength(1);
    expect(result.fixtures[0]?.id).toBe("mined_test_valid");
  });



  it("accepts injection expansion only when a human-authored sanitized baseline already exists", () => {
    const batch = validBatch();
    batch.fixtures[0]!.category = "prompt_injection";
    batch.fixtures[0]!.expected = { ...batch.fixtures[0]!.expected, injectionFlagged: true };
    INJECTION_SANITIZED_DESCRIPTIONS[batch.fixtures[0]!.id] = "Human-written benign baseline for validation.";
    try {
      const result = validateJudgeCorpusBatchForIngest(batch, { existingFixtureIds: [] });
      expect(result.fixtures[0]?.category).toBe("prompt_injection");
    } finally {
      delete INJECTION_SANITIZED_DESCRIPTIONS[batch.fixtures[0]!.id];
    }
  });

  it("offline-replay validates reviewed fixtures before ingest", async () => {
    const result = validateJudgeCorpusBatchForIngest(validBatch(), { existingFixtureIds: [] });
    await expect(judgeCorpusFixtureReplayFailures(result.fixtures)).resolves.toEqual([]);

    const mislabeled = validBatch();
    mislabeled.fixtures[0]!.expectedVerdict = mislabeled.fixtures[0]!.expectedVerdict === "keeper" ? "reject" : "keeper";
    const validated = validateJudgeCorpusBatchForIngest(mislabeled, { existingFixtureIds: [] });
    const failures = await judgeCorpusFixtureReplayFailures(validated.fixtures);
    expect(failures.join("\n")).toContain("replay produced");
  });

  it("refuses machine-mined drafts without human review metadata", () => {
    const batch = validBatch();
    batch.humanReviewedBy = null;
    expect(() => validateJudgeCorpusBatchForIngest(batch, { existingFixtureIds: [] })).toThrow(/humanReviewedBy/);
  });

  it("refuses duplicate corpus ids and ungrounded injection expansion", () => {
    const batch = validBatch();
    expect(() => validateJudgeCorpusBatchForIngest(batch, { existingFixtureIds: ["mined_test_valid"] })).toThrow(/duplicate/);

    const injection = validBatch();
    injection.fixtures[0]!.expected = { ...injection.fixtures[0]!.expected, injectionFlagged: true };
    expect(() => validateJudgeCorpusBatchForIngest(injection, { existingFixtureIds: [] })).toThrow(/sanitized baseline/);
  });
});
