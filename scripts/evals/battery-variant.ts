#!/usr/bin/env tsx
// Battery variant A/B harness — run the SAME listings through the stock
// battery and a variant (reworded / dropped / re-channeled questions) and
// compare per-question flag rates. This is how question changes get tested
// BEFORE the battery itself is edited: the score is measured on live
// listings, not argued.
//
// Variant file format (see scripts/evals/variants/*.json):
//   {
//     "name": "my-variant",
//     "set":    { "<key>": { type, instructions, criteria } },  // override or add
//     "drop":   ["<key>"],                                    // remove question
//     "toImage": ["<key>"]                                    // delegate to pixel slice
//   }
//
// Score (per run, lower is better):
//   flagged  — answers in dead-zone / low-conf / flat / refused / no-dist
//   gatedOff — gated choices whose companion noul blocked them
//              (P(true) <= 0.5 or refused). A dropped noul counts as OPEN —
//              that is the proposed production semantics (absent gate = no
//              gate); graduating a "drop" variant needs the matching
//              mapAnswers one-liner.
//   costMicros — measured spend guardrail; a variant that halves the flags
//              but doubles the spend is not a win.
//
// Usage:
//   pnpm exec tsx scripts/evals/battery-variant.ts --dev \
//     --variants=scripts/evals/variants/contrastive-noul-defs.json \
//     [--limit=12] [--listing=lst_x ...] [--out=artifacts/battery-variant-x]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import postgres from "postgres";
import { deterministicTypedAnswers } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { redactPii } from "../../packages/core/src/domains/supply/pii.js";
import {
  JevJudgeModelPort,
  TIER1_JEV_IMAGE_QUESTIONS,
  TIER1_JEV_QUESTIONS,
  TIER1_JEV_TASTE_QUESTIONS,
  type JevAnswer,
  type JevRawBattery
} from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "../lane/script-lane.js";
import { collectFlaggedAnswers } from "./question-flags.js";

const { lane, values, env, args } = resolveAdminScriptLane();

const variantsPath = args.find((a) => a.startsWith("--variants="))?.slice(11);
if (!variantsPath) throw new Error("--variants=<path> required — a variant file defines the run.");
const limit = Math.max(1, Math.min(100, Number(args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 12)));
const explicitIds = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));
const variant = JSON.parse(await readFile(variantsPath, "utf8")) as {
  name?: string;
  description?: string;
  set?: Record<string, unknown>;
  drop?: string[];
  toImage?: string[];
};
const variantName = variant.name ?? variantsPath.split("/").pop()!.replace(/\.json$/, "");
const outBase = (args.find((a) => a.startsWith("--out="))?.slice(6) ?? `artifacts/battery-variant-${variantName}-${lane}`).replace(/\.(md|json)$/, "");

if (!values.DATABASE_URL_DIRECT) throw new Error(`DATABASE_URL_DIRECT required in env/${lane}.env.`);
if (!values.R2_ACCOUNT_ID || !values.R2_BUCKET || !values.R2_ACCESS_KEY_ID || !values.R2_SECRET_ACCESS_KEY) {
  throw new Error("R2_* values required — model.jpg photos are fetched from the lane bucket.");
}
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

process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;
const port = new JevJudgeModelPort();
const storage = new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID,
  bucket: values.R2_BUCKET,
  accessKeyId: values.R2_ACCESS_KEY_ID,
  secretAccessKey: values.R2_SECRET_ACCESS_KEY
});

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

async function modelImagesFor(listingId: string): Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined> {
  const photoRows = await q((db) => db<Array<{ variants_json: unknown }>>`select variants_json from listing_photos where listing_id = ${listingId} order by position asc`);
  const images: { bytes: Uint8Array; mediaType: string }[] = [];
  for (const photo of photoRows.slice(0, 4)) {
    const model = jsonObject(photo.variants_json)["model"] as Record<string, unknown> | undefined;
    const key = model?.["key"];
    if (typeof key !== "string" || Number(model?.["width"]) < 280 || Number(model?.["height"]) < 280) continue;
    const bytes = await storage.getObject(key).catch(() => undefined);
    if (bytes) images.push({ bytes, mediaType: "image/jpeg" });
  }
  return images.length > 0 ? images : undefined;
}

