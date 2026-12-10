#!/usr/bin/env tsx
// Question-health eval dump — a per-listing dossier of flagged battery answers
// (dead zone / low conf / flat / refused / no conf / no dist) with the original
// listing text and each question's full measured distribution. Written for an
// agent to READ and evaluate: is the question badly designed, or is the listing
// genuinely ambiguous?
//
// Modes:
//   --stored (default) — read persisted typed_answers_json.jevRaw, $0 spend.
//   --live             — re-run the battery fresh (AI_GATEWAY_API_KEY + R2).
// Output: <out>.md (read-through) + <out>.json (structured).
// Usage: pnpm exec tsx scripts/evals/question-health.ts --dev [--live] [--limit=25] [--listing=lst_x] [--flags="dead zone,low conf"] [--out=path]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import postgres from "postgres";
import { deterministicTypedAnswers } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { redactPii } from "../../packages/core/src/domains/supply/pii.js";
import { JevJudgeModelPort, TIER1_JEV_IMAGE_QUESTIONS, TIER1_JEV_QUESTIONS, TIER1_JEV_TASTE_QUESTIONS, type JevAnswer, type JevRawBattery } from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "../lane/script-lane.js";
import { collectFlaggedAnswers, type FlaggedAnswer } from "./question-flags.js";

const { lane, values, env, args } = resolveAdminScriptLane();

const live = args.includes("--live");
const limit = Math.max(1, Math.min(500, Number(args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 25)));
const explicitIds = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));
const flagFilter = args.find((a) => a.startsWith("--flags="))?.slice(8)?.split(",").map((f) => f.trim().toLowerCase());
const outBase = (args.find((a) => a.startsWith("--out="))?.slice(6) ?? `artifacts/question-health-${lane}`).replace(/\.(md|json)$/, "");

if (!values.DATABASE_URL_DIRECT) throw new Error(`DATABASE_URL_DIRECT required in env/${lane}.env.`);
let sql = postgres(values.DATABASE_URL_DIRECT, { prepare: false, max: 1 });
async function reconnect(): Promise<void> {
  await sql.end({ timeout: 2 }).catch(() => undefined);
  sql = postgres(values.DATABASE_URL_DIRECT!, { prepare: false, max: 1 });
  await new Promise((r) => setTimeout(r, 4_000));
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

type Row = Record<string, unknown> & { id: string; title: string; description: string | null };

const rows = explicitIds.length > 0
  ? await q((db) => db<Row[]>`
      select l.id, l.title, l.description, l.status, l.neighborhood, l.canonical_category, l.attributes_json, l.image_keys,
             v.verdict, v.confidence, r.typed_answers_json
      from listings l
      left join verdicts v on v.listing_id = l.id
      left join judge_receipts r on r.verdict_id = v.id
      where l.id = any(${explicitIds})`)
  : await q((db) => db<Row[]>`
      select l.id, l.title, l.description, l.status, l.neighborhood, l.canonical_category, l.attributes_json, l.image_keys,
             v.verdict, v.confidence, r.typed_answers_json
      from listings l
      left join verdicts v on v.listing_id = l.id
      left join judge_receipts r on r.verdict_id = v.id
      ${live ? db`` : db`where r.typed_answers_json -> 'jevRaw' is not null`}
      order by l.updated_at desc
      limit ${limit * 4}`);

const ALL_QUESTIONS: Record<string, { type?: string; instructions?: string; criteria?: unknown }> = {
  ...(TIER1_JEV_QUESTIONS as unknown as Record<string, never>),
  ...(TIER1_JEV_IMAGE_QUESTIONS as unknown as Record<string, never>),
  ...(TIER1_JEV_TASTE_QUESTIONS as unknown as Record<string, never>)
};

function jsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch { return {}; }
  }
  return value as Record<string, unknown>;
}

