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
// Modes:
//   --variants=<file> — A/B: stock battery vs the variant (pre-change testing).
//   (no --variants)   — REVIEW: the production battery alone + mapAnswers'
//                       composed namespaces (fulfillment/audience/evidence/
//                       presentation/tasteSpine) dumped per listing. This is
//                       the post-change review: the composition is what
//                       variants could never show.
// Usage:
//   pnpm exec tsx scripts/evals/battery-variant.ts --dev \
//     [--variants=scripts/evals/variants/x.json] \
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
const reviewMode = !variantsPath; // production-battery review — single side, mapped output dumped
const limit = Math.max(1, Math.min(100, Number(args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 12)));
const explicitIds = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));
const variant = variantsPath ? JSON.parse(await readFile(variantsPath, "utf8")) as {
  name?: string;
  description?: string;
  set?: Record<string, unknown>;
  drop?: string[];
  toImage?: string[];
} : {};
const variantName = variant.name ?? (variantsPath ? variantsPath.split("/").pop()!.replace(/\.json$/, "") : "production");
const outBase = (args.find((a) => a.startsWith("--out="))?.slice(6) ?? `artifacts/${reviewMode ? `battery-review` : `battery-variant-${variantName}`}-${lane}`).replace(/\.(md|json)$/, "");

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
// never asked leaves the gate OPEN. Post-trim battery: only two gates
// survive — the rest were deleted with the meta-noul drop (audit §10). ----
const GATE_PAIRS: Array<[noul: string, gated: string]> = [
  ["item_identifiable", "item_kind"],
  ["material_identifiable", "material"]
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
  ...(TIER1_JEV_QUESTIONS as unknown as Record<string, never>),
  ...(TIER1_JEV_IMAGE_QUESTIONS as unknown as Record<string, never>),
  ...(TIER1_JEV_TASTE_QUESTIONS as unknown as Record<string, never>),
  ...(variant.set ?? {}) as Record<string, never>
};

// ---- run ----
type ListingRun = {
  id: string; title: string; description: string; verdict: string | null;
  baseline?: BatteryScore; variant?: BatteryScore;
  baselineRaw?: JevRawBattery; variantRaw?: JevRawBattery;
  /** Review mode only — mapAnswers' composed output: the namespaces +
   * tasteSpine the verdict and catalog projection actually consume. */
  mapped?: Record<string, unknown>;
  error?: string;
};

/** The semantic payload of a battery run — what mapAnswers composes out of
 * the raw per-question answers. This is the surface a post-change review
 * must inspect: flags measure question health, THIS measures output truth. */
function mappedSubset(mapped: ReturnType<JevJudgeModelPort["mapAnswers"]>): Record<string, unknown> {
  return {
    itemType: mapped.catalog.itemType,
    friction: mapped.catalog.friction,
    conditionGrade: mapped.conditionGrade,
    confidence: mapped.confidence,
    evidenceSufficient: mapped.evidenceSufficient,
    ...(mapped.fulfillment && Object.keys(mapped.fulfillment).length > 0 ? { fulfillment: mapped.fulfillment } : {}),
    ...(mapped.audience && Object.keys(mapped.audience).length > 0 ? { audience: mapped.audience } : {}),
    ...(mapped.evidence ? { evidence: mapped.evidence } : {}),
    ...(mapped.presentation && Object.keys(mapped.presentation).length > 0 ? { presentation: mapped.presentation } : {}),
    ...(mapped.tasteSpine && Object.keys(mapped.tasteSpine).length > 0 ? { tasteSpine: mapped.tasteSpine } : {}),
    ...(mapped.imageTextMismatch ? { imageTextMismatch: true } : {}),
    concerns: [...mapped.scamSignals.map((s) => `scam:${s}`), ...mapped.hazardSignals.map((s) => `hazard:${s}`), ...mapped.junkSignals.map((s) => `junk:${s}`)]
  };
}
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
    if (reviewMode) {
      run.mapped = mappedSubset(port.mapAnswers(input as never, run.baselineRaw));
    } else {
      run.variantRaw = await port.runRawBattery({ ...input, questionVariants: { set: variant.set, drop: variant.drop, toImage: variant.toImage } });
      run.variant = scoreBattery(run.variantRaw);
    }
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

