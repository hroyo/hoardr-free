import { describe, expect, it } from "vitest";
import { buildJudgeWorldDriftAlarmCommand, emptyJudgeWorldDistribution, evaluateJudgeWorldDrift } from "./world-drift.js";

function dist(overrides: Partial<ReturnType<typeof emptyJudgeWorldDistribution>>) {
  return { ...emptyJudgeWorldDistribution(), ...overrides };
}

describe("evaluateJudgeWorldDrift", () => {
  it("passes comparable stable windows", () => {
    const current = dist({ total: 100, keeper: 50, reject: 30, needsReview: 20, degraded: 1, costMicros: 1000, confidenceBuckets: { "0.68-0.85": 100 }, categories: { furniture: 100 } });
    const baseline = dist({ total: 100, keeper: 52, reject: 28, needsReview: 20, degraded: 0, costMicros: 900, confidenceBuckets: { "0.68-0.85": 100 }, categories: { furniture: 100 } });
    const result = evaluateJudgeWorldDrift({ current, baseline, now: new Date("2026-01-01T00:00:00Z") });
    expect(result.status).toBe("passed");
    expect(result.failures).toEqual([]);
  });

  it("fails distribution, degraded, and cost bands with a fingerprinted human-review alarm", () => {
    const current = dist({ total: 100, keeper: 90, reject: 0, needsReview: 10, degraded: 10, costMicros: 5_000_000, confidenceBuckets: { "0.85-1.0": 100 }, categories: { miscellaneous: 100 } });
    const baseline = dist({ total: 100, keeper: 30, reject: 50, needsReview: 20, degraded: 0, costMicros: 900, confidenceBuckets: { "0.3-0.5": 100 }, categories: { furniture: 100 } });
    const result = evaluateJudgeWorldDrift({ current, baseline });
    expect(result.status).toBe("failed");
    expect(result.failures.join("\n")).toContain("keeper rate shifted");
    expect(result.failures.join("\n")).toContain("degraded Tier-1 frequency");
    const alarm = buildJudgeWorldDriftAlarmCommand(result, new Date("2026-01-01T00:00:00Z"));
    expect(alarm.commandName).toBe("judge.worldDriftAlarm");
    expect(alarm.executeResult.autoRollback).toBe(false);
  });


  it("honors configurable bands instead of hardcoded-only thresholds", () => {
    const current = dist({ total: 100, keeper: 65, reject: 20, needsReview: 15, confidenceBuckets: { "0.68-0.85": 100 }, categories: { furniture: 100 } });
    const baseline = dist({ total: 100, keeper: 50, reject: 30, needsReview: 20, confidenceBuckets: { "0.68-0.85": 100 }, categories: { furniture: 100 } });
    expect(evaluateJudgeWorldDrift({ current, baseline }).status).toBe("passed");
    expect(evaluateJudgeWorldDrift({ current, baseline, config: { maxVerdictRateShift: 0.1 } }).status).toBe("failed");
  });

  it("fails closed as insufficient evidence rather than alarming on tiny windows", () => {
    const result = evaluateJudgeWorldDrift({ current: dist({ total: 2 }), baseline: dist({ total: 0 }) });
    expect(result.status).toBe("insufficient_evidence");
  });
});
