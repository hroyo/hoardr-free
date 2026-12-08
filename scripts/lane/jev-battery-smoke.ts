#!/usr/bin/env tsx
// Live smoke: run the real Jev Tier-1 battery (typesafe-ai/jev-1.14.0) against
// a handful of dev-lane listings and print the mapped typed answers — the
// metadata that lands in catalog_extraction → attrs → the match engine.
// Read-only: judges, never writes.
// Usage: pnpm exec tsx scripts/lane/jev-battery-smoke.ts [--limit=3]
import postgres from "postgres";
import { deterministicTypedAnswers } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { JevJudgeModelPort } from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { values, env, args } = resolveAdminScriptLane();
if (!env.AI_GATEWAY_API_KEY) throw new Error("AI_GATEWAY_API_KEY required in lane env");
process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;

const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(10, Number(limitArg?.slice("--limit=".length) ?? 3)));
const explicitIds = args.filter((arg) => arg.startsWith("--listing=")).map((arg) => arg.slice("--listing=".length));

const sql = postgres(values.DATABASE_URL_DIRECT!, { prepare: false, max: 1 });
const rows = explicitIds.length > 0
  ? await sql<Array<Record<string, unknown>>>`select * from listings where id = any(${explicitIds})`
  : await sql<Array<Record<string, unknown>>>`
      select * from listings
      where status = 'ACTIVE' and attributes_json ? 'rawCaptureObjectKey'
      order by created_at desc limit ${limit}`;
await sql.end();

const port = new JevJudgeModelPort();

for (const row of rows) {
  const listing = {
    ...row,
    imageKeys: row.image_keys ?? [],
    attributesJson: row.attributes_json ?? {},
    canonicalListingId: row.canonical_listing_id ?? null
  } as never;
  const deterministic = deterministicTypedAnswers(listing);
  const listingState = listingStateForPrompt(buildListingState(listing, deterministic));
  const input = {
    listingId: String(row.id),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    category: (row.category as string | undefined) ?? undefined,
    neighborhood: (row.neighborhood as string | undefined) ?? undefined,
    pricingMode: "free",
    askPriceCents: 0,
    hasPhotoEvidence: (row.image_keys as string[] | undefined)?.length !== 0,
    photoCount: (row.image_keys as string[] | undefined)?.length ?? 0,
    catalogExtractionEnabled: true,
    listingState
  };
  console.log(`\n### ${String(row.id).slice(0, 24)} "${String(row.title).slice(0, 60)}"`);
  try {
    const result = await port.runTier1Battery(input);
    const a = result.answers;
    console.log(`  itemType=${a.catalog.itemType}  condition=${a.conditionGrade}  value=$${a.estimatedFairValueLowCents / 100}–$${a.estimatedFairValueHighCents / 100}  confidence=${a.confidence.toFixed(2)}`);
    console.log(`  attrs: size=${a.catalog.physical.sizeClass} material=${a.catalog.physical.material} crew=${a.catalog.logistics.carryCrew} stairs=${a.catalog.logistics.stairs} pickup=${a.catalog.logistics.pickupStyle} urgency=${a.catalog.logistics.urgency} era=${a.catalog.provenance.eraStyle}`);
    console.log(`  signals: scam=[${a.scamSignals}] hazard=[${a.hazardSignals}] junk=[${a.junkSignals}]`);
    console.log(`  ${a.notes}`);
    console.log(`  usage: in=${result.usage.inputTokens} out=${result.usage.outputTokens} ${result.usage.latencyMs}ms ~${result.usage.costMicros}µ`);
  } catch (error) {
    console.log(`  ERROR ${error instanceof Error ? error.message.slice(0, 300) : error}`);
  }
}
