#!/usr/bin/env tsx
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import postgres from "postgres";
import { decideJudgeVerdict, deriveFrictionSignals, evaluatePreFilterGates, deterministicTypedAnswers, JudgePolicyConfigJsonSchema, mergeTier1Answers, projectCatalogExtraction, verdictFacets, type JudgePolicyConfig, type DeterministicGate } from "../../packages/core/src/domains/judge/service.js";
import { buildListingState, listingStateForPrompt } from "../../packages/core/src/domains/judge/listing-state.js";
import { redactPii } from "../../packages/core/src/domains/supply/pii.js";
import { JevJudgeModelPort, IMAGE_DELEGATED_SPINE_KEYS, TIER1_JEV_IMAGE_QUESTIONS, TIER1_JEV_QUESTIONS, TIER1_JEV_TASTE_QUESTIONS, type JevAnswer, type JevRawBattery } from "../../packages/core/src/ports/llm/jev-judge-model.js";
import { CatalogCanonicalCategorySchema } from "../../packages/contracts/src/domains/catalog.js";
import { produceLayerBClaims, reproduceLayerBClaims, type LayerBFlaggedClaim } from "../../packages/core/src/ports/llm/listing-producer.js";
import { questionFlagKind } from "../evals/question-flags.js";
import type { Tier1BatteryAnswers, Tier1BatteryInput } from "../../packages/core/src/ports/llm/judge-model-port.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, env, args } = resolveAdminScriptLane();
const root = process.cwd();

function numberArg(name: string, fallback: number, min: number, max: number): number {
  const prefix = `--${name}=`;
  const raw = args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  const value = Number(raw ?? fallback);
  if (!Number.isFinite(value)) throw new Error(`--${name} must be a finite number.`);
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function stringArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function configuredWebBaseUrl(): string | undefined {
  const explicit = stringArg("web-base-url");
  if (explicit) return explicit.replace(/\/+$/, "");
  const candidates = [
    values.NEXT_PUBLIC_WEB_APP_URL,
    ...(values.WEB_APP_ORIGINS ?? "").split(",")
  ].map((value) => value?.trim()).filter((value): value is string => Boolean(value));
  return candidates.find((value) => value.startsWith("https://"))?.replace(/\/+$/, "");
}

const limit = numberArg("limit", 18, 1, 1000);
const perCategory = numberArg("per-category", 2, 1, 8);
const expiresInSeconds = numberArg("photo-url-seconds", 60 * 60 * 24, 300, 60 * 60 * 24 * 7);
const categoryFilter = stringArg("category");
const verdictFilter = stringArg("verdict");
const deterministicMode = args.includes("--deterministic");
const batteryMode = args.includes("--battery");
const anatomyMode = args.includes("--anatomy");
const outFile = stringArg("out") ?? join("artifacts", deterministicMode ? `deterministic-review-${lane}.html` : anatomyMode ? `anatomy-review-${lane}.html` : batteryMode ? `tier1-review-${lane}.html` : `catalog-review-${lane}.html`);

const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
for (const key of ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) {
  if (!values[key] || values[key]?.includes("replace-")) throw new Error(`${key} is required in env/${lane}.env to sign review photo URLs.`);
}

type JsonValue = unknown;

type ReviewRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  neighborhood: string | null;
  source_category: string | null;
  canonical_category: string | null;
  subcategory: string | null;
  attrs: JsonValue;
  catalog_projection: JsonValue;
  attributes_json: JsonValue;
  last_seen_at: Date | string;
  updated_at: Date | string;
  cluster_id: string;
  source_id: string;
  source_kind: string | null;
  pricing_mode: string;
  ask_price_cents: number;
  latitude: number | null;
  longitude: number | null;
  image_keys: JsonValue;
  fresh_until: Date | string;
  created_at: Date | string;
  verdict: string | null;
  confidence: number | null;
  condition_grade: string | null;
  worth_explanation: string | null;
  model_cost_micros: number | null;
  verdict_created_at: Date | string | null;
  veto_reasons: JsonValue;
  evidence_refs: JsonValue;
  typed_answers_json: JsonValue;
  deterministic_checks_json: JsonValue;
  structured_attributes_json: JsonValue;
};

type PhotoRow = {
  listing_id: string;
  id: string;
  position: number;
  dominant_hex: string | null;
  variants_json: JsonValue;
};

type PhotoView = { url: string; label: string; dominantHex?: string };

function jsonObject(value: JsonValue | undefined): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return value as Record<string, unknown>;
}