// ---- companion-noul gates: noul key → the choice it gates. A gate blocks
// when the noul answers P(true) <= 0.5 or refused; a noul that was dropped or
// never asked leaves the gate OPEN (the "drop" proposal's semantics). ----
const GATE_PAIRS: Array<[noul: string, gated: string]> = [
  ["size_determinable", "size_class"],
  ["material_identifiable", "material"],
  ["quantity_determinable", "quantity_shape"],
  ["weight_estimable", "weight_class"],
  ["photo_count_determinable", "photo_item_count"],
  ["item_identifiable", "item_kind"],
  ["aesthetic_style_determinable", "aesthetic_style"],
  ["craft_tier_determinable", "craft_tier"],
  ["color_palette_determinable", "color_palette"],
  ["surface_finish_determinable", "surface_finish"],
  ["silhouette_determinable", "silhouette"],
  ["room_context_determinable", "room_context"],
  ["disassembles_determinable", "disassembles"],
  ["fragility_determinable", "fragility"],
  ["setup_hidden_cost_determinable", "setup_hidden_cost"],
  ["handoff_setting_determinable", "handoff_setting"],
  ["environment_exposure_determinable", "environment_exposure"]
];

type BatteryScore = {
  answers: number;
  flagged: number;
  flagRate: number;
  gatedOff: number;
  costMicros: number;
  flagsByKey: Map<string, string>;
};

function scoreBattery(raw: JevRawBattery): BatteryScore {
  const flagged = collectFlaggedAnswers(raw);
  const keys = new Set([...Object.keys(raw.imageAnswers ?? {}), ...Object.keys(raw.subcategoryAnswers ?? {}), ...Object.keys(raw.answers)]);
  const all: Record<string, JevAnswer> = { ...raw.answers };
  for (const [k, a] of Object.entries(raw.imageAnswers ?? {})) all[k] ??= a;
  for (const [k, a] of Object.entries(raw.subcategoryAnswers ?? {})) all[k] ??= a;
  let gatedOff = 0;
  for (const [noul] of GATE_PAIRS) {
    const answer = all[noul];
    // noul absent → gate open by eval convention; refused or P<=0.5 → blocked
    if (answer === undefined) continue;
    if (answer.type === "refusal" || (answer.type === "boolean" && answer.probability <= 0.5)) gatedOff += 1;
  }
  return {
    answers: keys.size,
    flagged: flagged.length,
    flagRate: keys.size > 0 ? flagged.length / keys.size : 0,
    gatedOff,
    costMicros: (raw.usage as { costMicros?: number } | undefined)?.costMicros ?? 0,
    flagsByKey: new Map(flagged.map((f) => [f.key, f.flag]))
  };
}

function distribution(answer: JevAnswer): string {
  if (answer.type === "boolean") return `P(true)=${answer.probability.toFixed(2)}`;
  if (answer.type === "choice" || answer.type === "score") {
    const probs = answer.probabilities
      ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, p]) => `${k}:${p.toFixed(2)}`).join(" ")
      : "no dist";
    const pick = answer.type === "choice" ? `pick=${answer.choice}` : `score=${answer.score.toFixed(1)}`;
    return `${pick} ${probs}${answer.confidence !== undefined ? ` conf=${answer.confidence.toFixed(2)}` : ""}`;
  }
  return answer.type;
}

// ---- corpus ----
type Row = Record<string, unknown> & { id: string; title: string; description: string | null };
const rows = explicitIds.length > 0
  ? await q((db) => db<Row[]>`
      select l.id, l.title, l.description, l.status, l.neighborhood, l.canonical_category, l.attributes_json, l.image_keys, v.verdict
      from listings l left join verdicts v on v.listing_id = l.id
      where l.id = any(${explicitIds})`)
  : await q((db) => db<Row[]>`
      select l.id, l.title, l.description, l.status, l.neighborhood, l.canonical_category, l.attributes_json, l.image_keys, v.verdict
      from listings l left join verdicts v on v.listing_id = l.id
      order by l.updated_at desc
      limit ${limit}`);

const ALL_QUESTIONS: Record<string, { type?: string; instructions?: string; criteria?: unknown }> = {
  ...(TIER1_JEV_QUESTIONS as Record<string, never>),
  ...(TIER1_JEV_IMAGE_QUESTIONS as Record<string, never>),
  ...(TIER1_JEV_TASTE_QUESTIONS as Record<string, never>),
  ...(variant.set ?? {}) as Record<string, never>
};

