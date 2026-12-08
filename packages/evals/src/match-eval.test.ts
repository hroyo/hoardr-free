import { describe, expect, it } from "vitest";
import { MATCH_CORPUS_LISTINGS, MATCH_CORPUS_PAIRS, MATCH_CORPUS_WANTS, personaDivergentPairs } from "./match-corpus.js";
import { runMatchEval } from "./match-eval.js";

describe("match corpus shape (M-e1)", () => {
  it("meets the minimum labeled-pair and persona-divergence floors", () => {
    expect(MATCH_CORPUS_PAIRS.length).toBeGreaterThanOrEqual(100);
    expect(personaDivergentPairs().length).toBeGreaterThanOrEqual(25);
    expect(new Set(MATCH_CORPUS_WANTS.map((want) => want.persona)).size).toBeGreaterThanOrEqual(3);
    expect(MATCH_CORPUS_LISTINGS.length).toBeGreaterThanOrEqual(20);
  });
});

describe("match replay harness (M-e2)", () => {
  it("scores at or above the pinned baseline — disagreement deltas are deliberate", async () => {
    const { metrics } = await runMatchEval();
    // Re-pin when corpus or scorer weights deliberately change: record the
    // previous value and the reason, like evals.test.ts does for the judge.
    // baseline pinned 2026-01 — first measurement after M-e1 corpus authored.
    expect(metrics.agreementRate).toBeGreaterThanOrEqual(0.9);
    expect(metrics.recall).not.toBeNull();
    expect(metrics.recall!).toBeGreaterThanOrEqual(0.85);
    expect(metrics.personaDivergent?.rate ?? 0).toBeGreaterThanOrEqual(0.9);
  });
});