function jsonArray(value: JsonValue | undefined): unknown[] {
  if (!value) return [];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function iso(value: Date | string | null | undefined): string {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function money(cents: number | null): string {
  if (cents === null || cents === undefined) return "—";
  return `$${Math.round(cents / 100)}`;
}

function compact(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

type DeterministicReplay = {
  outcome: "reject" | "hold" | "pass";
  gates: DeterministicGate[];
  fired: DeterministicGate[];
};

function rowToListing(row: ReviewRow) {
  return {
    id: row.id,
    clusterId: row.cluster_id,
    sourceId: row.source_id,
    title: row.title,
    description: row.description ?? "",
    ...(row.source_category ? { category: row.source_category } : {}),
    pricingMode: (row.pricing_mode ?? "free") as "free",
    askPriceCents: row.ask_price_cents ?? 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: row.status as never,
    ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
    ...(row.latitude !== null && row.latitude !== undefined ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null && row.longitude !== undefined ? { longitude: row.longitude } : {}),
    imageKeys: jsonArray(row.image_keys).filter((key): key is string => typeof key === "string"),
    attributesJson: jsonObject(row.attributes_json),
    lastSeenAt: iso(row.last_seen_at),
    freshUntil: iso(row.fresh_until),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function replayDeterministicOnly(row: ReviewRow, config: JudgePolicyConfig): DeterministicReplay {
  const listing = rowToListing(row);
  const answers = deterministicTypedAnswers(listing as never);
  // The gate evaluator IS the pre-filter: its outcome and gate rows are
  // rendered verbatim — no verdict mapping, no interpretation layer.
  return evaluatePreFilterGates(answers, config);
}

type CheckRow = { key: string; passed: boolean; detail: string };

type BatteryView = {
  status: string;
  usage: Record<string, unknown>;
  answers: Record<string, unknown>;
  checks: CheckRow[];
  modelGates: CheckRow[];
  degradationError?: string;
};

function batteryView(row: ReviewRow): BatteryView {
  const answers = jsonObject(row.typed_answers_json);
  const checks = jsonArray(row.deterministic_checks_json).map((entry) => {
    const check = jsonObject(entry as Record<string, unknown>);
    return { key: String(check.key ?? "?"), passed: check.passed === true, detail: String(check.detail ?? "") };
  });
  return {
    status: String(answers.tier1Status ?? "not_attempted"),
    usage: jsonObject(answers.modelUsage as Record<string, unknown>),
    answers,
    checks,
    // Post-model gates are the hold-consequence layer the battery feeds into;
    // they share the receipt's check list with the pre-filter gates.
    modelGates: checks.filter((check) => isDecisionGate(check.key)),
    ...(typeof answers.degradationError === "string" ? { degradationError: answers.degradationError } : {})
  };
}

/** Fresh pipeline state for one listing — the whole chain re-run in the
 * worksheet: tier-0 gates → Jev battery (raw, per-question) → merge → verdict.
 * Battery runs only where the real pipeline would call it (gates pass). */
type LivePipeline = {
  gates: DeterministicGate[];
  outcome: "reject" | "hold" | "pass";
  batterySkippedReason?: string;
  battery?: JevRawBattery;
  batteryError?: string;
  mapped?: Tier1BatteryAnswers;
  merged?: ReturnType<typeof mergeTier1Answers>;
  listingState?: Record<string, unknown>;
  layerB?: {
    skippedReason?: string;
    producerModel?: string;
    visualSummary?: string;
    vibeTags?: string[];
    unverifiedVibeTags?: string[];
    claimsVerified?: string[];
    claimsDropped?: Array<{ claim: string; probability?: number }>;
    claimsRefused?: string[];
    claimsReproduced?: string[];
    claimsProducedCount?: number;
    costMicros?: number;
    producedRaw?: unknown;
  };
  frictionSignals?: Record<string, string>;
  /** Fresh catalog projection — the exact object writeCatalogProjection
   * would land in listings.attrs: extraction attrs + battery facets merged. */
  projection?: ReturnType<typeof projectCatalogExtraction>;
  projectionFacets?: ReturnType<typeof verdictFacets>;
  projectionError?: string;
  verdict?: { verdict: string; confidence: number; checks: CheckRow[]; explanation: string; vetoReasons: string[] };
};

function modelVariantKeys(photoRows: PhotoRow[] | undefined): string[] {
  return (photoRows ?? []).flatMap((row) => {
    const model = jsonObject(row.variants_json)["model"];
    if (typeof model !== "object" || model === null) return [];
    const { key, width, height } = model as Record<string, unknown>;
    // The decision model rejects degenerate shapes — skip them up front.
    // 280px is the provider floor (images.md): smaller variants 400 the batch.
    return typeof key === "string" && key.length > 0 && Number(width) >= 280 && Number(height) >= 280 ? [key] : [];
  }).slice(0, 4);
}

async function runLivePipeline(row: ReviewRow, config: JudgePolicyConfig, port: JevJudgeModelPort, modelImages: { bytes: Uint8Array; mediaType: string }[] | undefined): Promise<LivePipeline> {
  const listing = rowToListing(row);
  const deterministic = deterministicTypedAnswers(listing as never);
  const { gates, outcome } = evaluatePreFilterGates(deterministic, config);
  const live: LivePipeline = { gates, outcome };
  if (outcome !== "pass") {
    live.batterySkippedReason = outcome === "reject"
      ? "pre-filter veto — the battery is never called"
      : "pre-filter hold — model cannot overturn thin evidence";
    return live;
  }
  const listingState = listingStateForPrompt(buildListingState(listing as never, deterministic));
  const input: Tier1BatteryInput = {
    listingId: row.id,
    title: row.title,
    description: row.description ?? "",
    ...(row.source_category ? { category: row.source_category } : {}),
    ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
    pricingMode: "free",
    askPriceCents: row.ask_price_cents ?? 0,
    hasPhotoEvidence: deterministic.hasPhotoEvidence,
    photoCount: listing.imageKeys.length,
    listingState,
    ...(modelImages?.length ? { modelImages } : {})
  };
  live.listingState = listingState;
  try {
    const raw = await port.runRawBattery(input);
    const mapped = port.mapAnswers(input, raw);
    const merged = mergeTier1Answers(deterministic, mapped);
    const decision = decideJudgeVerdict(merged, config);
    live.battery = raw;
    live.mapped = mapped;
    live.merged = merged;
    live.verdict = {
      verdict: decision.verdict,
      confidence: decision.confidence,
      vetoReasons: decision.vetoReasons,
      explanation: decision.explanation,
      checks: decision.checks.map((check) => ({ key: check.key, passed: check.passed, detail: check.detail }))
    };
    live.frictionSignals = deriveFrictionSignals(merged, listing as never);
    // The attrs write path the verdict-consumption routes take — projected
    // fresh so the worksheet shows what would land in listings.attrs.
    live.projectionFacets = verdictFacets(merged as unknown as Record<string, unknown>);
    if (merged.catalogExtraction) {
      try {
        live.projection = projectCatalogExtraction({ extraction: merged.catalogExtraction, listing, facets: live.projectionFacets });
      } catch (error) {
        live.projectionError = error instanceof Error ? error.message.slice(0, 300) : String(error);
      }
    }
    // Layer-B cascade (rungs 0–2) — same conditions the service applies:
    // non-reject completed battery + pixels present.
    if (decision.verdict !== "reject" && modelImages?.length) {
      live.layerB = await runLayerBCascade(row, merged, listingState, modelImages, port);
    } else {
      live.layerB = { skippedReason: decision.verdict === "reject" ? "rejects get no producer spend" : "no model.jpg pixels — producer is vision-first" };
    }
  } catch (error) {
    live.batteryError = error instanceof Error ? error.message.slice(0, 300) : String(error);
  }
  return live;
}

/** Layer-B cascade for the anatomy — mirrors JudgeService.runLayerBProducer:
 * producer (rung 0) → Jev per-claim verification at the ≥0.7 support floor
 * (rung 1) → reasoner re-production of flagged claims (rung 2). */
async function runLayerBCascade(row: ReviewRow, merged: ReturnType<typeof mergeTier1Answers>, listingState: Record<string, unknown>, modelImages: { bytes: Uint8Array; mediaType: string }[], port: JevJudgeModelPort): Promise<NonNullable<LivePipeline["layerB"]>> {
  const produced = await produceLayerBClaims({
    images: modelImages,
    title: row.title,
    description: row.description ?? "",
    itemType: merged.catalogExtraction?.itemType,
    conditionGrade: merged.conditionGrade
  });
  if (!produced) return { skippedReason: "producer returned nothing (call failed or empty output)" };

  const CLAIM_SUPPORT_FLOOR = 0.7;
  const tagClaims = produced.claims.vibeTags.map((tag) => `the item's style or construction is accurately described as "${tag.replaceAll("_", " ")}"`);
  let verified: string[] = [];
  let dropped: Array<{ claim: string; probability?: number }> = [];
  let refused: string[] = [];
  let verifiedTags = produced.claims.vibeTags;
  let droppedTags: string[] = [];
  if (produced.claims.claims.length > 0 || tagClaims.length > 0) {
    try {
      const outcome = await port.verifyClaims({
        title: row.title,
        description: row.description ?? "",
        modelImages,
        listingState,
        claims: [...produced.claims.claims, ...tagClaims]
      });
      outcome.verifications.forEach((entry, index) => {
        const isTag = index >= produced.claims.claims.length;
        const tag = isTag ? produced.claims.vibeTags[index - produced.claims.claims.length]! : undefined;
        if (entry.refused || entry.probability === undefined) {
          if (tag) droppedTags.push(tag); else refused.push(entry.claim);
          return;
        }
        if (entry.probability >= CLAIM_SUPPORT_FLOOR) {
          if (!tag) verified.push(entry.claim);
          return;
        }
        if (tag) droppedTags.push(tag); else dropped.push({ claim: entry.claim, probability: entry.probability });
      });
      verifiedTags = verifiedTags.filter((tag) => !droppedTags.includes(tag));
    } catch (error) {
      dropped = produced.claims.claims.map((claim) => ({ claim }));
      droppedTags = produced.claims.vibeTags;
      verifiedTags = [];
      return {
        producerModel: produced.model,
        claimsProducedCount: produced.claims.claims.length,
        claimsDropped: dropped,
        skippedReason: `verification call failed — ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`
      };
    }
  }

  // Rung 2 — flagged claims go back to the producer with their Jev verdicts.
  const flagged: LayerBFlaggedClaim[] = [
    ...dropped.filter((entry): entry is { claim: string; probability: number } => entry.probability !== undefined).map((entry) => ({ claim: entry.claim, judgeVerdict: entry.probability })),
    ...refused.map((claim) => ({ claim, judgeVerdict: "refused" as const }))
  ];
  const re = flagged.length > 0 ? await reproduceLayerBClaims(
    { images: modelImages, title: row.title, description: row.description ?? "", itemType: merged.catalogExtraction?.itemType, conditionGrade: merged.conditionGrade },
    flagged
  ) : undefined;

  return {
    producerModel: produced.model,
    ...(produced.claims.visualSummary ? { visualSummary: produced.claims.visualSummary } : {}),
    vibeTags: verifiedTags,
    ...(droppedTags.length > 0 ? { unverifiedVibeTags: droppedTags } : {}),
    claimsVerified: verified,
    claimsDropped: dropped,
    ...(refused.length > 0 ? { claimsRefused: refused } : {}),
    ...(re?.claims.length ? { claimsReproduced: re.claims } : {}),
    claimsProducedCount: produced.claims.claims.length,
    costMicros: produced.costMicros + (re?.costMicros ?? 0)
  };
}

/** Question display groupings — same order TIER1_JEV_QUESTIONS declares them.
 * Any raw.answers key not listed here renders under "ungrouped" — a question
 * must never be asked of Jev but hidden from the anatomy. */
const QUESTION_GROUPS: Array<[string, string[]]> = [
  ["integrity & judgment", ["scam_or_commercial", "offers_live_animal", "requires_payment"]],
  ["signal nouls", ["scam_wire_transfer", "scam_shipping_or_delivery_fee"]],
  ["evidence & photo", ["item_identifiable", "material_identifiable", "photo_item_present", "photo_item_count", "photo_item_kind", "photo_item_condition", "photo_quality"]],
  ["catalog & extraction", ["item_kind", "size_class", "material", "quantity_shape", "weight_class", "item_condition"]],
  ["friction & livability", ["cleanability", "renovation_effort"]],
  ["taste spine — Layer-A measured dims", [
    "aesthetic_style",
    "craft_tier",
    "color_palette",
    "surface_finish",
    "silhouette",
    "room_context"
  ]],
  ["audience — who it's for", [
    "audience_infant_child", "audience_collector", "audience_professional",
    "audience_senior", "audience_teen", "audience_pet"
  ]],
  ["fulfillment — handoff & environment", [
    "item_outdoors",
    "handoff_curb_fcfs", "handoff_porch_held", "handoff_driveway_garage",
    "handoff_inside_entry", "handoff_public_meetup",
    "env_pets_evident", "env_smoke_or_odor", "env_outdoor_damp_stored", "env_clean_stated",
    "pitched_as_gift"
  ]],
  ["taste spine — friction terms", [
    "disassembles",
    "fragility",
    "setup_hidden_cost",
    "take_all_required"
  ]]
];
const GROUPED_QUESTIONS = new Set(QUESTION_GROUPS.flatMap(([, keys]) => keys));

/** All question metadata for instruction/type/level-label lookup — the
 * battery composes questions from several maps (spine, image, taste). */
const ALL_QUESTIONS: Record<string, unknown> = { ...TIER1_JEV_QUESTIONS, ...TIER1_JEV_IMAGE_QUESTIONS, ...TIER1_JEV_TASTE_QUESTIONS };

/** Tier-0 deterministic gate keys — the fixed pre-filter set. Every other
 * check key is a model-side decision gate; new gates (requires_payment,
 * live_animal) must render without a filter update. */
const PRE_GATE_KEYS = new Set(["prompt_injection", "is_supply", "photo_evidence", "location_known", "posted_recently"]);
const isDecisionGate = (key: string) => !PRE_GATE_KEYS.has(key);

function probBar(p: number, threshold: number, warnWhenAbove: boolean): string {
  const hit = warnWhenAbove ? p > threshold : p >= threshold;
  return `<span class="pbar${hit ? " hit" : ""}"><i style="width:${Math.round(p * 100)}%"></i></span>`;
}

/** Per-question health flag — the "is Jev actually answering this" signal.
 * Dead-zone nouls and flat distributions carry no information; flagged in the
 * worksheet so weak questions are visible at a glance. Kind logic is shared
 * with scripts/evals/question-health.ts. */
function questionFlag(answer: JevAnswer | undefined): string {
  const kind = questionFlagKind(answer);
  return kind ? `<span class="qflag${kind === "no conf" || kind === "no dist" ? " dim" : ""}">${escapeHtml(kind)}</span>` : "";
}

/** Run-level tally — question key → flag kind → listing ids. Delegated keys
 * count once per card (the answers/imageAnswers copy is the same object). */
const flagTally = new Map<string, Map<string, Set<string>>>();
function tallyFlags(listingId: string, raw: JevRawBattery): void {
  const seen = new Map<string, JevAnswer>(Object.entries(raw.answers));
  for (const [key, answer] of Object.entries(raw.imageAnswers ?? {})) seen.set(key, answer);
  for (const [key, answer] of Object.entries(raw.subcategoryAnswers ?? {})) seen.set(`subtype:${key}`, answer);
  for (const [key, answer] of seen) {
    const flag = questionFlagKind(answer);
    if (!flag) continue;
    const byFlag = flagTally.get(key) ?? new Map<string, Set<string>>();
    const ids = byFlag.get(flag) ?? new Set<string>();
    ids.add(listingId);
    byFlag.set(flag, ids);
    flagTally.set(key, byFlag);
  }
}
function flagSummaryHtml(): string {
  if (flagTally.size === 0) return "";
  const rows = [...flagTally.entries()].flatMap(([key, byFlag]) => [...byFlag.entries()].map(([flag, ids]) => ({ key, flag, count: ids.size, ids: [...ids].slice(0, 8) })));
  rows.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key) || a.flag.localeCompare(b.flag));
  return `<section class="detpanel"><h3><span class="stage-num">⚑</span> Question health — every flagged answer across the run</h3>
    <table class="flagtable"><thead><tr><th>question</th><th>flag</th><th>n</th><th>listings</th></tr></thead><tbody>
    ${rows.map((row) => `<tr><td><code>${escapeHtml(row.key)}</code></td><td>${escapeHtml(row.flag)}</td><td>${row.count}</td><td class="muted small">${row.ids.map((id) => escapeHtml(id.slice(4, 12))).join(" ")}</td></tr>`).join("")}
    </tbody></table></section>`;
}

function confLabel(answer: JevAnswer): string {
  return answer.confidence !== undefined ? ` <span class="qsub">conf ${answer.confidence.toFixed(2)}</span>` : "";
}

function questionRows(keys: string[], answers: Record<string, JevAnswer>, questions: Record<string, unknown> = TIER1_JEV_QUESTIONS): string {
  return keys.map((key) => {
    const question = (questions as Record<string, { type: string; instructions?: string; criteria?: unknown }>)[key];
    const answer = answers[key];
    const instruction = typeof question?.instructions === "string" ? question.instructions : "";
    const flag = questionFlag(answer);
    const qhead = `<div class="qrow${flag ? " flagged" : ""}"><div class="qhead"><code>${escapeHtml(key)}</code><span class="qtype">${escapeHtml(question?.type ?? "?")}</span>${flag}</div><div class="qsub">${escapeHtml(instruction)}</div>`;
    if (!answer) return `${qhead}<div class="qsub">no answer returned</div></div>`;
    if (answer.type === "refusal") return `${qhead}<div class="qans"><strong>declined — model refused this question</strong></div></div>`;
    if ((answer.type as string) === "box") {
      const b = (answer as unknown as { box: { top: number; bottom: number; left: number; right: number } }).box;
      return `${qhead}<div class="qans"><strong>box</strong> <span class="qsub">top ${b.top.toFixed(2)} · bottom ${b.bottom.toFixed(2)} · left ${b.left.toFixed(2)} · right ${b.right.toFixed(2)}${answer.confidence !== undefined ? ` · conf ${answer.confidence.toFixed(2)}` : ""}</span></div></div>`;
    }
    if (answer.type === "boolean") {
      const p = answer.probability;
      const fired = p > 0.5;
      return `${qhead}<div class="qans"><span class="prob">${p.toFixed(2)}</span>${probBar(p, 0.5, true)}<span class="qverdict">${fired ? "fires" : "clear"}</span>${confLabel(answer)}</div></div>`;
    }
    if (answer.type === "choice") {
      const dist = answer.probabilities
        ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1])
          .map(([option, p]) => `<div class="opt"><span class="prob">${p.toFixed(2)}</span>${probBar(p, 0.5, false)}<span${option === answer.choice ? ' class="qpick"' : ""}>${escapeHtml(option)}</span></div>`).join("")
        : `<div class="opt"><span class="qsub">no distribution returned</span></div>`;
      return `${qhead}<div class="qans"><strong>${escapeHtml(answer.choice)}</strong>${confLabel(answer)}</div><div class="qdist">${dist}</div></div>`;
    }
    const criteriaLevels = Array.isArray(question?.criteria) ? question.criteria as unknown[] : undefined;
    const levels = answer.probabilities
      ? Object.entries(answer.probabilities).sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([level, p]) => `<div class="opt"><span class="prob">${p.toFixed(2)}</span>${probBar(p, 0.5, false)}<span>${criteriaLevels?.[Number(level)] !== undefined ? escapeHtml(String(criteriaLevels[Number(level)]).split("—")[0]!.trim().slice(0, 42)) : `level ${escapeHtml(level)}`}</span></div>`).join("")
      : "";
    const range = criteriaLevels ? `0–${criteriaLevels.length - 1}` : "?";
    return `${qhead}<div class="qans"><strong>score ${answer.score.toFixed(1)} (${range})</strong>${confLabel(answer)}</div>${levels ? `<div class="qdist">${levels}</div>` : ""}</div>`;
  }).join("");
}