// ---- run ----
type ListingRun = {
  id: string; title: string; description: string; verdict: string | null;
  baseline?: BatteryScore; variant?: BatteryScore;
  baselineRaw?: JevRawBattery; variantRaw?: JevRawBattery;
  error?: string;
};
const runs: ListingRun[] = [];
for (const row of rows.slice(0, limit)) {
  const run: ListingRun = {
    id: row.id, title: row.title, description: redactPii(row.description ?? ""),
    verdict: (row["verdict"] as string | null) ?? null
  };
  try {
    const listing = {
      id: row.id, title: row.title, description: row.description ?? "", status: String(row.status),
      neighborhood: (row["neighborhood"] as string | null) ?? null, canonicalCategory: (row["canonical_category"] as string | null) ?? null,
      attributesJson: jsonObject(row["attributes_json"]), imageKeys: Array.isArray(row["image_keys"]) ? row["image_keys"] as string[] : [],
      createdAt: new Date().toISOString(), freshUntil: null, clusterId: "", sourceId: "", pricingMode: "free",
      askPriceCents: 0, latitude: null, longitude: null
    };
    const deterministic = deterministicTypedAnswers(listing as never);
    const listingState = listingStateForPrompt(buildListingState(listing as never, deterministic));
    const modelImages = await modelImagesFor(row.id);
    const input = {
      listingId: row.id, title: row.title, description: row.description ?? "",
      pricingMode: "free", askPriceCents: 0,
      hasPhotoEvidence: deterministic.hasPhotoEvidence, photoCount: listing.imageKeys.length,
      listingState, modelImages
    };
    run.baselineRaw = await port.runRawBattery(input);
    run.baseline = scoreBattery(run.baselineRaw);
    run.variantRaw = await port.runRawBattery({ ...input, questionVariants: { set: variant.set, drop: variant.drop, toImage: variant.toImage } });
    run.variant = scoreBattery(run.variantRaw);
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error);
  }
  runs.push(run);
  process.stderr.write(`${runs.length}/${Math.min(limit, rows.length)} ${row.id}\n`);
}

// ---- rollup ----
const keyDelta = new Map<string, { base: number; var: number }>();
for (const run of runs) {
  const allKeys = new Set([...(run.baseline?.flagsByKey.keys() ?? []), ...(run.variant?.flagsByKey.keys() ?? [])]);
  for (const key of allKeys) {
    const entry = keyDelta.get(key) ?? { base: 0, var: 0 };
    if (run.baseline?.flagsByKey.has(key)) entry.base += 1;
    if (run.variant?.flagsByKey.has(key)) entry.var += 1;
    keyDelta.set(key, entry);
  }
}
const sum = (runs: ListingRun[], side: "baseline" | "variant", field: keyof Omit<BatteryScore, "flagsByKey">) =>
  runs.reduce((n, r) => n + Number(r[side]?.[field] ?? 0), 0);
const totals = (side: "baseline" | "variant") => ({
  listings: runs.filter((r) => r[side]).length,
  answers: sum(runs, side, "answers"),
  flagged: sum(runs, side, "flagged"),
  flagRate: sum(runs, side, "answers") > 0 ? sum(runs, side, "flagged") / sum(runs, side, "answers") : 0,
  gatedOff: sum(runs, side, "gatedOff"),
  costMicros: sum(runs, side, "costMicros")
});
const base = totals("baseline");
const vari = totals("variant");

