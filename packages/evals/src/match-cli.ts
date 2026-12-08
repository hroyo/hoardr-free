import { formatMatchEvalReport, runFacetAblation, runMatchEval } from "./match-eval.js";

/**
 * Offline match-eval CLI. Zero model spend — replays the labeled corpus
 * through the real DemandService scorer on the deterministic keyword path.
 * Also runs the M-e3 facet/physics ablation (keyword-only vs catalog attrs
 * + persona physics via the deterministic FulfillmentPort stub).
 *
 * Run from the repo root:
 *   pnpm exec tsx packages/evals/src/match-cli.ts
 * or:
 *   pnpm --dir packages/evals eval:match
 */
const { metrics } = await runMatchEval();
console.log(formatMatchEvalReport(metrics));

const ablation = await runFacetAblation();
console.log("\nfacet + physics ablation (M-e3)");
console.log(`  keyword-only: agreement ${(ablation.baseline.agreementRate * 100).toFixed(1)}%  precision ${ablation.baseline.precision === null ? "n/a" : (ablation.baseline.precision * 100).toFixed(1) + "%"}  recall ${ablation.baseline.recall === null ? "n/a" : (ablation.baseline.recall * 100).toFixed(1) + "%"}`);
console.log(`  with facets : agreement ${(ablation.withFacets.agreementRate * 100).toFixed(1)}%  precision ${ablation.withFacets.precision === null ? "n/a" : (ablation.withFacets.precision * 100).toFixed(1) + "%"}  recall ${ablation.withFacets.recall === null ? "n/a" : (ablation.withFacets.recall * 100).toFixed(1) + "%"}`);
if (ablation.fixedFalsePositives.length > 0) {
  console.log(`  false positives fixed by physics gate (${ablation.fixedFalsePositives.length}):`);
  for (const fix of ablation.fixedFalsePositives) console.log(`    ${fix.wantKey} × ${fix.listingId}`);
}
if (ablation.introducedFalseNegatives.length > 0) {
  console.log(`  false negatives introduced by physics gate (${ablation.introducedFalseNegatives.length}):`);
  for (const miss of ablation.introducedFalseNegatives) console.log(`    ${miss.wantKey} × ${miss.listingId}`);
}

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
