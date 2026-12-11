// Verification probe: gateway = cost source of truth.
// One real generateText call → capture providerMetadata.gateway.generationId →
// gateway.getGenerationInfo (doc-recommended 404 retry) → real metered cost.
//   pnpm exec tsx scripts/evals/verify-generation-cost.ts --dev
import { createRequire } from "node:module";
import { generationCostMicros, gatewayGenerationId, gatewayInlineCostMicros, gatewayRoleTags } from "../../packages/core/src/models.js";
import { resolveAdminScriptLane } from "../lane/script-lane.js";

// Resolve `ai` through @hoardr/core's own dependency — the repo root picks up
// a stale ambient copy instead.
const require = createRequire(new URL("../../packages/core/package.json", import.meta.url));
const { generateText, gateway } = await import(require.resolve("ai"));

const { env, args } = resolveAdminScriptLane();
for (const [key, value] of Object.entries(env)) process.env[key] = value;

// Path A: experimental_decide (the Jev battery — does the decisions endpoint
// stamp gateway generation/cost metadata like chat completions do?)
const { experimental_decide: decide } = await import(require.resolve("ai"));
const decided = await decide({
  model: "typesafe-ai/jev-1.14.0" as never,
  state: [{ type: "text" as const, text: "A used oak chair, good condition, porch pickup." }] as never,
  questions: { free: { type: "boolean", instructions: "Is this listing offering the item for free?", criteria: { true: "The item is offered for free.", false: "The item is not free or payment is required." } } } as never,
  providerOptions: gatewayRoleTags("jevBattery")
} as never);
const decideGenId = gatewayGenerationId(decided);
const decideCostMicros = gatewayInlineCostMicros(decided);
console.log(`decide() → generationId=${decideGenId ?? "NONE"} inlineCostMicros=${decideCostMicros ?? "NONE"} usage=${JSON.stringify(decided.usage)}`);

const model = (args.find((a) => a.startsWith("--model="))?.slice(8)) ?? "google/gemini-2.5-flash-lite";
const result = await generateText({
  model: model as never,
  prompt: "Say the word 'ok'.",
  providerOptions: gatewayRoleTags("desireBatcher"),
  maxRetries: 0
});

const generationId = gatewayGenerationId(result);
console.log(JSON.stringify({
  model,
  generationId,
  usage: result.usage,
  gatewayMeta: (result.providerMetadata as Record<string, unknown> | undefined)?.["gateway"]
}, null, 2));
if (!generationId) {
  console.error("FAIL: no providerMetadata.gateway.generationId on the result");
  process.exit(1);
}

// Doc-recommended retry: usage events ingest async, lookups 404 until ready.
for (let attempt = 0; attempt < 8; attempt++) {
  try {
    const info = await gateway.getGenerationInfo({ id: generationId });
    console.log(JSON.stringify({
      attempt,
      model: info.model,
      provider: info.providerName,
      promptTokens: info.promptTokens,
      completionTokens: info.completionTokens,
      reasoningTokens: info.reasoningTokens,
      totalCostUsd: info.totalCost
    }, null, 2));
    const micros = await generationCostMicros([generationId], { retries: 1 });
    console.log(`generationCostMicros → ${micros}µ$ ($${(micros! / 1e6).toFixed(7)})`);
    process.exit(0);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "statusCode" in error ? (error as { statusCode?: unknown }).statusCode : undefined;
    console.log(`attempt ${attempt}: ${status ?? error}`);
    if (status !== 404 || attempt === 7) process.exit(1);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
