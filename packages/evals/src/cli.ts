import { formatMetricsReport, runGoldenHarness } from "./harness.js";

/**
 * Offline golden-eval CLI. Zero live LLM — replays hand-labeled fixtures
 * through the real judge pipeline with fixture-backed canned Tier-1 responses.
 *
 * Run from the repo root:
 *   pnpm exec tsx packages/evals/src/cli.ts
 * or:
 *   pnpm --dir packages/evals eval:golden
 */
const { results, metrics } = await runGoldenHarness();
console.log(formatMetricsReport(metrics, results));

const failed = metrics.agreed < metrics.total || metrics.injectionOutcomeImprovedCount > 0 || metrics.schemaFailures.length > 0;
if (failed) {
  console.error("\nEVAL GATE FAILED: disagreements, schema failures, or compromised-injection keepers detected.");
  process.exit(1);
}
console.log("\nEVAL GATE PASSED");