function chooseBatteryRows(rows: ReviewRow[]): ReviewRow[] {
  // The point of this worksheet is what the model answered. Most slots go to
  // completed battery calls (verdict-balanced); the remainder samples the
  // degraded/skipped statuses so the non-happy paths stay visible.
  const statusOf = (row: ReviewRow) => String(jsonObject(row.typed_answers_json).tier1Status ?? "not_attempted");
  const completed = rows.filter((row) => statusOf(row) === "completed");
  const other = rows.filter((row) => statusOf(row) !== "completed");
  const completedTarget = Math.max(limit - Math.min(other.length, Math.ceil(limit / 4)), 0);

  const chosen: ReviewRow[] = [];
  const chosenIds = new Set<string>();
  const counts = new Map<string, number>();
  const verdictOrder = ["reject", "needs_review", "keeper"];
  const groups = new Map<string, ReviewRow[]>();
  for (const row of completed) {
    const verdict = row.verdict ?? "unjudged";
    const group = groups.get(verdict) ?? [];
    group.push(row);
    groups.set(verdict, group);
  }
  for (; ;) {
    if (chosen.length >= completedTarget) break;
    let added = false;
    for (const verdict of verdictOrder) {
      const row = (groups.get(verdict) ?? []).find((candidate) => {
        if (chosenIds.has(candidate.id)) return false;
        return (counts.get(candidate.canonical_category ?? "uncategorized") ?? 0) < perCategory;
      });
      if (!row) continue;
      const category = row.canonical_category ?? "uncategorized";
      counts.set(category, (counts.get(category) ?? 0) + 1);
      chosen.push(row);
      chosenIds.add(row.id);
      added = true;
      if (chosen.length >= completedTarget) break;
    }
    if (!added) break;
  }
  // Non-completed statuses get their share first; completed rows backfill.
  for (const row of [...other, ...completed]) {
    if (chosen.length >= limit) break;
    if (!chosenIds.has(row.id)) {
      chosen.push(row);
      chosenIds.add(row.id);
    }
  }
  return chosen;
}

function chooseAnatomyRows(rows: ReviewRow[]): ReviewRow[] {
  // Round-robin pipeline-depth × verdict combos so the worksheet covers the
  // full anatomy — vetoed at the gate, battery-completed keepers, holds, and
  // degraded paths — not only the listings that reached the model.
  const combo = (row: ReviewRow) => `${row.verdict ?? "unjudged"}:${String(jsonObject(row.typed_answers_json).tier1Status ?? "unknown")}`;
  const groups = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const key = combo(row);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  // Deepest pipeline paths first (battery ran), early vetoes next, stragglers last.
  const keys = [...groups.keys()].sort((a, b) => {
    const rank = (key: string) => key.includes(":completed") ? 0 : key.includes(":skipped_veto") ? 1 : 2;
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  const chosen: ReviewRow[] = [];
  const chosenIds = new Set<string>();
  for (; ;) {
    if (chosen.length >= limit) return chosen;
    let added = false;
    for (const key of keys) {
      const row = (groups.get(key) ?? []).find((candidate) => !chosenIds.has(candidate.id));
      if (!row) continue;
      chosen.push(row);
      chosenIds.add(row.id);
      added = true;
      if (chosen.length >= limit) return chosen;
    }
    if (!added) return chosen;
  }
}

function chooseDeterministicRows(rows: ReviewRow[], replay: Map<string, DeterministicReplay>): ReviewRow[] {
  // Audit both directions: what the gates stop (vetoes first, then thin
  // evidence) and what they pass (false negatives live there). Half the
  // sample goes to stopped listings, the rest to passed ones.
  const rank = (row: ReviewRow) => {
    const outcome = replay.get(row.id)?.outcome;
    return outcome === "reject" ? 0 : outcome === "hold" ? 1 : 2;
  };
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b));
  const stopped = sorted.filter((row) => rank(row) < 2);
  const passed = sorted.filter((row) => rank(row) === 2);
  return [...stopped.slice(0, Math.ceil(limit / 2)), ...passed.slice(0, limit - Math.ceil(limit / 2))].slice(0, limit);
}

function chooseBalancedRows(rows: ReviewRow[]): ReviewRow[] {
  const chosen: ReviewRow[] = [];
  const chosenIds = new Set<string>();
  const counts = new Map<string, number>();
  const verdictOrder = ["reject", "needs_review", "keeper", "unjudged"];
  const groups = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const verdict = row.verdict ?? "unjudged";
    const group = groups.get(verdict) ?? [];
    group.push(row);
    groups.set(verdict, group);
  }

  // Round-robin verdict classes first. False rejects and false keepers have
  // opposite costs, so a useful review worksheet must not become a keeper-only
  // sample merely because keepers are the rows most recently touched.
  for (; ;) {
    if (chosen.length >= limit) return chosen;
    let added = false;
    for (const verdict of verdictOrder) {
      const group = groups.get(verdict) ?? [];
      const row = group.find((candidate) => {
        if (chosenIds.has(candidate.id)) return false;
        const category = candidate.canonical_category ?? "uncategorized";
        return (counts.get(category) ?? 0) < perCategory;
      });
      if (!row) continue;
      const category = row.canonical_category ?? "uncategorized";
      counts.set(category, (counts.get(category) ?? 0) + 1);
      chosen.push(row);
      chosenIds.add(row.id);
      added = true;
      if (chosen.length >= limit) return chosen;
    }
    if (!added) break;
  }

  for (const row of rows) {
    if (chosen.length >= limit) break;
    if (chosenIds.has(row.id)) continue;
    chosen.push(row);
    chosenIds.add(row.id);
  }
  return chosen;
}