const lines: string[] = reviewMode ? [
  `# Production battery review — ${lane} lane`,
  ``,
  `generated ${new Date().toISOString()} · ${runs.length} listings · the SHIPPED battery, mapped output included`,
  ``,
  `## Score`,
  ``,
  `| metric | value |`,
  `|---|---|`,
  `| flagged answers | ${base.flagged} |`,
  `| flag rate | ${(base.flagRate * 100).toFixed(1)}% |`,
  `| gated-off dims | ${base.gatedOff} |`,
  `| answers measured | ${base.answers} |`,
  `| spend (µ$) | ${base.costMicros} |`,
  ``,
  `## Per-question flag tally`,
  ``,
  `| question | flag | n |`,
  `|---|---|---|`,
  ...[...new Map(runs.flatMap((r) => [...(r.baseline?.flagsByKey.entries() ?? [])])).entries()]
    .map(([key, flag]) => ({ key, flag, n: runs.filter((r) => r.baseline?.flagsByKey.get(key) === flag).length }))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
    .map((row) => `| ${row.key} | ${row.flag} | ${row.n} |`),
  ``,
  `## Mapped output — what decideJudgeVerdict + the projection consume`,
  ``,
  `Per listing: the namespaces mapAnswers composed from the raw answers. Read`,
  `these for TRUTH, not health — a decisive answer can still compose wrong.`,
  ``,
  ...runs.flatMap((run) => run.mapped ? [
    `### ${run.id} — ${run.title}`,
    ``,
    "```json",
    JSON.stringify(run.mapped, null, 1),
    "```",
    ``
  ] : [])
] : [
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
  `|---|---|---|---|`,
  ...[...keyDelta.entries()].sort((a, b) => (b[1].base - b[1].var) - (a[1].base - a[1].var) || a[0].localeCompare(b[0])).map(([key, d]) => `| ${key} | ${d.base} | ${d.var} | ${d.var - d.base} |`)
];
lines.push(``, `## Per-listing`, ``, reviewMode
  ? `| listing | verdict | flags | gated-off |`
  : `| listing | verdict | base flags | var flags | base gated-off | var gated-off |`,
  reviewMode ? `|---|---|---|---|` : `|---|---|---|---|---|---|`);
for (const run of runs) {
  lines.push(reviewMode
    ? `| ${run.title.slice(0, 50)} | ${run.verdict ?? "—"} | ${run.baseline?.flagged ?? "err"} | ${run.baseline?.gatedOff ?? "—"} |`
    : `| ${run.title.slice(0, 50)} | ${run.verdict ?? "—"} | ${run.baseline?.flagged ?? "err"} | ${run.variant?.flagged ?? "err"} | ${run.baseline?.gatedOff ?? "—"} | ${run.variant?.gatedOff ?? "—"} |`);
}
// flagged-answer detail for questions the variant TOUCHED (set/drop/toImage
// keys + their gated choices). In review mode EVERY question is the subject,
// and gates are checked against the production (baseline) answers.
const touched = reviewMode ? undefined : new Set([...Object.keys(variant.set ?? {}), ...(variant.drop ?? []), ...(variant.toImage ?? [])]);
if (touched) for (const [, gated] of GATE_PAIRS) if (touched.has(gated)) for (const [noul] of GATE_PAIRS.filter(([, g]) => touched.has(g))) touched.add(noul);
lines.push(``, reviewMode ? `## Flagged-answer detail` : `## Touched-question detail`, ``);
for (const run of runs) {
  const interesting = [...(run.baselineRaw ? collectFlaggedAnswers(run.baselineRaw) : []), ...(run.variantRaw ? collectFlaggedAnswers(run.variantRaw) : [])]
    .filter((f) => !touched || touched.has(f.key));
  const gateSide = run.variantRaw ?? run.baselineRaw;
  const variantGates = GATE_PAIRS.filter(([noul]) => !touched || touched.has(noul))
    .map(([noul, gated]) => ({ noul, gated, v: (gateSide?.answers?.[noul] ?? gateSide?.imageAnswers?.[noul]) as JevAnswer | undefined }))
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
  generatedAt: new Date().toISOString(), lane, mode: reviewMode ? "review" : "ab", variant: { name: variantName, file: variantsPath, ...variant },
  score: { baseline: base, variant: reviewMode ? undefined : vari },
  perQuestion: Object.fromEntries(keyDelta),
  runs: runs.map((r) => ({ id: r.id, title: r.title, verdict: r.verdict, baseline: r.baseline && { ...r.baseline, flagsByKey: Object.fromEntries(r.baseline.flagsByKey) }, variant: r.variant && { ...r.variant, flagsByKey: Object.fromEntries(r.variant.flagsByKey) }, ...(r.mapped ? { mapped: r.mapped } : {}), error: r.error }))
}, null, 1), "utf8");
await sql.end();

console.log(JSON.stringify({
  lane, mode: reviewMode ? "review" : "ab", variant: variantName, listings: runs.length,
  score: { baseline: { ...base, flagRate: +base.flagRate.toFixed(3) }, ...(reviewMode ? {} : { variant: { ...vari, flagRate: +vari.flagRate.toFixed(3) } }) },
  ...(reviewMode ? {} : { improved: vari.flagged < base.flagged || (vari.flagged === base.flagged && vari.gatedOff < base.gatedOff) }),
  out: [`${outBase}.md`, `${outBase}.json`]
}));
