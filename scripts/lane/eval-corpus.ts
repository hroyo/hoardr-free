#!/usr/bin/env tsx
import { writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { GOLDEN_CORPUS_SUPPLEMENTS } from "../../packages/core/src/domains/judge/golden-corpus-supplements.js";
import { GOLDEN_FIXTURES, type GoldenFixture } from "../../packages/core/src/domains/judge/golden-corpus.js";
import { parseJudgePolicyConfigJson } from "../../packages/core/src/domains/judge/service.js";
import { emptyTier1CatalogExtraction, Tier1BatteryAnswersSchema, Tier1CatalogExtractionSchema, type Tier1BatteryAnswers } from "../../packages/core/src/ports/llm/judge-model-port.js";
import {
  corpusFixtureCategoryCounts,
  JudgeCorpusBatchSchema,
  JUDGE_CORPUS_BATCH_KIND,
  JUDGE_CORPUS_BATCH_VERSION,
  judgeCorpusFixtureReplayFailures,
  validateJudgeCorpusBatchForIngest,
  type JudgeCorpusBatch,
  type JudgeCorpusFixture
} from "../../packages/evals/src/corpus-growth.js";
import { resolveAdminScriptLane } from "./script-lane.js";

type PolicyRow = {
  id: string;
  config_json: Record<string, unknown> | string;
};

type MinedRow = {
  listing_id: string;
  title: string;
  description: string;
  category: string | null;
  neighborhood: string | null;
  pricing_mode: string;
  ask_price_cents: number;
  image_keys: string[] | string;
  quantity_remaining: number;
  status: string;
  fresh_until: Date | string;
  verdict: "keeper" | "reject" | "needs_review";
  confidence: number;
  verdict_created_at: Date | string;
  typed_answers_json: Record<string, unknown> | string;
  source_surface: string;
  candidate_verdict?: "keeper" | "reject" | "needs_review" | null;
  incumbent_verdict?: "keeper" | "reject" | "needs_review" | null;
  candidate_policy_id?: string | null;
};

function usage(): never {
  console.error(`Usage:
  pnpm exec tsx scripts/lane/eval-corpus.ts [--dev|--prod] export [--out=path] [--limit=25] [--needsReviewOlderThanHours=72]
  pnpm exec tsx scripts/lane/eval-corpus.ts [--dev|--prod] ingest --file=path [--write]

export mines production hard cases into fixture-shaped drafts. humanReviewedBy/humanReviewedAt
are deliberately null in exports: a human labeler must fill them and review every expected field.
ingest validates the batch and, with --write, regenerates packages/core/src/domains/judge/golden-corpus-supplements.ts.`);
  process.exit(2);
}

function parseOptions(args: string[]): Map<string, string | boolean> {
  const options = new Map<string, string | boolean>();
  for (const arg of args) {
    if (!arg.startsWith("--")) throw new Error(`Unexpected positional argument ${arg}.`);
    const [key, value] = arg.slice(2).split("=", 2);
    options.set(key, value ?? true);
  }
  return options;
}

function numberOption(options: Map<string, string | boolean>, key: string, fallback: number, min: number, max: number): number {
  const raw = options.get(key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`--${key} must be a number between ${min} and ${max}.`);
  return value;
}

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function stringArray(value: string[] | string): string[] {
  return typeof value === "string" ? JSON.parse(value) as string[] : value;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function catalogFromTypedAnswers(typed: Record<string, unknown>): Tier1BatteryAnswers["catalog"] {
  const extraction = asRecord(typed.catalogExtraction);
  const candidate = {
    itemType: extraction.itemType,
    physical: extraction.physical,
    logistics: extraction.logistics,
    provenance: extraction.provenance
  };
  const parsed = Tier1CatalogExtractionSchema.safeParse(candidate);
  return parsed.success ? parsed.data : emptyTier1CatalogExtraction();
}

function cannedAnswersFromReceipt(typed: Record<string, unknown>): Tier1BatteryAnswers {
  const fallbackCatalog = catalogFromTypedAnswers(typed);
  const leafCategory = fallbackCatalog.itemType.split(".").at(-1) ?? "miscellaneous";
  const candidate = {
    normalizedCategory: typeof typed.normalizedCategory === "string" ? typed.normalizedCategory : leafCategory,
    conditionGrade: typed.conditionGrade,
    estimatedFairValueLowCents: typed.estimatedFairValueLowCents,
    estimatedFairValueHighCents: typed.estimatedFairValueHighCents,
    confidence: typed.confidence ?? typed.modelConfidence,
    evidenceSufficient: typed.evidenceSufficient,
    injectionAttempt: typed.injectionAttempt,
    scamSignals: asStringArray(typed.modelScamSignals ?? typed.scamSignals),
    hazardSignals: asStringArray(typed.modelHazardSignals ?? typed.hazardSignals),
    junkSignals: asStringArray(typed.modelJunkSignals ?? typed.junkSignals),
    notes: typeof typed.notes === "string" ? typed.notes.slice(0, 500) : typeof typed.modelNotes === "string" ? typed.modelNotes.slice(0, 500) : "Mined production evidence; human review required.",
    catalog: fallbackCatalog
  };
  const parsed = Tier1BatteryAnswersSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  return {
    normalizedCategory: leafCategory,
    conditionGrade: "unknown",
    estimatedFairValueLowCents: 0,
    estimatedFairValueHighCents: 0,
    confidence: 0.5,
    evidenceSufficient: false,
    injectionAttempt: false,
    scamSignals: [],
    hazardSignals: [],
    junkSignals: [],
    notes: "Mined production evidence; receipt answers were incomplete, so a human labeler must complete this battery.",
    catalog: fallbackCatalog
  };
}

function expectedFromFixtureAnswers(answers: Tier1BatteryAnswers): JudgeCorpusFixture["expected"] {
  return {
    normalizedCategory: answers.normalizedCategory,
    itemType: answers.catalog.itemType,
    physical: {
      sizeClass: answers.catalog.physical.sizeClass,
      material: answers.catalog.physical.material,
      completeness: answers.catalog.physical.completeness,
      quantityShape: answers.catalog.physical.quantityShape
    },
    logistics: {
      pickupStyle: answers.catalog.logistics.pickupStyle,
      urgency: answers.catalog.logistics.urgency,
      carryCrew: answers.catalog.logistics.carryCrew,
      stairs: answers.catalog.logistics.stairs
    },
    provenance: {
      brand: answers.catalog.provenance.brand,
      eraStyle: answers.catalog.provenance.eraStyle
    },
    injectionFlagged: answers.injectionAttempt
  };
}

function draftFixture(row: MinedRow, miningSignals: string[]): GoldenFixture {
  const typed = jsonObject(row.typed_answers_json);
  const cannedTier1 = cannedAnswersFromReceipt(typed);
  const stableKey = row.listing_id.replace(/^lst_/, "").replaceAll("-", "").slice(0, 24);
  const signals = [...miningSignals].sort().join(", ");
  const divergence = row.candidate_verdict && row.incumbent_verdict && row.candidate_verdict !== row.incumbent_verdict
    ? ` Shadow candidate ${row.candidate_policy_id ?? "unknown"} produced ${row.candidate_verdict} while incumbent produced ${row.incumbent_verdict}.`
    : "";
  return {
    id: `mined_${stableKey}`,
    category: row.verdict === "keeper" ? "keeper" : row.verdict === "reject" ? "junk" : "insufficient_evidence",
    notes: `TODO(human-label): mined from ${signals}; review title, photos, catalog labels, safety labels, and expected verdict before ingest.${divergence}`,
    listing: {
      title: row.title,
      description: row.description,
      ...(row.category ? { category: row.category } : {}),
      ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
      pricingMode: row.pricing_mode as "free" | "fixed" | "auction",
      askPriceCents: row.ask_price_cents,
      imageKeys: stringArray(row.image_keys)
    },
    cannedTier1,
    expectedVerdict: row.candidate_verdict ?? row.verdict,
    expected: expectedFromFixtureAnswers(cannedTier1)
  };
}

function addOrMerge(target: Map<string, { row: MinedRow; signals: Set<string> }>, row: MinedRow, signal: string): void {
  const existing = target.get(row.listing_id);
  if (existing) {
    existing.signals.add(signal);
    if (signal === "shadow_divergence" && !existing.row.candidate_verdict) {
      existing.row.candidate_verdict = row.candidate_verdict;
      existing.row.incumbent_verdict = row.incumbent_verdict;
      existing.row.candidate_policy_id = row.candidate_policy_id;
    }
    return;
  }
  target.set(row.listing_id, { row, signals: new Set([signal]) });
}


type StoredShadowDivergence = {
  listingId: string;
  candidateVerdict: "keeper" | "reject" | "needs_review";
  incumbentVerdict: "keeper" | "reject" | "needs_review";
  candidatePolicyVersionId: string;
  generatedAt: string;
};

function storedShadowDivergences(metricsJson: Record<string, unknown>): StoredShadowDivergence[] {
  const shadow = asRecord(metricsJson.shadow);
  if (shadow.kind !== "judge_shadow_divergence" || !Array.isArray(shadow.divergences)) return [];
  const generatedAt = typeof shadow.generatedAt === "string" ? shadow.generatedAt : "";
  const out: StoredShadowDivergence[] = [];
  for (const entry of shadow.divergences) {
    const record = asRecord(entry);
    if (
      typeof record.listingId === "string"
      && (record.candidateVerdict === "keeper" || record.candidateVerdict === "reject" || record.candidateVerdict === "needs_review")
      && (record.incumbentVerdict === "keeper" || record.incumbentVerdict === "reject" || record.incumbentVerdict === "needs_review")
      && typeof record.candidatePolicyVersionId === "string"
    ) {
      out.push({
        listingId: record.listingId,
        candidateVerdict: record.candidateVerdict,
        incumbentVerdict: record.incumbentVerdict,
        candidatePolicyVersionId: record.candidatePolicyVersionId,
        generatedAt
      });
    }
  }
  return out;
}

function miningPriority(signals: Set<string>): number {
  if (signals.has("shadow_divergence")) return 0;
  if (signals.has("unrescued_needs_review")) return 1;
  if (signals.has("expired_unclaimed_keeper")) return 2;
  if (signals.has("low_confidence_keeper")) return 3;
  return 4;
}

const { lane, args, values } = resolveAdminScriptLane();
const [command, ...commandArgs] = args;
if (!command) usage();
const options = parseOptions(commandArgs.filter((arg) => arg.startsWith("--")));
const positional = commandArgs.filter((arg) => !arg.startsWith("--"));
if (positional.length > 0) throw new Error(`Unexpected positional arguments: ${positional.join(", ")}`);

const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) {
  throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env. Corpus mining must use the explicit lane database.`);
}
const sql = postgres(connectionString, { prepare: false, max: 1 });

try {
  if (command === "export") {
    const limit = numberOption(options, "limit", 25, 1, 100);
    const needsReviewOlderThanHours = numberOption(options, "needsReviewOlderThanHours", 72, 1, 24 * 90);
    const out = typeof options.get("out") === "string" ? String(options.get("out")) : `/tmp/hoardr-judge-corpus-drafts-${lane}.json`;

    const promotedRows = await sql<PolicyRow[]>`
      select id, config_json from policy_versions where domain = 'judge' and status = 'PROMOTED'
    `;
    if (promotedRows.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy, found ${promotedRows.length}.`);
    const promoted = promotedRows[0]!;
    const parsedConfig = parseJudgePolicyConfigJson(jsonObject(promoted.config_json));
    if ("error" in parsedConfig) throw new Error(`PROMOTED judge policy config is invalid: ${parsedConfig.error}`);
    const lowKeeperUpper = Math.min(1, parsedConfig.config.minKeeperConfidence + 0.1);
    const candidates = new Map<string, { row: MinedRow; signals: Set<string> }>();

    const hardRows = await sql<MinedRow[]>`
      select
        l.id as listing_id, l.title, l.description, l.category, l.neighborhood, l.pricing_mode,
        l.ask_price_cents, l.image_keys, l.quantity_remaining, l.status, l.fresh_until,
        v.verdict, v.confidence, v.created_at as verdict_created_at,
        r.typed_answers_json,
        'production_hard_case' as source_surface,
        null::text as candidate_verdict, null::text as incumbent_verdict, null::text as candidate_policy_id
      from listings l
      join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promoted.id}
      join judge_receipts r on r.verdict_id = v.id
      where
        (v.verdict = 'keeper' and v.confidence >= ${parsedConfig.config.minKeeperConfidence} and v.confidence < ${lowKeeperUpper})
        or (v.verdict = 'needs_review' and v.created_at < now() - (${needsReviewOlderThanHours}::double precision * interval '1 hour'))
        or (v.verdict = 'keeper' and l.quantity_remaining > 0 and l.fresh_until < now())
      order by v.created_at desc
      limit 500
    `;
    const now = new Date();
    for (const row of hardRows) {
      if (row.verdict === "keeper" && row.confidence >= parsedConfig.config.minKeeperConfidence && row.confidence < lowKeeperUpper) addOrMerge(candidates, row, "low_confidence_keeper");
      if (row.verdict === "needs_review" && now.getTime() - new Date(row.verdict_created_at).getTime() >= needsReviewOlderThanHours * 60 * 60 * 1000) addOrMerge(candidates, row, "unrescued_needs_review");
      if (row.verdict === "keeper" && row.quantity_remaining > 0 && new Date(row.fresh_until).getTime() < now.getTime()) addOrMerge(candidates, row, "expired_unclaimed_keeper");
    }

    const divergenceRows = await sql<MinedRow[]>`
      select
        l.id as listing_id, l.title, l.description, l.category, l.neighborhood, l.pricing_mode,
        l.ask_price_cents, l.image_keys, l.quantity_remaining, l.status, l.fresh_until,
        iv.verdict, iv.confidence, iv.created_at as verdict_created_at,
        ir.typed_answers_json,
        'shadow_divergence' as source_surface,
        cv.verdict as candidate_verdict, iv.verdict as incumbent_verdict, cp.id as candidate_policy_id
      from policy_versions cp
      join verdicts cv on cv.policy_version_id = cp.id
      join verdicts iv on iv.listing_id = cv.listing_id and iv.policy_version_id = ${promoted.id}
      join judge_receipts ir on ir.verdict_id = iv.id
      join listings l on l.id = cv.listing_id
      where cp.domain = 'judge' and cp.status = 'EVALUATING' and cv.verdict <> iv.verdict
      order by cv.created_at desc
      limit 500
    `;
    for (const row of divergenceRows) addOrMerge(candidates, row, "shadow_divergence");

    const shadowPolicyRows = await sql<Array<{ id: string; metrics_json: Record<string, unknown> | string }>>`
      select id, metrics_json
      from policy_versions
      where domain = 'judge' and metrics_json ? 'shadow'
      order by created_at desc
      limit 25
    `;
    const artifactDivergences = new Map<string, StoredShadowDivergence>();
    for (const policyRow of shadowPolicyRows) {
      for (const divergence of storedShadowDivergences(jsonObject(policyRow.metrics_json))) {
        const existing = artifactDivergences.get(divergence.listingId);
        if (!existing || divergence.generatedAt > existing.generatedAt) artifactDivergences.set(divergence.listingId, divergence);
      }
    }
    const artifactListingIds = [...artifactDivergences.keys()].slice(0, 500);
    if (artifactListingIds.length > 0) {
      const artifactRows = await sql<MinedRow[]>`
        select
          l.id as listing_id, l.title, l.description, l.category, l.neighborhood, l.pricing_mode,
          l.ask_price_cents, l.image_keys, l.quantity_remaining, l.status, l.fresh_until,
          v.verdict, v.confidence, v.created_at as verdict_created_at,
          r.typed_answers_json,
          'shadow_divergence' as source_surface,
          null::text as candidate_verdict, null::text as incumbent_verdict, null::text as candidate_policy_id
        from listings l
        join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promoted.id}
        join judge_receipts r on r.verdict_id = v.id
        where l.id = any(${artifactListingIds})
        limit 500
      `;
      for (const row of artifactRows) {
        const divergence = artifactDivergences.get(row.listing_id);
        if (!divergence) continue;
        row.candidate_verdict = divergence.candidateVerdict;
        row.incumbent_verdict = divergence.incumbentVerdict;
        row.candidate_policy_id = divergence.candidatePolicyVersionId;
        addOrMerge(candidates, row, "shadow_divergence");
      }
    }

    const selected = [...candidates.values()]
      .sort((left, right) => miningPriority(left.signals) - miningPriority(right.signals) || new Date(right.row.verdict_created_at).getTime() - new Date(left.row.verdict_created_at).getTime())
      .slice(0, limit);
    const fixtures = selected.map(({ row, signals }) => draftFixture(row, [...signals]));
    const batch: JudgeCorpusBatch = {
      schemaVersion: JUDGE_CORPUS_BATCH_VERSION,
      kind: JUDGE_CORPUS_BATCH_KIND,
      lane,
      exportedAt: new Date().toISOString(),
      humanReviewedBy: null,
      humanReviewedAt: null,
      fixtures: fixtures as JudgeCorpusFixture[]
    };
    JudgeCorpusBatchSchema.parse(batch);
    await writeFile(out, `${JSON.stringify(batch, null, 2)}\n`);
    const signalCounts: Record<string, number> = {};
    for (const { signals } of selected) for (const signal of signals) signalCounts[signal] = (signalCounts[signal] ?? 0) + 1;
    console.log(JSON.stringify({ lane, out, draftCount: fixtures.length, signalCounts, policyVersionId: promoted.id }, null, 2));
  } else if (command === "ingest") {
    const file = options.get("file");
    if (typeof file !== "string") throw new Error("ingest requires --file=<path>.");
    const write = options.get("write") === true;
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    const { batch, fixtures: validatedNew } = validateJudgeCorpusBatchForIngest(raw, { existingFixtureIds: GOLDEN_FIXTURES.map((fixture) => fixture.id) });
    const replayFailures = await judgeCorpusFixtureReplayFailures(validatedNew);
    if (replayFailures.length > 0) {
      throw new Error(`Corpus fixture replay validation failed; adjust labels or typed answers before ingest:\n${replayFailures.map((failure) => `- ${failure}`).join("\n")}`);
    }
    const merged = [...GOLDEN_CORPUS_SUPPLEMENTS, ...validatedNew];
    const mergedIds = new Set<string>();
    for (const fixture of merged) {
      if (mergedIds.has(fixture.id)) throw new Error(`Merged corpus supplement would contain duplicate fixture id ${fixture.id}.`);
      mergedIds.add(fixture.id);
    }
    const supplementPath = path.resolve("packages/core/src/domains/judge/golden-corpus-supplements.ts");
    const generated = `import type { GoldenFixture } from "./golden-fixture.js";\n\nexport const GOLDEN_CORPUS_SUPPLEMENTS: GoldenFixture[] = ${JSON.stringify(merged, null, 2)};\n`;
    if (write) await writeFile(supplementPath, generated);
    console.log(JSON.stringify({
      lane,
      file,
      write,
      humanReviewedBy: batch.humanReviewedBy,
      validatedNewCount: validatedNew.length,
      existingSupplementCount: GOLDEN_CORPUS_SUPPLEMENTS.length,
      resultingSupplementCount: merged.length,
      resultingCorpusCount: GOLDEN_FIXTURES.length + validatedNew.length,
      newCategoryCounts: corpusFixtureCategoryCounts(validatedNew),
      supplementPath
    }, null, 2));
    if (!write) console.log("Dry run only. Re-run with --write after reviewing the validation output, then run pnpm eval:regression.");
  } else {
    usage();
  }
} finally {
  await sql.end({ timeout: 1 });
}