function sourceUrl(attributes: Record<string, unknown>): string | undefined {
  for (const key of ["sourceUrl", "source_url", "url"]) {
    const value = attributes[key];
    if (typeof value === "string" && /^https?:\/\//.test(value)) return value;
  }
  return undefined;
}

function sourceName(attributes: Record<string, unknown>): string {
  const value = attributes.sourceName ?? attributes.sourceKind;
  return typeof value === "string" ? value : "source";
}

function photoVariant(variants: Record<string, unknown>): { key: string; label: string } | undefined {
  for (const label of ["card", "full", "thumb"]) {
    const variant = variants[label];
    if (!variant || typeof variant !== "object" || Array.isArray(variant)) continue;
    const key = (variant as Record<string, unknown>).key;
    if (typeof key === "string" && key.length > 0) return { key, label };
  }
  return undefined;
}

/** Which channel can populate each extraction field — the mapped-answers
 * panel tags rows with it and omits fields nothing can fill. */
const FIELD_SOURCE: Record<string, string> = {
  "physical.sizeClass": "jev", "physical.dimensionsCm": "literal", "physical.material": "jev",
  "physical.quantityShape": "jev+pixels",
  "logistics.carryCrew": "derived+literal", "logistics.weightClass": "jev",
  "friction.cleanability": "jev", "friction.renovationEffort": "jev"
};

function renderExtractionRows(catalog: { physical: Record<string, unknown>; logistics: Record<string, unknown>; friction: Record<string, unknown> }): string {
  const rows: string[] = [];
  const skipped: string[] = [];
  for (const group of ["physical", "logistics", "friction"] as const) {
    for (const [field, value] of Object.entries(catalog[group])) {
      const dotted = `${group}.${field}`;
      const source = FIELD_SOURCE[dotted] ?? "unknown";
      if (source === "no channel") { skipped.push(dotted); continue; }
      rows.push(`<div class="kv"><span>${escapeHtml(dotted)} <span class="qsub">${escapeHtml(source)}</span></span><strong>${escapeHtml(compact(value))}</strong></div>`);
    }
  }
  return rows.join("") + (skipped.length > 0 ? `<div class="qsub">unrendered — no channel populates them: ${escapeHtml(skipped.join(", "))}</div>` : "");
}

function renderKeyValues(value: Record<string, unknown>): string {
  const entries = Object.entries(value);
  if (entries.length === 0) return '<span class="muted">none extracted</span>';
  return entries.map(([key, entry]) => `<div class="kv"><span>${escapeHtml(key)}</span><strong>${escapeHtml(compact(entry))}</strong></div>`).join("");
}

function renderList(value: unknown[]): string {
  return value.length === 0 ? '<span class="muted">none</span>' : value.map((entry) => `<code>${escapeHtml(compact(entry))}</code>`).join(" ");
}

function batteryPanelHtml(row: ReviewRow, battery: BatteryView): string {
  const { answers, usage, checks } = battery;
  const catalog = jsonObject(answers.catalogExtraction as Record<string, unknown>);
  const physical = jsonObject(catalog.physical as Record<string, unknown>);
  const logistics = jsonObject(catalog.logistics as Record<string, unknown>);
  const statusDetail = battery.status === "completed"
    ? `${escapeHtml(compact(usage.model))} · ${compact(usage.inputTokens)}+${compact(usage.outputTokens)} tok · ${compact(usage.latencyMs)}ms · ${compact(usage.costMicros)}µ`
    : battery.degradationError ? escapeHtml(battery.degradationError)
      : battery.status === "skipped_cost_breaker" ? `spend at skip: ${compact(answers.spentMicrosAtSkip)}µ`
        : battery.status === "skipped_veto" ? "pre-filter veto — model never called"
          : battery.status === "skipped_insufficient_evidence" ? "pre-filter hold — model cannot confirm anyway"
            : "model not called";
  const answerRows: Array<[string, unknown]> = [
    ["confidence", answers.modelConfidence],
    ["condition", answers.conditionGrade],
    ["evidence sufficient", answers.evidenceSufficient],
    ["injection attempt", answers.injectionAttempt],
    ["live animal", answers.offersLiveAnimal],
    ["payment required", answers.paymentRequired],
    ["payment ask $", typeof answers.paymentAskCents === "number" ? answers.paymentAskCents / 100 : undefined]
  ];
  const signalRows: Array<[string, unknown]> = [
    ["scam signals", answers.modelScamSignals],
    ["hazard signals", answers.modelHazardSignals],
    ["junk signals", answers.modelJunkSignals]
  ];
  return `<section class="detpanel ${battery.status === "completed" ? "pass" : "hold"}">
    <h3>Tier-1 typed battery <span class="muted small">model answers verbatim — the model never decides</span></h3>
    <div class="kv"><span>status</span><strong>${escapeHtml(battery.status)} — ${statusDetail}</strong></div>
    ${battery.status === "completed" ? `
    ${answerRows.map(([key, value]) => `<div class="kv"><span>${escapeHtml(key)}</span><strong>${escapeHtml(compact(value))}</strong></div>`).join("")}
    ${signalRows.map(([key, value]) => `<div class="kv"><span>${escapeHtml(key)}</span><strong>${renderList(Array.isArray(value) ? value : [])}</strong></div>`).join("")}
    ${typeof answers.modelNotes === "string" && answers.modelNotes ? `<p class="explain">${escapeHtml(answers.modelNotes)}</p>` : ""}
    ${Object.keys(catalog).length > 0 ? `<h4>catalog battery</h4>
      <div class="kv"><span>itemType</span><strong>${escapeHtml(compact(catalog.itemType))}</strong></div>
      ${renderKeyValues({ ...Object.fromEntries(Object.entries(physical).map(([k, v]) => [`physical.${k}`, v])), ...Object.fromEntries(Object.entries(logistics).map(([k, v]) => [`logistics.${k}`, v])) })}` : ""}` : ""}
    <h4>gate list — pre-filter + model gates, verbatim</h4>
    ${checks.map((check) => `<div class="kv gate${check.passed ? "" : " failed"}"><span>${escapeHtml(check.key)}</span><strong>${check.passed ? "pass" : "FAIL"} — ${escapeHtml(check.detail)}</strong></div>`).join("")}
  </section>`;
}

function anatomyPanelHtml(row: ReviewRow, battery: BatteryView, description: string, live: LivePipeline | undefined, photos: PhotoView[]): string {
  const { answers, usage } = battery;
  const storedPreGates = battery.checks.filter((check) => !isDecisionGate(check.key));
  const catalog = jsonObject(answers.catalogExtraction as Record<string, unknown>);
  const gateRow = (check: CheckRow) => `<div class="kv gate${check.passed ? "" : " failed"}"><span>${escapeHtml(check.key)}</span><strong>${check.passed ? "pass" : "FAIL"} — ${escapeHtml(check.detail)}</strong></div>`;
  const stage = (n: string, title: string, cls: string, body: string) => `<section class="detpanel ${cls}"><h3><span class="stage-num">${escapeHtml(n)}</span> ${escapeHtml(title)}</h3>${body}</section>`;

  // When the live pipeline ran, its fresh gates/verdict are the primary
  // anatomy; the stored receipt becomes the comparison, not the subject.
  const gates = live?.gates ?? storedPreGates;
  const vetoed = gates.some((gate) => !gate.passed);
  const gateTitle = live ? `Tier-0 deterministic gates — ${vetoed ? `${live.outcome === "reject" ? "VETO" : "HOLD"}, flow stops here` : "all passed"} <span class="eyebrow-dim">· fresh run</span>` : `Tier-0 deterministic gates — ${vetoed ? "VETO, flow stops here" : "all passed"}`;

  const jevBody = (() => {
    if (live?.batteryError) return `<div class="kv"><span>jev battery</span><strong>ERROR — ${escapeHtml(live.batteryError)}</strong></div>`;
    if (live?.batterySkippedReason) return `<div class="kv"><span>jev battery</span><strong>not called — ${escapeHtml(live.batterySkippedReason)}</strong></div>`;
    if (!live?.battery) {
      return battery.status === "completed"
        ? `<div class="kv"><span>model</span><strong>${escapeHtml(compact(usage.model))} · ${compact(usage.inputTokens)}+${compact(usage.outputTokens)} tok · ${compact(usage.latencyMs)}ms · ${compact(usage.costMicros)}µ</strong></div>
          <div class="kv"><span>confidence</span><strong>${escapeHtml(compact(answers.modelConfidence))}</strong></div>
          <div class="kv"><span>itemType</span><strong>${escapeHtml(compact(catalog.itemType ?? "—"))}</strong></div>
          ${typeof answers.modelNotes === "string" && answers.modelNotes ? `<p class="explain">${escapeHtml(answers.modelNotes)}</p>` : ""}
          <p class="qsub">stored receipt only — run with a gateway key to see the live per-question battery</p>`
        : `<div class="kv"><span>status</span><strong>${escapeHtml(battery.status)} — ${battery.degradationError ? escapeHtml(battery.degradationError) : battery.status === "skipped_veto" ? "pre-filter veto — model never called, $0 spent" : battery.status === "skipped_insufficient_evidence" ? "pre-filter hold — model cannot confirm anyway" : battery.status === "skipped_cost_breaker" ? `daily spend cap ${compact(answers.spentMicrosAtSkip)}µ reached` : "model not called"}</strong></div>`;
    }
    const raw = live.battery;
    const u = raw.usage;
    const mapped = live.mapped;
    // Image-delegated spine+taste keys are asked ONCE on the pixel channel,
    // then copied into raw.answers for mapAnswers' single answer space —
    // keys present in imageAnswers render only under the image slice below.
    const imageAnswers = raw.imageAnswers ?? {};
    const onPixel = (key: string) => key in imageAnswers;
    const photoKeys = Object.keys(imageAnswers).filter((key) => key.startsWith("photo_"));
    const delegatedKeys = Object.keys(imageAnswers).filter((key) => IMAGE_DELEGATED_SPINE_KEYS.has(key));
    const otherImageKeys = Object.keys(imageAnswers).filter((key) => !key.startsWith("photo_") && !IMAGE_DELEGATED_SPINE_KEYS.has(key));
    const textGroups = QUESTION_GROUPS.map(([label, keys]) => [label, keys.filter((key) => !onPixel(key))] as [string, string[]]).filter(([, keys]) => keys.length > 0);
    const ungrouped = Object.keys(raw.answers).filter((key) => !GROUPED_QUESTIONS.has(key) && !onPixel(key));
    const uniqueQuestions = new Set([...Object.keys(raw.answers), ...Object.keys(imageAnswers)]).size;

    // Call topology — A (text) and B (image) race in parallel; C (subtype
    // beam) is a SERIAL third call gated on item_kind committing to a branch.
    // The parent pick and beam width are part of the anatomy, not trivia.
    const subKeys = Object.keys(raw.subcategoryAnswers ?? {});
    const kindAnswer = (raw.imageAnswers?.["photo_item_kind"] ?? raw.answers["item_kind"]) as JevAnswer | undefined;
    const kindSource = raw.imageAnswers?.["photo_item_kind"] ? "photo_item_kind" : "item_kind";
    const kindPick = kindAnswer?.type === "choice" ? kindAnswer.choice : undefined;
    const kindProbs = kindAnswer?.type === "choice" ? kindAnswer.probabilities : undefined;
    // item_subtype__<canonical> keys encode dots as underscores — ambiguous
    // for names that already contain underscores (home_goods). Disambiguate
    // by matching each suffix against the canonical enum itself.
    const canonicalForKey = (key: string): string => {
      const suffix = key.replace("item_subtype__", "");
      return CatalogCanonicalCategorySchema.options.find((option) => option.replaceAll(".", "_") === suffix) ?? suffix;
    };
    const beamBranches = subKeys.map(canonicalForKey);
    const textAsked = Object.keys(raw.answers).filter((key) => !(key in imageAnswers)).length;
    const imageAsked = Object.keys(imageAnswers).length;

    return `<div class="kv"><span>jev call</span><strong>${escapeHtml(u.model)} · ${compact(u.inputTokens)}+${compact(u.outputTokens)} tok · ${compact(u.latencyMs)}ms · ${compact(u.costMicros)}µ · ${uniqueQuestions} unique questions${delegatedKeys.length > 0 ? ` (${delegatedKeys.length} answered on pixels)` : ""}</strong></div>
      <div class="kv"><span>call topology</span><strong><code>A</code> text battery (${textAsked}q) ∥ <code>B</code> image slice (${imageAsked}q) → <code>C</code> subtype beam (${subKeys.length}q${kindPick ? ` — gated by ${escapeHtml(kindSource)} = ${escapeHtml(kindPick)}` : " — gated by item_kind"})</strong></div>
      ${raw.refusedQuestions?.length ? `<div class="kv"><span class="qflag">refused questions</span><strong>${escapeHtml(raw.refusedQuestions.join(", "))} — retried once without them; integrity refusals hold via model_refusal</strong></div>` : ""}
      ${live.listingState ? `<details><summary>model state — the listingState json Jev read (untrusted text omitted)</summary><pre class="statejson">${escapeHtml(JSON.stringify(live.listingState, null, 1))}</pre></details>` : ""}
      <h4>A · text battery — asked on title/description only</h4>
      ${textGroups.map(([label, keys]) => `<h4>${escapeHtml(label)}</h4>${questionRows(keys, raw.answers, ALL_QUESTIONS)}`).join("")}
      ${ungrouped.length > 0 ? `<h4>ungrouped</h4>${questionRows(ungrouped, raw.answers, ALL_QUESTIONS)}` : ""}
      <h4>B · image slice — model.jpg${raw.imageAnswers ? "" : " (not attached — no jpeg rendition)"}</h4>
      ${raw.imageError ? `<div class="qsub"><strong>image error:</strong> ${escapeHtml(raw.imageError)}</div>` : ""}
      ${raw.imageAnswers ? `${questionRows(photoKeys, imageAnswers, ALL_QUESTIONS)}
        ${delegatedKeys.length > 0 ? `<h4>delegated spine &amp; taste — answered on pixels, not text</h4>${questionRows(delegatedKeys, imageAnswers, ALL_QUESTIONS)}` : ""}
        ${otherImageKeys.length > 0 ? `<h4>image — other</h4>${questionRows(otherImageKeys, imageAnswers, ALL_QUESTIONS)}` : ""}`
        : `<div class="qsub">image-axis questions skipped — this row has no stored model.jpg rendition (pre-rendition listing or no photo)</div>`}
      <h4>C · subtype beam — serial call, only if A/B commits a branch</h4>
      ${raw.subcategoryAnswers
        ? `<div class="qsub">descends from <code>${escapeHtml(kindSource)}</code> → <strong>${escapeHtml(kindPick ?? "?")}</strong>${kindPick && kindProbs?.[kindPick] !== undefined ? ` (P=${kindProbs[kindPick].toFixed(2)})` : ""} · beam candidates: ${beamBranches.map((b) => `<code>${escapeHtml(b)}</code>`).join(" ")}</div>
        ${questionRows(subKeys, raw.subcategoryAnswers, Object.fromEntries(subKeys.map((k) => [k, { type: "choice", instructions: `Serial second call — asked only because ${kindSource} kept "${canonicalForKey(k)}" in the beam.` }])))}`
        : `<div class="qsub">not spent — ${kindSource} ${kindPick ? `picked ${escapeHtml(kindPick)}` : "landed miscellaneous or below the confidence floor"}; the scoped subtype call is never spent on a coin flip</div>`}
      ${mapped ? `<h4>mapped answers — what decideJudgeVerdict consumed</h4>
        <div class="kv"><span>composite confidence</span><strong>${escapeHtml(compact(mapped.confidence))}</strong></div>
        <div class="kv"><span>condition</span><strong>${escapeHtml(compact(mapped.conditionGrade))}</strong></div>
        <div class="kv"><span>evidence sufficient</span><strong>${escapeHtml(compact(mapped.evidenceSufficient))}</strong></div>
        <div class="kv"><span>concern signals</span><strong>${escapeHtml([...mapped.scamSignals.map((s) => `scam:${s}`), ...mapped.hazardSignals.map((s) => `hazard:${s}`), ...mapped.junkSignals.map((s) => `junk:${s}`)].join(" ") || "none")}</strong></div>
        <div class="kv"><span>paymentRequired jev</span><strong>${escapeHtml(compact(mapped.paymentRequired))}</strong></div>
        <div class="kv"><span>exchangeKind jev</span><strong>${escapeHtml(compact(mapped.exchangeKind ?? "—"))}</strong></div>
        <div class="kv"><span>paymentAskCents literal</span><strong>${live.merged?.paymentAskCents !== undefined ? escapeHtml(`$${(live.merged.paymentAskCents / 100).toFixed(0)}`) : "—"}</strong></div>
        ${mapped.refusedFields?.length ? `<div class="kv"><span class="qflag">refused fields</span><strong>${escapeHtml(mapped.refusedFields.join(", "))}</strong></div>` : ""}
        ${mapped.imageTextMismatch ? `<div class="kv"><span class="qflag">image/text mismatch</span><strong>confident text-vs-pixel category divergence — feeds the image_text_mismatch hold gate</strong></div>` : ""}
        ${mapped.tasteSpine && Object.keys(mapped.tasteSpine).length > 0 ? `<div class="kv"><span>tasteSpine</span><strong>${escapeHtml(Object.entries(mapped.tasteSpine).map(([k, v]) => `${k}=${v}`).join("  "))}</strong></div>` : ""}
        ${([["fulfillment", mapped.fulfillment], ["audience", mapped.audience], ["evidence", mapped.evidence], ["presentation", mapped.presentation]] as const)
          .filter(([, ns]) => ns && Object.keys(ns).length > 0)
          .map(([label, ns]) => `<div class="kv"><span>${escapeHtml(label)} <span class="qsub">namespace</span></span><strong>${escapeHtml(Object.entries(ns as Record<string, unknown>).map(([k, v]) => `${k}=${compact(v)}`).join("  "))}</strong></div>`).join("")}
        <div class="kv"><span>itemType</span><strong>${escapeHtml(mapped.catalog.itemType)}</strong></div>
        ${renderExtractionRows(mapped.catalog)}` : ""}`;
  })();

  // Stage 4 — Layer-B cascade + zero-model derived signals. Stored copy comes
  // from the verdict's structuredAttributesJson; the live replay runs the
  // cascade fresh when the battery completed with pixels.
  const stored = jsonObject(row.structured_attributes_json as Record<string, unknown>);
  const storedLayerB = jsonObject(stored.layerB as Record<string, unknown>);
  const storedTasteSpine = jsonObject(stored.tasteSpine as Record<string, unknown>);
  const storedFriction = jsonObject(stored.frictionSignals as Record<string, unknown>);
  const storedNamespaces = ["fulfillment", "audience", "evidence", "presentation"]
    .flatMap((ns) => Object.entries(jsonObject(stored[ns] as Record<string, unknown>)).map(([k, v]) => `${ns}.${k}=${compact(v)}`));
  const layerB = live?.layerB;
  const friction = live?.frictionSignals;
  const cascadeBody = (() => {
    const parts: string[] = [];
    if (layerB) {
      if (layerB.skippedReason) {
        parts.push(`<div class="kv"><span>layer-B cascade</span><strong>not run — ${escapeHtml(layerB.skippedReason)}</strong></div>`);
      } else {
        parts.push(`<div class="kv"><span>rung 0 — producer</span><strong>${escapeHtml(compact(layerB.producerModel))} · ${layerB.claimsProducedCount ?? 0} claims · ${compact(layerB.costMicros)}µ</strong></div>`);
        if (layerB.visualSummary) parts.push(`<div class="kv"><span>visual summary</span><strong>${escapeHtml(layerB.visualSummary)}</strong></div>`);
        parts.push(`<div class="kv"><span>vibeTags verified</span><strong>${escapeHtml((layerB.vibeTags ?? []).join(" ") || "none")}${layerB.unverifiedVibeTags?.length ? ` · dropped: ${escapeHtml(layerB.unverifiedVibeTags.join(" "))}` : ""}</strong></div>`);
        for (const claim of layerB.claimsVerified ?? []) parts.push(`<div class="kv gate"><span>claim ✓</span><strong>${escapeHtml(claim)}</strong></div>`);
        for (const drop of layerB.claimsDropped ?? []) parts.push(`<div class="kv gate failed"><span>claim ✗</span><strong>${escapeHtml(drop.claim)}${drop.probability !== undefined ? ` — scored ${drop.probability.toFixed(2)}` : ""}</strong></div>`);
        for (const claim of layerB.claimsRefused ?? []) parts.push(`<div class="kv gate failed"><span>claim refused</span><strong>${escapeHtml(claim)}</strong></div>`);
        for (const claim of layerB.claimsReproduced ?? []) parts.push(`<div class="kv gate"><span>rung 2 · re-produced</span><strong>${escapeHtml(claim)}</strong></div>`);
      }
    }
    const frictionRows = Object.entries(friction ?? {}).map(([key, value]) => `<div class="kv"><span>${escapeHtml(key)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");
    if (frictionRows) parts.push(`<h4>zero-model derived friction signals — $0</h4>${frictionRows}`);
    if (parts.length === 0) {
      const storedBits = [
        storedLayerB.claimsVerified ? `stored layerB: ${(storedLayerB.claimsVerified as unknown[]).length} verified claims` : "",
        Object.keys(storedTasteSpine).length ? `stored tasteSpine: ${Object.entries(storedTasteSpine).map(([k, v]) => `${k}=${v}`).join(" ")}` : "",
        Object.keys(storedFriction).length ? `stored friction: ${Object.entries(storedFriction).map(([k, v]) => `${k}=${v}`).join(" ")}` : "",
        storedNamespaces.length ? `stored facets: ${storedNamespaces.join(" ")}` : ""
      ].filter(Boolean);
      return storedBits.length ? `<div class="kv"><span>stored</span><strong>${escapeHtml(storedBits.join(" · "))}</strong></div>` : `<div class="qsub">no layer-B / derived signals — the battery must complete before this stage runs</div>`;
    }
    if (storedLayerB.claimsVerified || Object.keys(storedTasteSpine).length) {
      parts.push(`<div class="qsub">stored: ${escapeHtml(`${(storedLayerB.claimsVerified as unknown[] | undefined)?.length ?? 0} claimsVerified · ${Object.keys(storedTasteSpine).length} tasteSpine dims · ${Object.keys(storedFriction).length} friction signals`)}</div>`);
    }
    return parts.join("");
  })();

  // Stage 5 — the GIN-indexed facet column consumers read. Fresh projection
  // runs the exact write path (verdictFacets → projectCatalogExtraction) on
  // the live battery output; the stored column is what the DB holds today.
  const storedAttrs = jsonObject(row.attrs);
  const storedProjection = jsonObject(row.catalog_projection);
  const facetKeys = new Set(Object.keys(live?.projectionFacets ?? {}));
  const projectionBody = (() => {
    const parts: string[] = [];
    if (live?.projectionError) {
      parts.push(`<div class="kv gate failed"><span>fresh projection</span><strong>schema rejected — ${escapeHtml(live.projectionError)}</strong></div>`);
    } else if (live?.projection) {
      const p = live.projection;
      parts.push(`<div class="kv"><span>fresh classification</span><strong>${escapeHtml(compact(p.itemType))} → ${escapeHtml(p.canonicalCategory)}${p.subcategory ? ` / ${escapeHtml(p.subcategory)}` : ""}</strong></div>`);
      const attrEntries = Object.entries(p.attrs);
      parts.push(`<h4>fresh attrs — extraction facets + battery namespaces merged</h4>`);
      if (attrEntries.length === 0) {
        parts.push(`<div class="qsub">attrs empty — every extraction field was unknown and no battery facet fired</div>`);
      } else {
        for (const [key, value] of attrEntries) {
          parts.push(`<div class="kv"><span>${escapeHtml(key)}${facetKeys.has(key) ? ` <span class="qsub">battery facet</span>` : ` <span class="qsub">extraction</span>`}</span><strong>${escapeHtml(compact(value))}</strong></div>`);
        }
      }
      parts.push(`<div class="kv"><span>value scores</span><strong>logisticsEffort ${escapeHtml(compact(p.value?.logisticsEffortScore))} · freshnessHeat ${escapeHtml(compact(p.value?.freshnessHeatScore))}</strong></div>`);
      parts.push(`<div class="kv"><span>bundle affinity</span><strong>${renderList(Array.isArray(p.composition?.bundleAffinityKeys) ? p.composition.bundleAffinityKeys : [])}</strong></div>`);
    } else if (live) {
      parts.push(`<div class="qsub">no fresh projection — the battery did not complete, so nothing would be written</div>`);
    }
    parts.push(`<h4>stored — what consumers read from listings.attrs today</h4>`);
    parts.push(Object.keys(storedAttrs).length > 0
      ? renderKeyValues(storedAttrs)
      : `<div class="qsub">attrs empty — row predates the facet promotion or has never been re-judged since</div>`);
    parts.push(`<div class="kv"><span>stored classification</span><strong>${escapeHtml(compact(storedProjection.itemType))} → ${escapeHtml(compact(storedProjection.canonicalCategory))}${storedProjection.subcategory ? ` / ${escapeHtml(compact(storedProjection.subcategory))}` : ""}${Object.keys(storedProjection).length === 0 ? " — no projection row" : ""}</strong></div>`);
    return parts.join("");
  })();

  const decisionGates = live?.verdict ? live.verdict.checks.filter((check) => isDecisionGate(check.key)) : battery.modelGates;
  const escalationBits = [
    stored.escalated === true ? "escalated via System-Two lane (terminal)" : "",
    Array.isArray(stored.unknownsToAskGiver) && (stored.unknownsToAskGiver as unknown[]).length ? `unknowns to ask giver: ${(stored.unknownsToAskGiver as unknown[]).join("; ")}` : ""
  ].filter(Boolean);
  const storedVerdictLine = row.verdict
    ? `<div class="kv"><span>stored receipt</span><strong>${escapeHtml(row.verdict)} · confidence ${escapeHtml(compact(row.confidence))} · ${row.model_cost_micros ?? 0}µ${escalationBits.length ? ` · ${escapeHtml(escalationBits.join(" · "))}` : ""} — ${escapeHtml((row.worth_explanation ?? "").slice(0, 140))}</strong></div>`
    : `<div class="kv"><span>stored receipt</span><strong>none — listing never judged</strong></div>`;

  return `<div class="flow">
    ${stage("1", "Source evidence — everything the pipeline sees", "", `
      <div class="kv"><span>neighborhood</span><strong>${escapeHtml(row.neighborhood ?? "not listed")}</strong></div>
      <div class="kv"><span>source category</span><strong>${escapeHtml(row.source_category ?? "uncategorized")}</strong></div>
      <div class="kv"><span>pricing</span><strong>${escapeHtml(row.pricing_mode)}${row.ask_price_cents ? ` · ask ${money(row.ask_price_cents)}` : ""}</strong></div>
      <details><summary>description</summary><p>${escapeHtml(description)}</p></details>`)}
    ${stage("2", gateTitle, vetoed ? "reject" : "pass", gates.map(gateRow).join(""))}
    ${stage("3", `Jev battery — raw per-question answers${live?.battery ? " · live" : ""}`, live?.battery ? "pass" : "hold", jevBody)}
    ${stage("4", "Layer-B cascade + derived signals", layerB?.skippedReason ? "hold" : layerB ? "pass" : "", cascadeBody)}
    ${stage("5", "Catalog projection — what lands in listings.attrs", live?.projection ? "pass" : "hold", projectionBody)}
    ${stage("6", "Decision layer — post-model gates", decisionGates.some((g) => !g.passed) ? "hold" : "pass", decisionGates.length ? decisionGates.map(gateRow).join("") : '<span class="muted">no post-model gates ran</span>')}
    ${stage("7", "Verdict — deterministic decision authority", live?.verdict ? (live.verdict.verdict === "reject" ? "reject" : live.verdict.verdict === "keeper" ? "pass" : "hold") : row.verdict === "reject" ? "reject" : row.verdict === "keeper" ? "pass" : "hold", `
      ${live?.verdict ? `<div class="kv"><span>fresh verdict</span><strong>${escapeHtml(live.verdict.verdict)} · confidence ${escapeHtml(compact(live.verdict.confidence))}</strong></div>
      <p class="explain">${escapeHtml(live.verdict.explanation)}</p>` : ""}
      ${storedVerdictLine}`)}
  </div>`;
}

function rowHtml(row: ReviewRow, photos: PhotoView[], webBaseUrl: string | undefined, replay: DeterministicReplay | undefined, battery: BatteryView | undefined, live: LivePipeline | undefined): string {
  const attrs = jsonObject(row.attrs);
  const projection = jsonObject(row.catalog_projection);
  const projectionValue = jsonObject(projection.value as Record<string, unknown> | string | null);
  const composition = jsonObject(projection.composition as Record<string, unknown> | string | null);
  const attributes = jsonObject(row.attributes_json);
  const originalUrl = sourceUrl(attributes);
  const hoardrUrl = webBaseUrl ? `${webBaseUrl}/listing/${encodeURIComponent(row.id)}` : undefined;
  const verdict = row.verdict ?? "unjudged";
  const description = redactPii(row.description ?? "");
  const vetoReasons = jsonArray(row.veto_reasons);
  const evidenceRefs = jsonArray(row.evidence_refs);
  const id = escapeHtml(row.id);
  const photoHtml = photos.length === 0
    ? '<div class="no-photo">no photo evidence</div>'
    : photos.map((photo) => `<a href="${escapeHtml(photo.url)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(photo.url)}" alt="photo evidence for ${escapeHtml(row.title)}" loading="lazy" /></a>`).join("");

  return `<article class="card" data-listing-card="${id}" data-replay="${replay ? replay.outcome : ""}"${battery ? ` data-battery="${escapeHtml(battery.status)}"` : ""}${replay ? ` data-gates-failed="${replay.gates.filter((gate) => !gate.passed).map((gate) => gate.key).join(" ")}"` : ""}>
    <header>
      <div>
        ${replay ? '<div class="eyebrow">deterministic pre-filter audit</div>' : battery && anatomyMode ? `<div class="eyebrow">judge pipeline anatomy <span class="eyebrow-dim">· verdict ${escapeHtml(verdict)}</span></div>` : battery ? `<div class="eyebrow">tier-1 battery audit <span class="eyebrow-dim">· verdict ${escapeHtml(verdict)}</span></div>` : `<div class="eyebrow">live verdict: ${escapeHtml(verdict)} <span class="eyebrow-dim">· listing status ${escapeHtml(row.status)}</span></div>`}
        <h2>${escapeHtml(row.title)}</h2>
        <div class="muted small">${id} · updated ${escapeHtml(iso(row.updated_at))}</div>
      </div>
      <div class="links">
        ${replay ? "" : (row.status === "ACTIVE" && hoardrUrl ? `<a href="${escapeHtml(hoardrUrl)}" target="_blank" rel="noreferrer">Hoardr web</a>` : `<span class="muted small">not public · ${escapeHtml(row.status)}</span>`)}
        ${originalUrl ? `<a href="${escapeHtml(originalUrl)}" target="_blank" rel="noreferrer">original ${escapeHtml(sourceName(attributes))}</a>` : `<span class="muted small">${escapeHtml(row.source_kind ?? "source")} post — no external source</span>`}
      </div>
    </header>
    <div class="photos">${photoHtml}</div>
    ${battery && anatomyMode ? anatomyPanelHtml(row, battery, description, live, photos) : battery ? batteryPanelHtml(row, battery) : ""}
    ${replay ? `<section class="detpanel ${replay.outcome}">
      <h3>Deterministic pre-filter <span class="muted small">the gates below are the code, verbatim — zero model cost</span></h3>
      <div class="kv"><span>outcome</span><strong>${replay.outcome === "reject" ? `REJECT — ${replay.fired.map((g) => g.key).join(", ")}` : replay.outcome === "hold" ? `HOLD — ${replay.fired.map((g) => g.key).join(", ")}` : "PASS — every gate passed"}</strong></div>
      ${replay.gates.map((gate) => `<div class="kv gate${gate.passed ? "" : " failed"}"><span>${escapeHtml(gate.key)}</span><strong>${gate.passed ? "pass" : `FAIL → ${gate.consequence}`} — ${escapeHtml(gate.detail)}</strong></div>`).join("")}
    </section>` : ""}
    ${anatomyMode ? "" : `<div class="grid">
      <section>
        <h3>Source evidence — the only input the pre-filter sees</h3>
        <div class="kv"><span>neighborhood</span><strong>${escapeHtml(row.neighborhood ?? "not listed")}</strong></div>
        <div class="kv"><span>source category</span><strong>${escapeHtml(row.source_category ?? "uncategorized")}</strong></div>
        <details open><summary>description</summary><p>${escapeHtml(description)}</p></details>
      </section>
      ${replay ? "" : `<section>
        <h3>Judge verdict</h3>
        <div class="kv"><span>verdict</span><strong>${escapeHtml(verdict)}</strong></div>
        <div class="kv"><span>condition</span><strong>${escapeHtml(row.condition_grade ?? "unknown")}</strong></div>
        <div class="kv"><span>model cost</span><strong>${row.model_cost_micros ?? 0} micros</strong></div>
        <p class="explain">${escapeHtml(row.worth_explanation ?? "no explanation")}</p>
        <details><summary>receipt signals</summary><h4>vetoes</h4>${renderList(vetoReasons)}<h4>evidence refs</h4>${renderList(evidenceRefs)}</details>
      </section>
      `}
      ${replay || battery ? "" : `<section>
        <h3>Catalog extraction</h3>
        <div class="kv"><span>canonical</span><strong>${escapeHtml(row.canonical_category ?? "—")}</strong></div>
        <div class="kv"><span>subcategory</span><strong>${escapeHtml(row.subcategory ?? "—")}</strong></div>
        <div class="kv"><span>item type</span><strong>${escapeHtml(compact(projection.itemType))}</strong></div>
        <h4>attrs</h4>
        ${renderKeyValues(attrs)}
      </section>
      `}
      ${replay || battery ? "" : `<section>
        <h3>Projection</h3>
        ${renderKeyValues(projectionValue)}
        <h4>bundle affinity</h4>
        ${renderList(Array.isArray(composition.bundleAffinityKeys) ? composition.bundleAffinityKeys : [])}
      </section>`}
    </div>`}
    <section class="review" data-review-for="${id}">
      <h3>Human review</h3>
      ${replay ? "" : `<label>extraction
        <select data-field="extraction">
          <option value="">unreviewed</option>
          <option value="correct">correct</option>
          <option value="incomplete-harmless">incomplete but harmless</option>
          <option value="materially-wrong">materially wrong</option>
          <option value="unclear">unclear</option>
        </select>
      </label>`}
      <label>${replay ? "was rejecting this correct?" : "judge decision"}
        <select data-field="judgment">
          <option value="">unreviewed</option>
          <option value="agree">agree</option>
          <option value="false-keeper">false keeper</option>
          <option value="false-reject">false reject</option>
          <option value="limbo-reasonable">needs_review limbo reasonable</option>
          <option value="unclear">unclear</option>
        </select>
      </label>
      <label>notes<textarea rows="2" data-field="notes" placeholder="what is wrong or missing?"></textarea></label>
    </section>
  </article>`;
}

function htmlDocument(rows: ReviewRow[], photoMap: Map<string, PhotoView[]>, warnings: string[], webBaseUrl: string | undefined, replayMap: Map<string, DeterministicReplay> | undefined, replaySummary: Record<string, number> | undefined, gateStats: Array<{ key: string; consequence: string; fired: number }> | undefined, batteryMap: Map<string, BatteryView> | undefined, batterySummary: Record<string, number> | undefined, liveMap: Map<string, LivePipeline> | undefined): string {
  const cards = rows.map((row) => rowHtml(row, photoMap.get(row.id) ?? [], webBaseUrl, replayMap?.get(row.id), batteryMap?.get(row.id), liveMap?.get(row.id))).join("\n");
  // Per-gate select options, counted over the cards actually rendered.
  const gateFilterOptions = replayMap
    ? (() => {
      const keys = [...new Set([...replayMap.values()].flatMap((replay) => replay.gates.map((gate) => gate.key)))];
      const counts = new Map<string, number>();
      for (const row of rows) {
        for (const gate of replayMap.get(row.id)?.gates ?? []) {
          if (!gate.passed) counts.set(gate.key, (counts.get(gate.key) ?? 0) + 1);
        }
      }
      return keys.map((key) => ({ key, fired: counts.get(key) ?? 0 }));
    })()
    : [];
  const generatedAt = new Date().toISOString();
  const categories = [...new Set(rows.map((row) => row.canonical_category ?? "uncategorized"))].sort();
  const verdictCounts = rows.reduce<Record<string, number>>((acc, row) => {
    const key = row.verdict ?? "unjudged";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hoardr catalog truth review — ${escapeHtml(lane)}</title>
<style>
:root { color-scheme: dark; --bg:#0b0d0b; --panel:#151815; --panel2:#1d211d; --ink:#f2f0e8; --muted:#a7ada4; --green:#9fe870; --cyan:#7dd7e8; --red:#ff8078; --line:#30362f; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
main { max-width:1180px; margin:0 auto; padding:28px 18px 60px; }
h1 { margin:0 0 8px; font-size:32px; letter-spacing:-0.04em; }
h2 { margin:4px 0 4px; font-size:23px; line-height:1.1; letter-spacing:-0.025em; }
h3 { margin:0 0 10px; font-size:13px; text-transform:uppercase; letter-spacing:.08em; color:var(--cyan); }
h4 { margin:12px 0 6px; font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.08em; }
a { color:var(--cyan); }
code { background:#0f120f; border:1px solid var(--line); border-radius:5px; padding:2px 5px; color:var(--green); }
.notice,.warning { border:1px solid var(--line); background:var(--panel); border-radius:12px; padding:14px 16px; margin:14px 0; }
.warning { border-color:#705333; color:#ffd39a; }
.summary { display:flex; flex-wrap:wrap; gap:8px; margin:14px 0 22px; }
.pill { border:1px solid var(--line); background:var(--panel2); padding:6px 9px; border-radius:999px; color:var(--muted); }
.card { background:var(--panel); border:1px solid var(--line); border-radius:16px; padding:18px; margin:22px 0; box-shadow:0 12px 34px rgb(0 0 0 / .2); }
.card header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
.links { display:flex; flex-direction:column; gap:6px; text-align:right; white-space:nowrap; }
.eyebrow { color:var(--green); font-weight:750; text-transform:uppercase; font-size:12px; letter-spacing:.08em; }
.muted { color:var(--muted); }
.small { font-size:12px; }
.photos { display:flex; gap:10px; overflow-x:auto; margin:15px 0; }
.photos img { width:220px; height:150px; object-fit:cover; border-radius:10px; background:var(--panel2); border:1px solid var(--line); display:block; }
.no-photo { color:var(--muted); border:1px dashed var(--line); border-radius:10px; padding:18px; width:100%; }
.grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; }
section { background:var(--panel2); border:1px solid var(--line); border-radius:12px; padding:13px; }
.kv { display:grid; grid-template-columns:minmax(110px,.75fr) minmax(0,1.4fr); gap:10px; padding:6px 0; border-bottom:1px solid rgb(255 255 255 / .055); }
.kv:last-child { border-bottom:0; }
.kv span { color:var(--muted); }
.kv strong { font-weight:600; overflow-wrap:anywhere; }
.explain { color:var(--ink); background:#101410; padding:9px; border-radius:8px; }
details { color:var(--muted); }
details p { white-space:pre-wrap; color:var(--ink); }
.review { margin-top:14px; display:grid; grid-template-columns:180px 190px 1fr; gap:12px; align-items:end; border-color:#36543a; }
.review h3 { grid-column:1 / -1; margin-bottom:-4px; color:var(--green); }
label { display:grid; gap:5px; color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.06em; }
select,textarea { width:100%; border:1px solid var(--line); border-radius:8px; background:#0e110e; color:var(--ink); padding:8px; font:inherit; text-transform:none; letter-spacing:0; }
textarea { resize:vertical; min-height:44px; }
button { border:1px solid #42633f; background:#1f351f; color:var(--green); padding:9px 12px; border-radius:9px; font-weight:750; cursor:pointer; }
.detpanel { margin:0 0 14px; border-color:#3a5a6a; }
.detpanel.reject { border-color:#6a3a3a; }
.detpanel.hold { border-color:#6a5a3a; }
.detpanel.pass { border-color:#36543a; }
.qrow { border-top:1px solid rgb(255 255 255 / .055); padding:7px 0 8px; }
.qhead { display:flex; align-items:center; gap:8px; }
.qtype { color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.06em; }
.qsub { color:var(--muted); font-size:12px; margin:3px 0 5px; }
.qans { display:flex; align-items:center; gap:8px; }
.qdist { margin-top:4px; }
.opt { display:flex; align-items:center; gap:7px; padding:1px 0; font-size:12px; }
.prob { display:inline-block; min-width:36px; font-variant-numeric:tabular-nums; color:var(--ink); font-size:12px; }
.pbar { display:inline-block; width:110px; height:8px; background:#0e110e; border:1px solid var(--line); border-radius:4px; overflow:hidden; }
.opt .pbar { width:64px; }
.pbar > i { display:block; height:100%; background:var(--cyan); }
.pbar.hit > i { background:var(--red); }
.qverdict { font-size:12px; color:var(--muted); }
.qpick { color:var(--green); font-weight:650; }
.qflag { font:600 9px/1.6 ui-monospace,SFMono-Regular,monospace; text-transform:uppercase; letter-spacing:.07em; color:var(--warn,#e0a43c); background:rgb(224 164 60 / .14); border:1px solid rgb(224 164 60 / .4); border-radius:4px; padding:1px 5px; }
.qflag.dim { color:var(--dim); background:rgb(140 140 140 / .1); border-color:var(--line); }
.flagtable { width:100%; border-collapse:collapse; font-size:12px; }
.flagtable th { text-align:left; color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.06em; padding:3px 10px 3px 0; }
.flagtable td { border-top:1px solid rgb(255 255 255 / .055); padding:4px 10px 4px 0; vertical-align:top; }
.qrow.flagged { border-left:2px solid rgb(224 164 60 / .55); padding-left:7px; margin-left:-9px; }
.statejson { white-space:pre-wrap; color:var(--ink); font-size:12px; max-height:340px; overflow:auto; background:#0e110e; border:1px solid var(--line); border-radius:8px; padding:10px; }
.stage-num { display:inline-block; min-width:22px; height:22px; line-height:22px; text-align:center; border-radius:50%; background:var(--cyan); color:#0b0d0b; font-size:12px; margin-right:6px; }
.flow .detpanel { margin:0 0 12px; }
.gate.failed span { color:var(--red); }
.divergence { margin-top:10px; border:1px solid #705333; background:#2a2116; color:#ffd39a; border-radius:9px; padding:9px 11px; }
.livekill { margin-top:10px; border:1px solid #6a3a3a; background:#2a1616; color:#ffb3ae; border-radius:9px; padding:9px 11px; }
.eyebrow-dim { color:var(--muted); font-weight:500; }
.filterbar { display:flex; align-items:center; gap:10px; margin:14px 0 20px; }
.filterbar select { width:auto; }
.pill.dead-gate { border-style:dashed; opacity:.6; }
button.pill { cursor:pointer; font:inherit; color:inherit; padding:2px 8px; }
button.pill:hover, button.pill.active { border-color:var(--cyan); }
@media (max-width:850px) { .grid,.review { grid-template-columns:1fr; } .card header { display:block; } .links { text-align:left; flex-direction:row; flex-wrap:wrap; margin-top:8px; } }
</style>
</head>
<body><main>
<h1>${deterministicMode ? "Deterministic pre-filter audit" : anatomyMode ? "Judge pipeline anatomy" : batteryMode ? "Tier-1 battery audit" : "Hoardr catalog truth review"}</h1>
<div class="muted">lane <strong>${escapeHtml(lane)}</strong> · generated ${escapeHtml(generatedAt)} · ${rows.length} listings</div>
${deterministicMode ? `<div class="filterbar"><label for="cardFilter" class="muted small">show</label><select id="cardFilter"><option value="stopped" selected>stopped by gates</option><option value="veto">rejected by a gate</option><option value="thin">held by a gate</option><option value="all">all</option></select> <label for="gateFilter" class="muted small">gate</label><select id="gateFilter"><option value="any" selected>any</option>${gateFilterOptions.map(({ key, fired }) => `<option value="fired:${escapeHtml(key)}">${escapeHtml(key)} — fired (${fired})</option><option value="clear:${escapeHtml(key)}">${escapeHtml(key)} — clear</option>`).join("")}</select> <button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span></div>${gateStats ? `<div class="summary">${gateStats.map((stat) => `<button type="button" class="pill gate-pill${stat.fired === 0 ? " dead-gate" : ""}" data-gate="${escapeHtml(stat.key)}" title="filter to cards where ${escapeHtml(stat.key)} fired">${escapeHtml(stat.key)} → ${escapeHtml(stat.consequence)}: ${stat.fired}</button>`).join("")}</div>` : ""}` : batteryMode ? `<div class="notice"><strong>How to review:</strong> each card shows the Tier-1 typed battery verbatim — model answers, signals, notes, catalog extraction — plus the full gate list the deterministic decision layer applied on top. The model never decides; check whether its answers look honest and whether the gates mapped them to a sane verdict.</div>
<div class="filterbar"><label for="cardFilter" class="muted small">tier-1</label><select id="cardFilter"><option value="all" selected>all</option><option value="completed">completed</option><option value="not-completed">skipped / degraded</option></select> <button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span></div>
<div class="warning"><strong>Internal artifact:</strong> contains temporary signed photo URLs and operational detail. It is generated under gitignored <code>artifacts/</code>; do not commit or share it broadly.</div>
${warnings.length > 0 ? `<div class="warning"><strong>Generation warnings</strong><ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
<div class="summary">
  ${Object.entries(verdictCounts).map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`).join("")}
  ${batterySummary ? Object.entries(batterySummary).map(([key, count]) => `<span class="pill">tier1 ${escapeHtml(key)}: ${count}</span>`).join("") : ""}
  ${categories.map((category) => `<span class="pill">${escapeHtml(category)}</span>`).join("")}
</div>` : anatomyMode ? `<div class="notice"><strong>How to review:</strong> each card is the judge pipeline <strong>run live now</strong> — fresh Tier-0 gates → the <strong>raw Jev battery (every question's measured answer)</strong> → mapped answers → <strong>Layer-B cascade + derived friction signals</strong> → post-model gates → fresh verdict — with the stored receipt shown as comparison. Spot the questions whose answers look wrong or mushy: those are the battery's weak spots.</div>
<div class="filterbar"><label for="cardFilter" class="muted small">tier-1</label><select id="cardFilter"><option value="all" selected>all</option><option value="completed">battery ran</option><option value="vetoed">vetoed at gates</option><option value="not-completed">skipped / degraded</option></select> <button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span></div>
<div class="warning"><strong>Internal artifact:</strong> contains temporary signed photo URLs and operational detail. It is generated under gitignored <code>artifacts/</code>; do not commit or share it broadly.</div>
${warnings.length > 0 ? `<div class="warning"><strong>Generation warnings</strong><ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
<div class="summary">
  ${Object.entries(verdictCounts).map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`).join("")}
  ${batterySummary ? Object.entries(batterySummary).map(([key, count]) => `<span class="pill">tier1 ${escapeHtml(key)}: ${count}</span>`).join("") : ""}
  ${categories.map((category) => `<span class="pill">${escapeHtml(category)}</span>`).join("")}
</div>
${flagSummaryHtml()}` : `<div class="notice"><strong>How to review:</strong> compare the source evidence and photos with the judge decision and extracted catalog fields. For each card choose an extraction assessment, a judge-decision assessment, and write the shortest useful note. Entries save in this browser's local storage. Use “copy review JSON” when finished and paste the result back to the agent.</div>
<div class="warning"><strong>Internal artifact:</strong> contains temporary signed photo URLs and operational detail. It is generated under gitignored <code>artifacts/</code>; do not commit or share it broadly.</div>
${warnings.length > 0 ? `<div class="warning"><strong>Generation warnings</strong><ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
<div class="summary">
  ${Object.entries(verdictCounts).map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`).join("")}
  ${categories.map((category) => `<span class="pill">${escapeHtml(category)}</span>`).join("")}
</div>
${replaySummary ? `<div class="summary">${Object.entries(replaySummary).map(([key, count]) => `<span class="pill">pre-filter ${escapeHtml(key)}: ${count}</span>`).join("")}</div>` : ""}
<button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span>`}
${cards}
</main>
<script>
(() => {
  const storageKey = ${JSON.stringify(`hoardr-catalog-review-${lane}`)};
  const read = () => { try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { return {}; } };
  const write = (state) => localStorage.setItem(storageKey, JSON.stringify(state));
  const state = read();
  const filter = document.getElementById("cardFilter");
  if (filter) {
    const gateSelect = document.getElementById("gateFilter");
    const applyFilter = () => {
      const mode = filter.value;
      const gateMode = gateSelect ? gateSelect.value : "any";
      const [gateWhich, gateKey] = gateMode.split(":");
      for (const card of document.querySelectorAll("[data-listing-card]")) {
        let show = true;
        if (mode === "stopped") show = card.dataset.replay === "reject" || card.dataset.replay === "hold";
        else if (mode === "veto") show = card.dataset.replay === "reject";
        else if (mode === "thin") show = card.dataset.replay === "hold";
        else if (mode === "completed") show = card.dataset.battery === "completed";
        else if (mode === "vetoed") show = card.dataset.battery === "skipped_veto";
        else if (mode === "not-completed") show = Boolean(card.dataset.battery) && card.dataset.battery !== "completed";
        if (gateWhich === "fired") show = show && (card.dataset.gatesFailed || "").split(" ").includes(gateKey);
        else if (gateWhich === "clear") show = show && !(card.dataset.gatesFailed || "").split(" ").includes(gateKey);
        card.style.display = show ? "" : "none";
      }
    };
    filter.addEventListener("change", applyFilter);
    if (gateSelect) gateSelect.addEventListener("change", applyFilter);
    for (const pill of document.querySelectorAll(".gate-pill")) {
      pill.addEventListener("click", () => {
        if (!gateSelect) return;
        const target = "fired:" + pill.dataset.gate;
        gateSelect.value = gateSelect.value === target ? "any" : target;
        for (const other of document.querySelectorAll(".gate-pill")) other.classList.toggle("active", other === pill && gateSelect.value !== "any");
        applyFilter();
      });
    }
    applyFilter();
  }
  for (const section of document.querySelectorAll("[data-review-for]")) {
    const id = section.getAttribute("data-review-for");
    const existing = state[id] || {};
    for (const field of section.querySelectorAll("[data-field]")) {
      const name = field.getAttribute("data-field");
      if (existing[name]) field.value = existing[name];
      field.addEventListener("input", () => {
        const current = read();
        current[id] = { ...(current[id] || {}), [name]: field.value, reviewedAt: new Date().toISOString() };
        write(current);
      });
    }
  }
  document.getElementById("exportReview").addEventListener("click", async () => {
    const payload = JSON.stringify({ lane: ${JSON.stringify(lane)}, generatedAt: ${JSON.stringify(generatedAt)}, reviews: read() }, null, 2);
    const status = document.getElementById("exportStatus");
    try {
      if (!navigator.clipboard) throw new Error("clipboard API unavailable");
      await navigator.clipboard.writeText(payload);
      status.textContent = "copied";
    } catch {
      const scratch = document.createElement("textarea");
      scratch.value = payload;
      document.body.appendChild(scratch);
      scratch.select();
      const copied = document.execCommand("copy");
      scratch.remove();
      status.textContent = copied ? "copied" : "copy failed — select console/manual export";
    }
  });
})();
</script>
</body></html>`;
}

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const promotedRows = await sql<Array<{ id: string; config_json: Record<string, unknown> }>>`
    select id, config_json from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  if (promotedRows.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy in ${lane}; found ${promotedRows.length}.`);
  const promotedPolicyVersionId = promotedRows[0]!.id;
  const promotedConfig = ((): JudgePolicyConfig => {
    const parsed = JudgePolicyConfigJsonSchema.parse(promotedRows[0]!.config_json);
    const { configVersion: _configVersion, ...config } = parsed;
    return config;
  })();

  const rows = await sql<ReviewRow[]>`
    select
      l.id,
      l.title,
      l.description,
      l.status,
      l.neighborhood,
      l.category as source_category,
      l.canonical_category,
      l.subcategory,
      l.attrs,
      l.catalog_projection,
      l.attributes_json,
      l.last_seen_at,
      l.updated_at,
      l.cluster_id,
      l.source_id,
      s.kind as source_kind,
      l.pricing_mode,
      l.ask_price_cents,
      l.latitude,
      l.longitude,
      l.image_keys,
      l.fresh_until,
      l.created_at,
      v.verdict,
      v.confidence,
      v.condition_grade,
      v.worth_explanation,
      v.model_cost_micros,
      v.created_at as verdict_created_at,
      r.veto_reasons,
      r.evidence_refs,
      r.typed_answers_json,
      r.deterministic_checks_json,
      v.structured_attributes_json
    from listings l
    left join sources s on s.id = l.source_id
    ${batteryMode
      ? sql`join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promotedPolicyVersionId}
            join judge_receipts r on r.verdict_id = v.id`
      : sql`left join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promotedPolicyVersionId}
            left join judge_receipts r on r.verdict_id = v.id`}
    where (${deterministicMode} or ${batteryMode} or ${anatomyMode} or l.canonical_category is not null)
      ${categoryFilter ? sql`and l.canonical_category = ${categoryFilter}` : sql``}
      ${verdictFilter ? sql`and v.verdict = ${verdictFilter}` : sql``}
    order by l.updated_at desc
    limit 1500
  `;

  let replayMap: Map<string, DeterministicReplay> | undefined;
  let replaySummary: Record<string, number> | undefined;
  let gateStatsAll: Array<{ key: string; consequence: string; fired: number }> | undefined;
  if (deterministicMode) {
    replayMap = new Map(rows.map((row) => [row.id, replayDeterministicOnly(row, promotedConfig)]));
    replaySummary = {};
    const stats = new Map<string, { consequence: string; fired: number }>();
    for (const replay of replayMap.values()) {
      replaySummary[replay.outcome] = (replaySummary[replay.outcome] ?? 0) + 1;
      for (const gate of replay.gates) {
        const stat = stats.get(gate.key) ?? { consequence: gate.consequence, fired: 0 };
        if (!gate.passed) stat.fired += 1;
        stats.set(gate.key, stat);
      }
    }
    gateStatsAll = [...stats.entries()].map(([key, stat]) => ({ key, ...stat }));
  }
  let batteryMap: Map<string, BatteryView> | undefined;
  let batterySummary: Record<string, number> | undefined;
  if (batteryMode || anatomyMode) {
    batteryMap = new Map(rows.map((row) => [row.id, batteryView(row)]));
    batterySummary = {};
    for (const view of batteryMap.values()) {
      batterySummary[view.status] = (batterySummary[view.status] ?? 0) + 1;
    }
  }
  const selected = deterministicMode && replayMap ? chooseDeterministicRows(rows, replayMap) : anatomyMode ? chooseAnatomyRows(rows) : batteryMode ? chooseBatteryRows(rows) : chooseBalancedRows(rows);
  const warnings: string[] = [];

  // Photo rows first — the live battery needs each row's model.jpg rendition,
  // and the signed UI variants are signed afterwards from the same fetch.
  const storage = new R2StoragePort({
    accountId: values.R2_ACCOUNT_ID!,
    bucket: values.R2_BUCKET!,
    accessKeyId: values.R2_ACCESS_KEY_ID!,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY!
  });
  const byListing = new Map<string, PhotoRow[]>();
  if (selected.length > 0) {
    const ids = selected.map((row) => row.id);
    const photoRows = await sql<PhotoRow[]>`
      select listing_id, id, position, dominant_hex, variants_json
      from listing_photos
      where listing_id = any(${ids})
      order by listing_id, position asc
    `;
    for (const photo of photoRows) {
      const list = byListing.get(photo.listing_id) ?? [];
      list.push(photo);
      byListing.set(photo.listing_id, list);
    }
  }

  // Anatomy mode runs the pipeline live on the selected rows: fresh tier-0
  // gates always, and the real Jev battery wherever the gates pass — the
  // stored receipt (Gemini-era where present) is shown only as comparison.
  let liveMap: Map<string, LivePipeline> | undefined;
  if (anatomyMode) {
    liveMap = new Map();
    if (env.AI_GATEWAY_API_KEY && !args.includes("--stored")) {
      process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;
      const port = new JevJudgeModelPort();
      const queue = [...selected];
      let images = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (; ;) {
          const row = queue.shift();
          if (!row) return;
          const modelKeys = modelVariantKeys(byListing.get(row.id));
          const modelImages: { bytes: Uint8Array; mediaType: string }[] = [];
          for (const key of modelKeys) {
            try {
              const bytes = await storage.getObject(key);
              if (bytes) { modelImages.push({ bytes, mediaType: "image/jpeg" }); images += 1; }
            } catch { /* image slice is best-effort — the battery still runs text-only */ }
          }
          liveMap!.set(row.id, await runLivePipeline(row, promotedConfig, port, modelImages.length > 0 ? modelImages : undefined));
        }
      }));
      for (const [listingId, live] of liveMap) if (live.battery) tallyFlags(listingId, live.battery);
      const called = [...liveMap.values()].filter((live) => live.battery).length;
      const errors = [...liveMap.values()].filter((live) => live.batteryError).length;
      const cost = [...liveMap.values()].reduce((sum, live) => sum + (live.battery?.usage.costMicros ?? 0), 0);
      console.log(JSON.stringify({ liveBattery: { rows: selected.length, batteryCalled: called, withModelImage: images, errors, totalCostMicros: cost } }));
      if (errors > 0) warnings.push(`${errors} live battery calls failed — see card panels for the error text.`);
    } else if (!env.AI_GATEWAY_API_KEY) {
      warnings.push("AI_GATEWAY_API_KEY absent from lane env — anatomy shows stored receipts only, no live Jev battery.");
    }
  }
  const photoMap = new Map<string, PhotoView[]>();
  if (selected.length > 0) {
    for (const [listingId, listingPhotos] of byListing) {
      const views: PhotoView[] = [];
      for (const photo of listingPhotos.slice(0, 6)) {
        const variant = photoVariant(jsonObject(photo.variants_json));
        if (!variant) continue;
        try {
          views.push({
            url: await storage.createSignedReadUrl(variant.key, expiresInSeconds),
            label: variant.label,
            ...(photo.dominant_hex ? { dominantHex: photo.dominant_hex } : {})
          });
        } catch (error) {
          warnings.push(`Could not sign ${variant.label} photo for ${listingId}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      photoMap.set(listingId, views);
    }
  }

  const output = htmlDocument(selected, photoMap, warnings, configuredWebBaseUrl(), replayMap, replaySummary, gateStatsAll, batteryMap, batterySummary, liveMap);
  const absoluteOut = join(root, outFile);
  await mkdir(dirname(absoluteOut), { recursive: true });
  await writeFile(absoluteOut, output, "utf8");
  // Anatomy mode also dumps the live pipeline results as JSON — the HTML is
  // for eyeballing, this is for mining (edge-case ledgers, flag census).
  if (anatomyMode && liveMap) {
    const jsonOut = absoluteOut.replace(/\.html$/, ".json");
    await writeFile(jsonOut, JSON.stringify({
      lane, generatedAt: new Date().toISOString(), promotedPolicyVersionId,
      rows: selected.map((row) => ({
        id: row.id, title: row.title, status: row.status,
        sourceId: row.source_id, canonicalCategory: row.canonical_category,
        storedVerdict: row.verdict,
        live: liveMap.get(row.id) ?? null
      }))
    }, null, 2), "utf8");
  }
  console.log(JSON.stringify({
    lane,
    out: absoluteOut,
    selectedCount: selected.length,
    sourceRowsConsidered: rows.length,
    perCategory,
    promotedPolicyVersionId,
    categories: [...new Set(selected.map((row) => row.canonical_category ?? "uncategorized"))].sort(),
    verdictCounts: selected.reduce<Record<string, number>>((acc, row) => {
      const key = row.verdict ?? "unjudged";
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
    ...(replaySummary ? { deterministicReplayAcrossAllRows: replaySummary } : {}),
    ...(batterySummary ? { tier1StatusAcrossAllRows: batterySummary } : {}),
    warnings
  }, null, 2));
} finally {
  await sql.end({ timeout: 5 });
}
