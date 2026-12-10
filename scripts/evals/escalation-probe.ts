#!/usr/bin/env tsx
// Escalation probe (JEV audit §4 Test C): run the JEV battery, then feed its
// raw + mapped answers as the prior into the System-Two reasoner (haiku).
// Compares what the bigger model does with fields JEV wobbled on — answers
// whether a gap is a model-size problem (escalate) or a vocabulary problem
// (fix the battery). Usage:
//   pnpm exec tsx scripts/evals/escalation-probe.ts --dev --listing=lst_...
import postgres from "postgres";
import { deterministicTypedAnswers } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { JevJudgeModelPort } from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { ReasonerJudgeModelPort } from "../../packages/core/src/ports/llm/escalation-model.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "../lane/script-lane.js";

const { lane, values, env, args } = resolveAdminScriptLane();
for (const [key, value] of Object.entries(env)) process.env[key] = value;
const sql = postgres(values.DATABASE_URL_DIRECT!, { max: 2 });
const storage = new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!, bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!, secretAccessKey: values.R2_SECRET_ACCESS_KEY!
});
const jev = new JevJudgeModelPort();
const reasoner = new ReasonerJudgeModelPort();
const explicitIds = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));

type Row = { id: string; title: string; description: string | null; status: string; neighborhood: string | null; canonical_category: string | null; attributes_json: unknown; image_keys: unknown };
const rows = await sql<Row[]>`
  select l.id, l.title, l.description, l.status, l.neighborhood, l.canonical_category, l.attributes_json, l.image_keys
  from listings l where l.id = any(${explicitIds})`;

function jsonObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { const p = JSON.parse(value); return p && typeof p === "object" && !Array.isArray(p) ? p : {}; } catch { return {}; } }
  return (value ?? {}) as Record<string, unknown>;
}
async function modelImagesFor(listingId: string) {
  const photos = await sql<{ variants_json: unknown }[]>`select variants_json from listing_photos where listing_id = ${listingId} order by position asc`;
  const images: { bytes: Uint8Array; mediaType: string }[] = [];
  for (const photo of photos.slice(0, 4)) {
    const model = jsonObject(photo.variants_json)["model"] as Record<string, unknown> | undefined;
    const key = model?.["key"];
    if (typeof key !== "string" || Number(model?.["width"]) < 280 || Number(model?.["height"]) < 280) continue;
    const bytes = await storage.getObject(key).catch(() => undefined);
    if (bytes) images.push({ bytes, mediaType: "image/jpeg" });
  }
  return images.length > 0 ? images : undefined;
}

for (const row of rows) {
  const listing = {
    id: row.id, title: row.title, description: row.description ?? "", status: String(row.status),
    neighborhood: row.neighborhood, canonicalCategory: row.canonical_category,
    attributesJson: jsonObject(row.attributes_json), imageKeys: Array.isArray(row.image_keys) ? row.image_keys as string[] : [],
    createdAt: new Date().toISOString(), freshUntil: null, clusterId: "", sourceId: "", pricingMode: "free",
    askPriceCents: 0, latitude: null, longitude: null
  };
  const deterministic = deterministicTypedAnswers(listing as never);
  const listingState = listingStateForPrompt(buildListingState(listing as never, deterministic));
  const modelImages = await modelImagesFor(row.id);
  const input = {
    listingId: row.id, title: row.title, description: row.description ?? "",
    pricingMode: "free" as const, askPriceCents: 0,
    hasPhotoEvidence: deterministic.hasPhotoEvidence, photoCount: listing.imageKeys.length,
    listingState, modelImages
  };
  const raw = await jev.runRawBattery(input);
  const mapped = jev.mapAnswers(input, raw);
  const priorRaw = { ...raw.answers, ...(raw.imageAnswers ?? {}), ...(raw.subcategoryAnswers ?? {}) };
  const escalated = await reasoner.runTier1Battery({
    ...input,
    escalation: { failedGates: [], priorRaw, priorAnswers: mapped as unknown as Record<string, unknown> }
  });

  console.log(`\n=== ${row.title} (${row.id.slice(0, 20)}) ===`);
  console.log(`  jev  tasteSpine: ${JSON.stringify(mapped.tasteSpine ?? {})}`);
  console.log(`  esc  tasteSpine: ${JSON.stringify(escalated.answers.tasteSpine ?? {})}`);
  console.log(`  jev  condition: ${mapped.conditionGrade} · type: ${mapped.catalog.itemType}`);
  console.log(`  esc  condition: ${escalated.answers.conditionGrade} · type: ${escalated.answers.catalog.itemType}`);
  console.log(`  esc  notes: ${escalated.answers.notes}`);
  const unknowns = (escalated.raw as { unknownsToAskGiver?: string[] } | undefined)?.unknownsToAskGiver;
  if (unknowns?.length) console.log(`  esc  unknownsToAskGiver: ${JSON.stringify(unknowns)}`);
  console.log(`  esc  usage: ${escalated.usage.inputTokens}+${escalated.usage.outputTokens}tok ~${escalated.usage.costMicros}µ (${escalated.usage.model})`);
}
await sql.end();
