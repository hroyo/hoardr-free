#!/usr/bin/env tsx
// Raw-answer dump for a variant battery — prints answer distributions for the
// keys the variant `set`s, per listing. Usage:
//   pnpm exec tsx scripts/evals/answer-dump.ts --dev \
//     --variants=scripts/evals/variants/audience-dims.json \
//     --listing=lst_... [--keys=audience_,pitched_]
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { deterministicTypedAnswers } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { JevJudgeModelPort, type JevAnswer } from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "../lane/script-lane.js";

const { lane, values, env, args } = resolveAdminScriptLane();
for (const [key, value] of Object.entries(env)) process.env[key] = value;
const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString) throw new Error(`DATABASE_URL_DIRECT required in env/${lane}.env.`);
const sql = postgres(connectionString, { max: 2 });
const storage = new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!, bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!, secretAccessKey: values.R2_SECRET_ACCESS_KEY!
});
const port = new JevJudgeModelPort();

const variantsPath = args.find((a) => a.startsWith("--variants="))?.slice(11);
if (!variantsPath) throw new Error("--variants=<path> required.");
const variant = JSON.parse(await readFile(variantsPath, "utf8")) as { set?: Record<string, unknown>; drop?: string[]; toImage?: string[] };
const explicitIds = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));
const keysPrefix = args.find((a) => a.startsWith("--keys="))?.slice(7)?.split(",") ?? Object.keys(variant.set ?? {});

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
function distribution(answer: JevAnswer): string {
  if (answer.type === "boolean") return `P(true)=${answer.probability.toFixed(2)}`;
  if (answer.type === "choice" || answer.type === "score") {
    const probs = answer.probabilities ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, p]) => `${k}:${p.toFixed(2)}`).join(" ") : "no dist";
    const pick = answer.type === "choice" ? `pick=${answer.choice}` : `score=${answer.score.toFixed(1)}`;
    return `${pick} ${probs}${answer.confidence !== undefined ? ` conf=${answer.confidence.toFixed(2)}` : ""}`;
  }
  return answer.type;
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
  const raw = await port.runRawBattery({
    listingId: row.id, title: row.title, description: row.description ?? "",
    pricingMode: "free", askPriceCents: 0,
    hasPhotoEvidence: deterministic.hasPhotoEvidence, photoCount: listing.imageKeys.length,
    listingState, modelImages,
    questionVariants: { set: variant.set, drop: variant.drop, toImage: variant.toImage }
  });
  const all: Record<string, JevAnswer> = { ...raw.answers, ...(raw.imageAnswers ?? {}), ...(raw.subcategoryAnswers ?? {}) };
  const wanted = Object.entries(all).filter(([k]) => keysPrefix.some((p) => k === p || k.startsWith(p)));
  console.log(`\n${row.title} (${row.id.slice(0, 20)})`);
  for (const [k, a] of wanted) console.log(`  ${k}: ${distribution(a)}`);
}
await sql.end();
