import { formatMatchEvalReport, runMatchEval } from "./match-eval.js";

/**
 * Offline match-eval CLI. Zero model spend — replays the labeled corpus
 * through the real DemandService scorer on the deterministic keyword path.
 *
 * Run from the repo root:
 *   pnpm exec tsx packages/evals/src/match-cli.ts
 * or:
 *   pnpm --dir packages/evals eval:match
 */
const { metrics } = await runMatchEval();
console.log(formatMatchEvalReport(metrics));

const GATE = { agreementRate: 0.9, recall: 0.85, personaDivergentRate: 0.9 };
const failed =
  metrics.agreementRate < GATE.agreementRate
  || (metrics.recall ?? 0) < GATE.recall
  || (metrics.personaDivergent?.rate ?? 0) < GATE.personaDivergentRate;
if (failed) {
  console.error(`\nMATCH EVAL GATE FAILED (floors: agreement ${GATE.agreementRate}, recall ${GATE.recall}, persona-divergent ${GATE.personaDivergentRate}).`);
  process.exit(1);
}
console.log("\nMATCH EVAL GATE PASSED");