const lines: string[] = [
  `# Battery variant A/B — ${variantName} · ${lane} lane`,
  ``,
  `generated ${new Date().toISOString()} · ${runs.length} listings · variant file: \`${variantsPath}\``,
  variant.description ? `> ${variant.description}` : "",
  ``,
  `## Score`,
  ``,
  `| metric | baseline | ${variantName} | delta |`,
  `|---|---|---|---|`,
  `| flagged answers | ${base.flagged} | ${vari.flagged} | ${vari.flagged - base.flagged} |`,
  `| flag rate | ${(base.flagRate * 100).toFixed(1)}% | ${(vari.flagRate * 100).toFixed(1)}% | ${((vari.flagRate - base.flagRate) * 100).toFixed(1)}pt |`,
  `| gated-off dims | ${base.gatedOff} | ${vari.gatedOff} | ${vari.gatedOff - base.gatedOff} |`,
  `| answers measured | ${base.answers} | ${vari.answers} | ${vari.answers - base.answers} |`,
  `| spend (µ$) | ${base.costMicros} | ${vari.costMicros} | ${vari.costMicros - base.costMicros} |`,
  ``,
  `## Per-question flag delta`,
  ``,
  `| question | baseline flags | variant flags | delta |`,
  `|---|---|---|---|`
];
for (const [key, d] of [...keyDelta.entries()].sort((a, b) => (b[1].base - b[1].var) - (a[1].base - a[1].var) || a[0].localeCompare(b[0]))) {
  lines.push(`| ${key} | ${d.base} | ${d.var} | ${d.var - d.base} |`);
}
lines.push(``, `## Per-listing`, ``, `| listing | verdict | base flags | var flags | base gated-off | var gated-off |`, `|---|---|---|---|---|---|`);
for (const run of runs) {
  lines.push(`| ${run.title.slice(0, 50)} | ${run.verdict ?? "—"} | ${run.baseline?.flagged ?? "err"} | ${run.variant?.flagged ?? "err"} | ${run.baseline?.gatedOff ?? "—"} | ${run.variant?.gatedOff ?? "—"} |`);
}
// flagged-answer detail for questions the variant TOUCHED (set/drop/toImage keys + their gated choices)
const touched = new Set([...Object.keys(variant.set ?? {}), ...(variant.drop ?? []), ...(variant.toImage ?? [])]);
for (const [, gated] of GATE_PAIRS) if (touched.has(gated)) for (const [noul] of GATE_PAIRS.filter(([, g]) => touched.has(g))) touched.add(noul);
lines.push(``, `## Touched-question detail`, ``);
for (const run of runs) {
  const interesting = [...(run.baselineRaw ? collectFlaggedAnswers(run.baselineRaw) : []), ...(run.variantRaw ? collectFlaggedAnswers(run.variantRaw) : [])]
    .filter((f) => touched.has(f.key));
  const variantGates = GATE_PAIRS.filter(([noul]) => touched.has(noul))
    .map(([noul, gated]) => ({ noul, gated, v: (run.variantRaw?.answers?.[noul] ?? run.variantRaw?.imageAnswers?.[noul]) as JevAnswer | undefined }))
    .filter((g) => g.v === undefined || (g.v.type === "boolean" && g.v.probability <= 0.5) || g.v.type === "refusal");
  if (interesting.length === 0 && variantGates.length === 0) continue;
  lines.push(`### ${run.id} — ${run.title}`, ``);
  for (const f of interesting) lines.push(`- \`${f.key}\` ${f.flag} [${f.channel}] — ${distribution(f.answer)}`);
  for (const g of variantGates) lines.push(`- gate \`${g.noul}\` → \`${g.gated}\`: ${g.v ? distribution(g.v) : "dropped/open"}`);
  lines.push(``);
}

await mkdir(dirname(outBase), { recursive: true });
await writeFile(`${outBase}.md`, lines.join("\n"), "utf8");
await writeFile(`${outBase}.json`, JSON.stringify({
  generatedAt: new Date().toISOString(), lane, variant: { name: variantName, file: variantsPath, ...variant },
  score: { baseline: base, variant: vari },
  perQuestion: Object.fromEntries(keyDelta),
  runs: runs.map((r) => ({ id: r.id, title: r.title, verdict: r.verdict, baseline: r.baseline && { ...r.baseline, flagsByKey: Object.fromEntries(r.baseline.flagsByKey) }, variant: r.variant && { ...r.variant, flagsByKey: Object.fromEntries(r.variant.flagsByKey) }, error: r.error }))
}, null, 1), "utf8");
await sql.end();

console.log(JSON.stringify({
  lane, variant: variantName, listings: runs.length,
  score: { baseline: { ...base, flagRate: +base.flagRate.toFixed(3) }, variant: { ...vari, flagRate: +vari.flagRate.toFixed(3) } },
  improved: vari.flagged < base.flagged || (vari.flagged === base.flagged && vari.gatedOff < base.gatedOff),
  out: [`${outBase}.md`, `${outBase}.json`]
}));
