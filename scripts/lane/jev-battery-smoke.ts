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
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { values, env, args } = resolveAdminScriptLane();
if (!env.AI_GATEWAY_API_KEY) throw new Error("AI_GATEWAY_API_KEY required in lane env");
process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;

const r2Configured = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].every((key) => values[key] && !values[key]!.includes("replace-"));
const storage = r2Configured ? new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!,
  bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!,
  secretAccessKey: values.R2_SECRET_ACCESS_KEY!
}) : undefined;

const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(10, Number(limitArg?.slice("--limit=".length) ?? 3)));
const explicitIds = args.filter((arg) => arg.startsWith("--listing=")).map((arg) => arg.slice("--listing=".length));

// Neon dev scale-to-zero suspends the compute between bursts and kills the
// socket — a dead pooled connection keeps throwing CONNECTION_ENDED, so
// retry recreates the client after a short wait for resume.
let sql = postgres(values.DATABASE_URL_DIRECT!, { prepare: false, max: 1 });
async function reconnect(): Promise<void> {
  await sql.end({ timeout: 2 }).catch(() => undefined);
  sql = postgres(values.DATABASE_URL_DIRECT!, { prepare: false, max: 1 });
  await new Promise((resolve) => setTimeout(resolve, 4_000));
}
async function q<T>(fn: (db: ReturnType<typeof postgres>) => Promise<T>): Promise<T> {
  try {
    return await fn(sql);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("CONNECTION_ENDED")) throw error;
    await reconnect();
    return await fn(sql);
  }
}
const rows = explicitIds.length > 0
  ? await q((db) => db<Array<Record<string, unknown>>>`select * from listings where id = any(${explicitIds})`)
  : await q((db) => db<Array<Record<string, unknown>>>`
      select * from listings
      where status = 'ACTIVE' and attributes_json ? 'rawCaptureObjectKey'
      order by created_at desc limit ${limit}`);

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
  // Feed the image slice like modelImagesProviderFor does — model.jpg
  // variants for the listing's photos (280px-floor filtered upstream).
  let modelImages: Array<{ bytes: Uint8Array; mediaType: string }> | undefined;
  if (storage) {
    const photoRows = await q((db) => db<Array<{ variants_json: Record<string, { key: string; width: number; height: number }> | string }>>`
      select variants_json from listing_photos
      where listing_id = ${String(row.id)} and status = 'ready' and variants_json -> 'model' is not null
      order by position asc limit 4
    `);
    const keys = photoRows.flatMap((photo) => {
      const variants = typeof photo.variants_json === "string" ? JSON.parse(photo.variants_json) : photo.variants_json;
      const model = variants.model;
      return model && Math.min(model.width, model.height) >= 280 ? [model.key] : [];
    });
    const fetched = await Promise.all(keys.map(async (key) => {
      const bytes = await storage.getObject(key).catch(() => undefined);
      return bytes ? { bytes, mediaType: "image/jpeg" } : undefined;
    }));
    const images = fetched.filter((image): image is { bytes: Uint8Array; mediaType: string } => image !== undefined);
    if (images.length > 0) modelImages = images;
  }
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
    ...(modelImages?.length ? { modelImages } : {}),
    listingState
  };
  console.log(`\n### ${String(row.id).slice(0, 24)} "${String(row.title).slice(0, 60)}"`);
  try {
    const result = await port.runTier1Battery(input);
    const a = result.answers;
    const pixels = result.raw?.imageAnswers as Record<string, { type: string; choice?: string; probability?: number; score?: number; confidence?: number }> | undefined;
    const photoKind = pixels?.["photo_item_kind"];
    const photoPresent = pixels?.["photo_item_present"];
    const photoCondition = pixels?.["photo_item_condition"];
    const photoRetail = pixels?.["photo_retail_capture"];
    console.log(`  pixels: ${modelImages?.length ?? 0} image(s) · photo_item_present=${photoPresent?.probability?.toFixed(2) ?? "—"} photo_item_kind=${photoKind?.choice ?? "—"}${photoKind?.confidence !== undefined ? ` (conf ${photoKind.confidence.toFixed(2)})` : ""} photo_item_condition=${photoCondition?.score ?? "—"}/4 photo_retail_capture=${photoRetail?.probability?.toFixed(2) ?? "—"}${a.imageTextMismatch ? " · IMAGE/TEXT MISMATCH" : ""}`);
    console.log(`  itemType=${a.catalog.itemType}  condition=${a.conditionGrade}  confidence=${a.confidence.toFixed(2)}`);
    if (a.tasteSpine) console.log(`  tasteSpine: ${Object.entries(a.tasteSpine).map(([k, v]) => `${k}=${v}`).join(" ")}`);
    console.log(`  attrs: size=${a.catalog.physical.sizeClass} material=${a.catalog.physical.material} crew=${a.catalog.logistics.carryCrew} weight=${a.catalog.logistics.weightClass}`);
    console.log(`  signals: ${[...a.scamSignals.map((s) => `scam:${s}`), ...a.hazardSignals.map((s) => `hazard:${s}`), ...a.junkSignals.map((s) => `junk:${s}`)].join(" ") || "none"}`);
    console.log(`  ${a.notes}`);
    console.log(`  usage: in=${result.usage.inputTokens} out=${result.usage.outputTokens} ${result.usage.latencyMs}ms ~${result.usage.costMicros}µ`);
  } catch (error) {
    console.log(`  ERROR ${error instanceof Error ? error.message.slice(0, 300) : error}`);
  }
}
await sql.end();
