import { describe, expect, it } from "vitest";
import type { PolicyVersion } from "@hoardr/contracts";
import { GOLDEN_FIXTURES } from "./golden-corpus.js";
import { runGoldenHarness } from "./service.js";
import { buildJudgeRegressionAlarmCommand, judgeGoldenCorpusHash, runJudgeRegressionBackcheck, seedJudgePolicyConfigJson, type JudgePolicyRegressionRow } from "./service.js";

async function passingRow(): Promise<JudgePolicyRegressionRow> {
  const configJson = seedJudgePolicyConfigJson();
  const policy = {
    id: "pol_regression_test",
    domain: "judge",
    status: "PROMOTED",
    configJson,
    createdAt: "2026-01-01T00:00:00.000Z"
  } as PolicyVersion;
  const replay = await runGoldenHarness(GOLDEN_FIXTURES, { policy });
  const golden = JSON.parse(JSON.stringify({
    schemaVersion: 1,
    kind: "judge_golden_evaluation",
    policyVersionId: policy.id,
    evaluatedAt: "2026-01-01T00:00:00.000Z",
    corpusHash: judgeGoldenCorpusHash(),
    fixtureCount: GOLDEN_FIXTURES.length,
    metrics: replay.metrics,
    results: replay.results
  })) as Record<string, unknown>;
  return {
    id: policy.id,
    domain: "judge",
    status: "PROMOTED",
    configJson,
    metricsJson: { golden },
    createdAt: policy.createdAt
  };
}

describe("judge regression backcheck", () => {
  it("keeps the corpus hash compatible with immutable M2 artifacts", () => {
    expect(judgeGoldenCorpusHash()).toBe("d55c70c24bcd393e");
  });

  it("passes when offline replay exactly matches the immutable golden artifact", async () => {
    const row = await passingRow();
    const backcheck = await runJudgeRegressionBackcheck([row]);
    expect(backcheck.status).toBe("passed");
    expect(backcheck.failures).toEqual([]);
    expect(backcheck.mismatches).toEqual([]);
    expect(backcheck.policyVersionId).toBe(row.id);
    expect(backcheck.currentMetrics?.agreementRate).toBe(1);
  });

  it("fails closed with field-level evidence when replay behavior diverges", async () => {
    const row = await passingRow();
    const golden = row.metricsJson.golden as { results: Array<Record<string, unknown>> };
    const victim = golden.results.find((entry) => entry.fixtureId === "keeper_bookshelf");
    if (!victim) throw new Error("test fixture missing");
    victim.actualVerdict = "reject";
    victim.agreed = false;

    const backcheck = await runJudgeRegressionBackcheck([row]);
    expect(backcheck.status).toBe("failed");
    expect(backcheck.failures.some((failure) => failure.includes("behavior diverged"))).toBe(true);
    expect(backcheck.mismatches).toContainEqual(expect.objectContaining({
      fixtureId: "keeper_bookshelf",
      field: "actualVerdict",
      expected: "reject",
      actual: "keeper"
    }));
  });

  it("fails closed when the promoted row lacks immutable golden evidence", async () => {
    const row = await passingRow();
    row.metricsJson = {};
    const backcheck = await runJudgeRegressionBackcheck([row]);
    expect(backcheck.status).toBe("failed");
    expect(backcheck.failures).toContain("PROMOTED judge policy has no immutable metrics_json.golden evaluation artifact");
  });


  it("builds a daily fingerprinted durable alarm without rollback authority", async () => {
    const row = await passingRow();
    row.metricsJson = {};
    const backcheck = await runJudgeRegressionBackcheck([row]);
    expect(backcheck.status).toBe("failed");

    const first = buildJudgeRegressionAlarmCommand(backcheck, new Date("2026-01-02T03:04:05.000Z"));
    const sameMinuteLater = buildJudgeRegressionAlarmCommand(backcheck, new Date("2026-01-02T03:05:05.000Z"));
    const nextDay = buildJudgeRegressionAlarmCommand(backcheck, new Date("2026-01-03T03:04:05.000Z"));

    expect(first.commandName).toBe("judge.regressionBackcheckAlarm");
    expect(first.idempotencyKey).toBe(`judge-regression-alarm-${backcheck.resultFingerprint}-2026-01-02`);
    expect(sameMinuteLater.idempotencyKey).toBe(first.idempotencyKey);
    expect(nextDay.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(first.commandInput).toEqual({
      policyVersionId: row.id,
      corpusHash: backcheck.corpusHash,
      resultFingerprint: backcheck.resultFingerprint,
      failures: backcheck.failures,
      mismatchCount: 0
    });
    expect(first.executeResult).toMatchObject({
      policyVersionId: row.id,
      actionRequired: "human_review",
      autoRollback: false,
      fixtureCount: GOLDEN_FIXTURES.length
    });
    expect(first.occurredAt).toBe("2026-01-02T03:04:05.000Z");
  });

  it("refuses to build an alarm for a passing backcheck", async () => {
    const row = await passingRow();
    const backcheck = await runJudgeRegressionBackcheck([row]);
    expect(backcheck.status).toBe("passed");
    expect(() => buildJudgeRegressionAlarmCommand(backcheck)).toThrow("only be built for failed backchecks");
  });

  it("fails closed on ambiguous promoted state without replaying", async () => {
    const row = await passingRow();
    const backcheck = await runJudgeRegressionBackcheck([row, { ...row, id: "pol_other" }]);
    expect(backcheck.status).toBe("failed");
    expect(backcheck.failures).toEqual(["expected exactly one PROMOTED judge policy, found 2"]);
    expect(backcheck.currentMetrics).toBeUndefined();
  });
});
