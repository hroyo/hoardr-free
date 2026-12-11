import { createGatewayEmbeddingPort } from "@hoardr/core";
import { formatEmbeddingAblationReport, runEmbeddingAblation } from "./match-eval.js";

/**
 * M-e4 — embedding-text ablation against the REAL AI Gateway port
 * (never createDeterministicEmbeddingPort). Loads env from the repo's
 * dev lane file via --env-file (see the eval:match:embed script).
 *
 *   pnpm --dir packages/evals eval:match:embed
 *
 * Spend: ~90 embeddings on the demandEmbedding role model (see models.ts) ≈ a fraction of a cent.
 */
if (!process.env.AI_GATEWAY_API_KEY) {
  console.error("AI_GATEWAY_API_KEY is required — run via `pnpm --dir packages/evals eval:match:embed` (loads env/dev.env).");
  process.exit(1);
}

const port = createGatewayEmbeddingPort();
const report = await runEmbeddingAblation(port);
console.log(formatEmbeddingAblationReport(report));