function distribution(answer: JevAnswer): string {
  if (answer.type === "boolean") return `P(true)=${answer.probability.toFixed(2)}${answer.confidence !== undefined ? ` conf=${answer.confidence.toFixed(2)}` : ""}`;
  if (answer.type === "choice" || answer.type === "score") {
    const probs = answer.probabilities
      ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1]).map(([k, p]) => `${k}:${p.toFixed(2)}`).join(" ")
      : "no distribution";
    const pick = answer.type === "choice" ? `pick=${answer.choice}` : `score=${answer.score.toFixed(1)}`;
    return `${pick} ${probs}${answer.confidence !== undefined ? ` conf=${answer.confidence.toFixed(2)}` : ""}`;
  }
  if ((answer.type as string) === "box") {
    const box = (answer as unknown as { box: { top: number; bottom: number; left: number; right: number } }).box;
    return `box top=${box.top.toFixed(2)} bottom=${box.bottom.toFixed(2)} left=${box.left.toFixed(2)} right=${box.right.toFixed(2)}`;
  }
  return answer.type;
}

function questionSpec(key: string): { instructions: string; options: string } {
  const spec = ALL_QUESTIONS[key];
  if (!spec) return { instructions: "", options: "" };
  const options = Array.isArray(spec.criteria)
    ? spec.criteria.map((entry) => typeof entry === "string" ? entry : JSON.stringify(entry)).join(" | ")
    : spec.criteria && typeof spec.criteria === "object"
      ? Object.keys(spec.criteria).join(" | ")
      : "";
  return { instructions: spec.instructions ?? "", options };
}

// ---- live battery (only when --live) ----
const port = live ? new JevJudgeModelPort() : undefined;
const storage = live ? new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!,
  bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!,
  secretAccessKey: values.R2_SECRET_ACCESS_KEY!
}) : undefined;
if (live) process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;

async function modelImagesFor(listingId: string): Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined> {
  const photoRows = await q((db) => db<Array<{ variants_json: unknown }>>`select variants_json from listing_photos where listing_id = ${listingId} order by position asc`);
  const images: { bytes: Uint8Array; mediaType: string }[] = [];
  for (const photo of photoRows.slice(0, 4)) {
    const model = jsonObject(photo.variants_json)["model"] as Record<string, unknown> | undefined;
    const key = model?.["key"];
    if (typeof key !== "string" || Number(model?.["width"]) < 280 || Number(model?.["height"]) < 280) continue;
    const bytes = await storage!.getObject(key).catch(() => undefined);
    if (bytes) images.push({ bytes, mediaType: "image/jpeg" });
  }
  return images.length > 0 ? images : undefined;
}

async function rawFor(row: Row): Promise<{ raw: JevRawBattery; source: "stored" | "live" } | undefined> {
  if (live && port) {
    const listing = {
      id: row.id, title: row.title, description: row.description ?? "", status: String(row.status),
      neighborhood: (row["neighborhood"] as string | null) ?? null, canonicalCategory: (row["canonical_category"] as string | null) ?? null,
      attributesJson: jsonObject(row["attributes_json"]), imageKeys: Array.isArray(row["image_keys"]) ? row["image_keys"] as string[] : [],
      createdAt: new Date().toISOString(), freshUntil: null, clusterId: "", sourceId: "", pricingMode: "free",
      askPriceCents: 0, latitude: null, longitude: null
    };
    const deterministic = deterministicTypedAnswers(listing as never);
    const listingState = listingStateForPrompt(buildListingState(listing as never, deterministic));
    const raw = await port.runRawBattery({
      listingId: row.id, title: row.title, description: row.description ?? "",
      pricingMode: "free", askPriceCents: 0,
      hasPhotoEvidence: deterministic.hasPhotoEvidence, photoCount: listing.imageKeys.length,
      listingState,
      modelImages: await modelImagesFor(row.id)
    });
    return { raw, source: "live" };
  }
  const jevRaw = jsonObject(jsonObject(row["typed_answers_json"])["jevRaw"]);
  if (!jevRaw["answers"]) return undefined;
  return { raw: jevRaw as unknown as JevRawBattery, source: "stored" };
}

if (rows.length === 0 && !live) {
  console.error(`No receipts carry jevRaw on ${lane} — stored raw distributions only persist on verdicts judged after the §3.5 persistence landed. Re-run with --live, or wait for the unjudged/rescue sweeps to re-judge under the current code.`);
  await sql.end();
  process.exit(1);
}

// ---- collect ----
type ListingDossier = {
  id: string; title: string; description: string; verdict: string | null;
  batterySource: string; usage?: unknown; flagged: FlaggedAnswer[];
};
const dossiers: ListingDossier[] = [];
for (const row of rows.slice(0, limit)) {
  const bundle = await rawFor(row);
  if (!bundle) continue;
  let flagged = collectFlaggedAnswers(bundle.raw);
  if (flagFilter) flagged = flagged.filter((f) => flagFilter.includes(f.flag.toLowerCase()));
  if (flagged.length === 0 && !args.includes("--include-clean")) continue;
  dossiers.push({
    id: row.id,
    title: row.title,
    description: redactPii(row.description ?? ""),
    verdict: (row["verdict"] as string | null) ?? null,
    batterySource: bundle.source,
    usage: bundle.raw.usage,
    flagged
  });
}

// ---- markdown ----
const lines: string[] = [
  `# Question-health eval — ${lane} lane`,
  ``,
  `generated ${new Date().toISOString()} · ${dossiers.length} listings with flagged answers · battery: ${live ? "live" : "stored jevRaw"}`,
  ``
];
// rollup
const tally = new Map<string, Map<string, number>>();
for (const d of dossiers) for (const f of d.flagged) {
  const byFlag = tally.get(f.key) ?? new Map<string, number>();
  byFlag.set(f.flag, (byFlag.get(f.flag) ?? 0) + 1);
  tally.set(f.key, byFlag);
}
if (tally.size > 0) {
  lines.push(`## Rollup`, ``, `| question | flag | n |`, `|---|---|---|`);
  const flat = [...tally.entries()].flatMap(([key, byFlag]) => [...byFlag.entries()].map(([flag, n]) => ({ key, flag, n })));
  flat.sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  for (const row of flat) lines.push(`| ${row.key} | ${row.flag} | ${row.n} |`);
  lines.push(``);
}
for (const d of dossiers) {
  lines.push(`## ${d.id} — ${d.title}`, ``);
  lines.push(`verdict: ${d.verdict ?? "unjudged"} · battery: ${d.batterySource}${d.usage ? ` · ${JSON.stringify(d.usage)}` : ""}`, ``);
  lines.push(`### listing text`, ``, `> ${d.description.split("\n").join("\n> ") || "(empty)"}`, ``);
  lines.push(`### flagged answers`, ``);
  for (const f of d.flagged) {
    const spec = questionSpec(f.key);
    lines.push(`- **${f.key}** [${f.channel}] — **${f.flag}**`);
    if (spec.instructions) lines.push(`  - asks: ${spec.instructions}`);
    if (spec.options) lines.push(`  - options: ${spec.options}`);
    lines.push(`  - measured: ${distribution(f.answer)}`);
  }
  lines.push(``);
}

await mkdir(dirname(outBase), { recursive: true });
await writeFile(`${outBase}.md`, lines.join("\n"), "utf8");
await writeFile(`${outBase}.json`, JSON.stringify({ generatedAt: new Date().toISOString(), lane, mode: live ? "live" : "stored", dossiers }, null, 1), "utf8");
await sql.end();

console.log(JSON.stringify({
  lane, out: [`${outBase}.md`, `${outBase}.json`],
  listingsWithFlags: dossiers.length,
  flaggedAnswers: dossiers.reduce((n, d) => n + d.flagged.length, 0),
  rollup: Object.fromEntries([...tally.entries()].map(([key, byFlag]) => [key, Object.fromEntries(byFlag)]))
}));
