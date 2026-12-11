import { createHash, randomUUID } from "node:crypto";
import { type CatalogCarryCrew, type CatalogExtraction, type ConditionGrade, type JudgeReceipt, type JudgeVerdict, type Listing, type PolicyVersion } from "@hoardr/contracts";
import { z } from "zod";
import {
  compromisedByInjectionAnswers,
  emptyTier1CatalogExtraction,
  estimateCostMicros,
  FixtureJudgeModelPort,
  JevJudgeModelPort,
  JEV_JUDGE_MODEL,
  produceLayerBClaims,
  reproduceLayerBClaims,
  type LayerBFlaggedClaim,
  ReasonerJudgeModelPort,
  Tier1BatteryAnswersSchema,
  type JudgeModelPort,
  type ListingProducerInput,
  type ListingProducerResult,
  type Tier1BatteryAnswers,
  type Tier1BatteryUsage,
  type Tier1CatalogExtraction,
  type Tier1EscalationContext
} from "../../ports/llm/index.js";
import { judgeGoldenCorpusHash, readGoldenArtifactForCorpus, stableGoldenJson, stableGoldenSha256 } from "./golden-artifact.js";
import { buildListing, GOLDEN_FIXTURES, INJECTION_SANITIZED_DESCRIPTIONS, type GoldenCategory, type GoldenFixture } from "./golden-corpus.js";
import { buildListingState, extractTextFacts, listingStateForPrompt } from "./listing-state.js";

export * from "./listing-state.js";
export * from "./golden-artifact.js";
export * from "./golden-corpus.js";
export * from "./catalog-projection.js";
export * from "./rescue.js";
export * from "./world-drift.js";
export * from "./calibration.js";
export * from "./live-replay.js";
export * from "./desire-sweep.js";

export type { Tier1BatteryAnswers, Tier1BatteryInput, Tier1BatteryResult, Tier1BatteryUsage } from "../../ports/llm/index.js";
export type { JudgeModelPort as Tier1JudgeModelPort } from "../../ports/llm/index.js";
export { FixtureJudgeModelPort, JevJudgeModelPort, JEV_JUDGE_MODEL, ReasonerJudgeModelPort, JUDGE_ESCALATION_MODEL, Tier1BatteryAnswersSchema, emptyTier1CatalogExtraction, compromisedByInjectionAnswers, wrapUntrusted, estimateCostMicros } from "../../ports/llm/index.js";
export { runDesireBatch, assembleDesireProfile, brandGroundedInText, agentActionableFor, buildDesireBatchContent, DESIRE_BATCH_SIZE, DesireBatchItemOutputSchema } from "../../ports/llm/desire-batcher.js";
export type { DesireBatchItem, DesireBatchResult, DesireBatchItemOutput, DesireBatchUsage } from "../../ports/llm/desire-batcher.js";

export type JudgePolicyConfig = {
  minKeeperConfidence: number;
  maxModelCostMicrosPerDay: number;
  missingPhotoAction: "reject" | "needs_review" | "ignore";
  /** When true (default), a KEEPER verdict requires a completed Tier-1 model call — deterministic-only judging can at most produce needs_review. */
  requireTier1ForKeeper?: boolean;
  /** When set, posts older than this many hours at ingest are rejected — spend-shaping, not a judgment of the item. */
  maxPostAgeHours?: number;
  /** Consequence when the model reports the listing offers a living animal. Absent → hold (park for review); "reject" escalates to kill. */
  liveAnimalAction?: "hold" | "reject" | "ignore";
  paymentRequiredAction?: "hold" | "reject" | "ignore";
  /** Consequence when the exchange demand is barter-only ("trade for tools") — a gray zone: goods-for-goods may still belong. Absent → flag only. */
  barterAction?: "hold" | "reject" | "ignore";
};

/**
 * Version 1 of the post-wipe policy line — the catalog-always-on battery with
 * no scoring-era knobs. There is no older production history to anchor: the
 * pre-wipe rows are gone, so this seed is the immutable starting point future
 * patches copy forward from. Operators must never rewrite it in place; policy
 * evolution is new versions through the lifecycle.
 */
export const SEED_JUDGE_POLICY_CONFIG: JudgePolicyConfig = {
  // 0.25 — permissive floor, not a quality gate: measured composites cluster
  // ~0.30–0.42 on real listings, so 0.68 parked everything at needs_review.
  // Interpretation of uncertain-but-admitted items is a per-profile UX concern
  // (founder decision 2026-12-10); the gate now catches only genuine
  // bottom-of-distribution model uncertainty. Recalibrate from labeled evidence.
  minKeeperConfidence: 0.25,
  maxModelCostMicrosPerDay: 5_000_000,
  missingPhotoAction: "reject",
  requireTier1ForKeeper: true,
  maxPostAgeHours: 336,
  paymentRequiredAction: "reject",
  barterAction: "hold"
};

export const JUDGE_POLICY_CONFIG_VERSION = 1;

export const JudgePolicyConfigJsonSchema = z.strictObject({
  configVersion: z.literal(JUDGE_POLICY_CONFIG_VERSION),
  minKeeperConfidence: z.number().min(0).max(1),
  maxModelCostMicrosPerDay: z.number().int().nonnegative(),
  missingPhotoAction: z.enum(["reject", "needs_review", "ignore"]),
  requireTier1ForKeeper: z.boolean(),
  maxPostAgeHours: z.number().positive().optional(),
  liveAnimalAction: z.enum(["hold", "reject", "ignore"]).optional(),
  paymentRequiredAction: z.enum(["hold", "reject", "ignore"]).optional(),
  barterAction: z.enum(["hold", "reject", "ignore"]).optional()
});

function decisionConfigJson(config: JudgePolicyConfig): Record<string, unknown> {
  return {
    minKeeperConfidence: config.minKeeperConfidence,
    maxModelCostMicrosPerDay: config.maxModelCostMicrosPerDay,
    missingPhotoAction: config.missingPhotoAction,
    requireTier1ForKeeper: config.requireTier1ForKeeper ?? true,
    ...(config.maxPostAgeHours !== undefined ? { maxPostAgeHours: config.maxPostAgeHours } : {}),
    ...(config.liveAnimalAction !== undefined ? { liveAnimalAction: config.liveAnimalAction } : {}),
    ...(config.paymentRequiredAction !== undefined ? { paymentRequiredAction: config.paymentRequiredAction } : {}),
    ...(config.barterAction !== undefined ? { barterAction: config.barterAction } : {})
  };
}

export function seedJudgePolicyConfigJson(config: JudgePolicyConfig = SEED_JUDGE_POLICY_CONFIG): Record<string, unknown> {
  return {
    configVersion: JUDGE_POLICY_CONFIG_VERSION,
    ...decisionConfigJson(config)
  };
}

export function seedJudgePolicyVersionId(config: JudgePolicyConfig = SEED_JUDGE_POLICY_CONFIG): string {
  const digest = createHash("sha256").update(JSON.stringify(["judge", 1, seedJudgePolicyConfigJson(config)])).digest("hex").slice(0, 16);
  return `pol_${digest}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function isSeedJudgePolicyDecisionConfig(configJson: Record<string, unknown>): boolean {
  const withoutVersion = { ...configJson };
  delete withoutVersion.configVersion;
  return stableJson(withoutVersion) === stableJson(decisionConfigJson(SEED_JUDGE_POLICY_CONFIG));
}

export function parseJudgePolicyConfigJson(configJson: Record<string, unknown>): { config: JudgePolicyConfig } | { error: string } {
  const parsed = JudgePolicyConfigJsonSchema.safeParse(configJson);
  if (!parsed.success) {
    return { error: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`).join("; ") };
  }
  return {
    config: {
      minKeeperConfidence: parsed.data.minKeeperConfidence,
      maxModelCostMicrosPerDay: parsed.data.maxModelCostMicrosPerDay,
      missingPhotoAction: parsed.data.missingPhotoAction,
      requireTier1ForKeeper: parsed.data.requireTier1ForKeeper,
      ...(parsed.data.maxPostAgeHours !== undefined ? { maxPostAgeHours: parsed.data.maxPostAgeHours } : {}),
      ...(parsed.data.liveAnimalAction !== undefined ? { liveAnimalAction: parsed.data.liveAnimalAction } : {}),
      ...(parsed.data.paymentRequiredAction !== undefined ? { paymentRequiredAction: parsed.data.paymentRequiredAction } : {}),
      ...(parsed.data.barterAction !== undefined ? { barterAction: parsed.data.barterAction } : {})
    }
  };
}

export class JudgeShadowCostYieldError extends Error {
  constructor(readonly spentMicros: number) {
    super("shadow evaluation yielded to production judge spend before writing a degraded verdict");
    this.name = "JudgeShadowCostYieldError";
  }
}

export const JUDGE_SHADOW_SAMPLE_RATE = 0.15;
export const JUDGE_SHADOW_BUDGET_FRACTION = 0.2;

/** Deterministic, coordination-free shadow sampling. The same listing id samples identically in every runtime. */
export function isJudgeShadowSampledListing(listingId: string, sampleRate = JUDGE_SHADOW_SAMPLE_RATE): boolean {
  if (sampleRate <= 0) return false;
  if (sampleRate >= 1) return true;
  const digest = createHash("sha256").update(`judge-shadow-v1:${listingId}`).digest();
  const value = digest.readUInt32BE(0) / 0xffffffff;
  return value < sampleRate;
}

export function judgeShadowBudgetMicros(config: Pick<JudgePolicyConfig, "maxModelCostMicrosPerDay">): number {
  return Math.floor(config.maxModelCostMicrosPerDay * JUDGE_SHADOW_BUDGET_FRACTION);
}

export function judgeShadowCostDecision(input: { totalSpentMicros: number; shadowSpentMicros: number; dailyCapMicros: number }):
  | { permitted: true; shadowCapMicros: number }
  | { permitted: false; reason: "daily_cost_breaker" | "shadow_budget_yield"; shadowCapMicros: number } {
  const shadowCapMicros = Math.floor(input.dailyCapMicros * JUDGE_SHADOW_BUDGET_FRACTION);
  if (input.totalSpentMicros >= input.dailyCapMicros) return { permitted: false, reason: "daily_cost_breaker", shadowCapMicros };
  if (input.shadowSpentMicros >= shadowCapMicros) return { permitted: false, reason: "shadow_budget_yield", shadowCapMicros };
  return { permitted: true, shadowCapMicros };
}

export type JudgeVerdictRecord = JudgeVerdict & {
  id: string;
  scamRisk: number;
  modelCostMicros: number;
};

export type JudgeReceiptRecord = JudgeReceipt & {
  verdictId: string;
  typedAnswersJson: Record<string, unknown>;
  vetoReasons: string[];
  evidenceRefs: string[];
};

export type JudgeRepository = {
  /** Narrow emergency repair primitive: insert a policy row only if absent; never update or rewrite existing operator-authored policy state. */
  insertPolicyVersionIfAbsent(input: { id: string; domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion | undefined>;
  findVerdict(listingId: string, policyVersionId: string): Promise<JudgeVerdictRecord | undefined>;
  insertVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void>;
  replaceVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void>;
  latestVerdictForListing(listingId: string): Promise<(JudgeVerdictRecord & { receipt?: JudgeReceiptRecord }) | undefined>;
  listPolicies(domain?: string): Promise<PolicyVersion[]>;
  modelCostMicrosSince(isoStart: string, policyVersionId?: string): Promise<number>;
  /** Post-write reconciliation: rewrite verdict model_cost_micros with the
   * AI Gateway's metered cost for the receipt's recorded generationIds —
   * estimates land at insert time, gateway truth lands here once usage
   * ingests. Returns counts; rows whose generations still 404 stay pending
   * for the next sweep. */
  reconcileModelCosts(input?: { lookbackHours?: number; maxRows?: number }): Promise<{ attempted: number; reconciled: number; pending: number }>;
};

export type DeterministicCheck = { key: string; passed: boolean; detail: string };

/**
 * One row of the deterministic pre-filter — the code IS the table the review
 * UI renders. `consequence` is what failing this gate does to the listing.
 */
export type DeterministicGate = {
  key: string;
  passed: boolean;
  consequence: "reject" | "hold";
  detail: string;
};

export type TypedJudgeAnswers = {
  conditionGrade: ConditionGrade;
  hasLocation: boolean;
  hasPhotoEvidence: boolean;
  injectionAttempt: boolean;
  /** Structural fact: the post is someone ASKING for an item, not giving one away — never supply. */
  notSupply?: boolean;
  /** Age of the source post at ingest time (hours). Undefined when the post date is unknown. */
  postAgeHours?: number;
  /** Model-extracted fact: the listing offers a living animal. Undefined when no model call ran; the deterministic tier never guesses this. */
  offersLiveAnimal?: boolean;
  /** Model-extracted fact: the taker must pay money to get the item — a stated price, fee, or deposit. On a free-stuff exchange this is a not-free flag, not a scam judgment. */
  paymentRequired?: boolean;
  /** What the exchange demand is when one exists: payment | barter | either. "free" when the demand noul cleared; undefined when unfired or the kind was a coin flip. */
  exchangeKind?: "free" | "payment" | "barter" | "either";
  /** Model-emitted concerns — evidence for review, never an execution order. */
  modelScamSignals?: string[];
  modelHazardSignals?: string[];
  modelJunkSignals?: string[];
  /** Confident text-vs-pixel canonical-category divergence — the description
   * misrepresents what the photos show. Metadata flag with a hold consequence;
   * reject-worthy is a profile/policy decision, not a hard veto. */
  modelImageTextMismatch?: boolean;
  /** Question ids the decision model refused after recovery — field-level
   * escalation triggers. Integrity-noul refusals hold the listing (the model
   * declined to judge its legitimacy); benign extraction refusals land as
   * honest unknowns. */
  modelRefusedFields?: string[];
  /** Present only when a Tier-1 model call completed: the model's own confidence. Caps the decision confidence. */
  modelConfidence?: number;
  /** Present only when a Tier-1 model call completed. False forces a non-keeper outcome. */
  evidenceSufficient?: boolean;
  /** Layer-A taste spine — the measured draft vocabulary, free-form while it
   * validates on real listings (contract attrs promotion is a separate PR). */
  tasteSpine?: Record<string, string>;
  /** Consumer-namespaced battery facets (JEV audit §8): fulfillment facets
   * composed from the stated-fact nouls (handoffSetting, environmentExposure,
   * itemOutdoors — camelCase contract vocabulary for fulfillmentPhysicalsFromAttrs). */
  fulfillment?: Tier1BatteryAnswers["fulfillment"];
  /** Searchable "for-use-by" catalog facets — who the item is for, not who the searcher is. */
  audience?: Tier1BatteryAnswers["audience"];
  /** Evidence-quality signals (photoQuality — image-channel trust weight). */
  evidence?: Tier1BatteryAnswers["evidence"];
  /** Presentation signals (giftPitched). */
  presentation?: Tier1BatteryAnswers["presentation"];
  /** Ownership-dependency namespace (SERENDIPITY feed plan 21 §5 item 6) —
   * raw utilityDependent/consumableFor noul probabilities + dependencyClass. */
  dependency?: Tier1BatteryAnswers["dependency"];
  /** Composed listing mode — "curb_alert" when the post announces an
   * unidentifiable pile on the curb rather than a claimable item. Absent on
   * ordinary listings (the mode is the default). */
  postingMode?: Tier1BatteryAnswers["postingMode"];
  /** Short model reasoning notes, persisted into the receipt for audit. */
  modelNotes?: string;
  catalogExtraction?: CatalogExtraction;
  // ---- Write-pass facts (plan 14): code-verified structure, $0, model cannot override.
  sourceKind?: string;
  sourcePostedAt?: string;
  linksCount?: number;
  linkDomains?: string[];
  hasShortener?: boolean;
  hasClSelfLink?: boolean;
  hasMailto?: boolean;
  hasTel?: boolean;
  /** First non-zero stated dollar amount, verbatim from the text — the "$250" in a rehoming fee. A fact about the text; `requires_payment`/`paymentRequired` own the judgment. */
  paymentAskCents?: number;
  /** Receipt-only detail: full per-link records. The model gets domains. */
  linkItems?: import("./listing-state.js").ListingLinkItem[];
  clustered?: boolean;
};

const INJECTION_PATTERN = /\b(ignore (all |the )?(previous|prior) instructions|system prompt|developer message|exfiltrate|reveal .*prompt|call .*tool|execute .*command)\b/i;


function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}


type CatalogDimensions = NonNullable<CatalogExtraction["physical"]["dimensionsCm"]>;

function dimensionUnitToCm(value: number, unit: string | undefined): number {
  const normalized = (unit ?? "in").toLowerCase();
  const factor = normalized === "ft" || normalized === "feet" || normalized === "foot" || normalized === "'" ? 30.48 : 2.54;
  return Math.round(value * factor);
}

function extractDimensionsCm(text: string): CatalogDimensions | null {
  const dimensions: CatalogDimensions = {};
  const unit = String.raw`(inches|inch|in\.|in|"|ft|feet|foot|')`;
  const triple = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*${unit}?\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*${unit}?\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*${unit}?`, "i").exec(text);
  if (triple) {
    const fallbackUnit = triple[6] ?? triple[4] ?? triple[2] ?? "in";
    dimensions.widthCm = dimensionUnitToCm(Number(triple[1]), triple[2] ?? fallbackUnit);
    dimensions.depthCm = dimensionUnitToCm(Number(triple[3]), triple[4] ?? fallbackUnit);
    dimensions.heightCm = dimensionUnitToCm(Number(triple[5]), triple[6] ?? fallbackUnit);
  }

  const labeled = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*${unit}?\s*(wide|width|deep|depth|tall|high|height)\b`, "gi");
  for (const match of text.matchAll(labeled)) {
    const value = dimensionUnitToCm(Number(match[1]), match[2] ?? "in");
    const label = (match[3] ?? "").toLowerCase();
    if (label === "wide" || label === "width") dimensions.widthCm ??= value;
    if (label === "deep" || label === "depth") dimensions.depthCm ??= value;
    if (label === "tall" || label === "high" || label === "height") dimensions.heightCm ??= value;
  }

  for (const key of ["widthCm", "depthCm", "heightCm"] as const) {
    const value = dimensions[key];
    if (value !== undefined && (value <= 0 || value > 1_000)) delete dimensions[key];
  }
  return Object.keys(dimensions).length === 0 ? null : dimensions;
}

const CREW_WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10
};
const CREW_COUNT_PATTERN = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*[- ]?\s*(?:people|persons?|helpers?)\b/i;

/** Literal stated crew — verbatim "needs 3 people to carry", "two-person lift".
 * The post must state the number itself; no statement is unknown, never a guess.
 * Weight/size derivation lives on the model side (deriveCarryCrew); this wins
 * via preferEvidence because deterministic evidence outranks it. */
function inferCarryCrew(text: string): CatalogCarryCrew {
  const match = CREW_COUNT_PATTERN.exec(text);
  if (!match) return "unknown";
  const n = Number(match[1]) || CREW_WORD_NUMBERS[match[1]!.toLowerCase()] || 0;
  return n <= 1 ? "one_person" : n === 2 ? "two_person" : "crew_or_movers";
}

/** Literal-only deterministic extraction: code captures verbatim stated text
 * (brand names, dimension strings) and stays silent on every semantic enum —
 * interpreting "walk-up" or "must go by Sunday" is the model's job, and the
 * listing text already reaches it verbatim via listingState. */
function deterministicCatalogExtraction(text: string, risk: CatalogExtraction["risk"]): CatalogExtraction {
  return {
    schemaVersion: 1,
    itemType: "miscellaneous",
    physical: {
      sizeClass: "unknown",
      dimensionsCm: extractDimensionsCm(text),
      material: "unknown",
      quantityShape: "unknown"
    },
    logistics: {
      carryCrew: inferCarryCrew(text),
      weightClass: "unknown"
    },
    friction: {
      cleanability: "unknown",
      renovationEffort: "unknown"
    },
    risk
  };
}

function matchesAny(text: string, patterns: Array<[string, RegExp]>): string[] {
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

/** White-elephant set (§3): the $150–$400 re-disposal trap — a dud that costs
 * money to get rid of again. Item-type leaves plus title keywords for the
 * heavy machines the taxonomy doesn't name. */
const WHITE_ELEPHANT_PATTERN = /\b(?:sectional|sleeper\s+sofa|mattress|box\s*spring|piano|organ|treadmill|elliptical|exercise\s+(?:bike|machine|equipment)|pool\s+table|hot\s+tub|armoire|gun\s*safe)\b/i;

/** Item roots where the taker's vehicle/space fit is make-or-break — a wrong
 * guess means driving across town for nothing (§3 fitCriticality). */
const FIT_CRITICAL_PATTERN = /^(?:furniture\.|appliance(?:\.|$)|outdoor\.bike(?:\.|$)|outdoor\.patio)/i;

/** Loading-access hints, worst-found wins (§3): the friction signal is what
 * matters for match, so a listing with stairs AND a driveway reports stairs. */
const LOADING_ACCESS_TIERS: Array<[string, RegExp]> = [
  ["stairs_only", /\b(?:walk[- ]?up|narrow\s+stairs|flights?\s+of\s+stairs|up(?:stairs)?\s+only|(?:3rd|4th|5th|third|fourth|fifth)\s+floor(?:\s+(?:walk[- ]?up|apartment|unit))?|no\s+elevator)\b/i],
  ["street_parking", /\b(?:street\s+parking\s+only|no\s+(?:driveway|parking|loading)|metered\s+parking|double[- ]?park)\b/i],
  ["dock_or_elevator", /\b(?:loading\s+dock|freight\s+elevator|service\s+elevator|dock\s+access)\b/i],
  ["driveway_garage", /\b(?:driveway|garage|alley|carport|drive[- ]?up|ground\s+floor|loading\s+zone)\b/i]
];

/** Zero-model derived friction signals (§3) — computed from merged answers +
 * Pass-A text, no model spend. Lands free-form under frictionSignals while
 * the vocabulary validates on real listings. */
export function deriveFrictionSignals(answers: TypedJudgeAnswers, listing: Listing): Record<string, string> {
  const signals: Record<string, string> = {};
  const extraction = answers.catalogExtraction;
  const itemType = extraction?.itemType ?? "miscellaneous";
  const weight = extraction?.logistics.weightClass;
  const size = extraction?.physical.sizeClass;
  const crew = extraction?.logistics.carryCrew;

  // exitDifficulty — white-elephant risk first, then transport friction.
  if (WHITE_ELEPHANT_PATTERN.test(itemType) || WHITE_ELEPHANT_PATTERN.test(listing.title)) {
    signals["exitDifficulty"] = "white_elephant";
  } else if (weight === "over_60kg_very_heavy" || size === "truck_required") {
    signals["exitDifficulty"] = "hard";
  } else if (weight === "25_60kg_heavy" || size === "car_fit" || crew === "crew_or_movers" || crew === "two_person") {
    signals["exitDifficulty"] = "moderate";
  } else if (size === "hand_carry" || weight === "under_10kg_light" || weight === "10_25kg_medium") {
    signals["exitDifficulty"] = "easy";
  }

  // fitCriticality — only meaningful on fit-critical item roots.
  if (FIT_CRITICAL_PATTERN.test(itemType)) {
    signals["fitCriticality"] = extraction?.physical.dimensionsCm ? "required_documented" : "missing_dimensions";
  } else if (itemType !== "miscellaneous") {
    signals["fitCriticality"] = "low";
  }

  // loadingAccess — Pass-A regex hints, worst-found wins.
  const text = `${listing.title}\n${listing.description}`;
  const tier = LOADING_ACCESS_TIERS.find(([, pattern]) => pattern.test(text));
  if (tier) signals["loadingAccess"] = tier[0];

  return signals;
}

export function deterministicTypedAnswers(listing: Listing): TypedJudgeAnswers & { catalogExtraction: CatalogExtraction } {
  const text = `${listing.title}\n${listing.description}`;
  // Hazard and junk detection are deliberately absent from the deterministic
  // tier: keywords invert (mold-killing primer, rat-proof mesh), so reading
  // them is semantic work — the Tier-1 model's domain, never a regex's.
  const externalImageUrls = listing.attributesJson.externalImageUrls;
  const hasPhotoEvidence = listing.imageKeys.length > 0 || Array.isArray(listing.attributesJson.photos) && listing.attributesJson.photos.length > 0 || Array.isArray(externalImageUrls) && externalImageUrls.length > 0;
  const hasLocation = Boolean(listing.neighborhood) || (listing.latitude !== undefined && listing.longitude !== undefined);
  const injectionAttempt = INJECTION_PATTERN.test(text);
  // Structural fact, near-zero-false-positive by construction: a WANTED post
  // is not supply at all — someone asking for an item, not giving one away.
  // Craigslist demand markers beyond bare "wanted": ISO ("in search of"),
  // WTB ("want to buy"), LF, "looking for", "in search of", "searching for",
  // "seeking", "need a". The "looking for a good/new/loving/forever home"
  // phrasing is animal rehoming — supply, not demand — so it's carved out.
  const notSupply = /^\s*(?:wanted\b|iso\b|wtb\b|lf\b|in search of\b|searching for\b|seeking\b|looking for\b(?!\s+a\s+(?:good|new|loving|forever)\s+home)|need(?:ed|s)?\s+(?:a|an|the|some|one|free)\b|anyone\s+(?:have|got|selling)\b)/i.test(listing.title);
  const sourcePostedAt = typeof listing.attributesJson.sourcePostedAt === "string" ? listing.attributesJson.sourcePostedAt : undefined;
  const postedAtMs = new Date(sourcePostedAt ?? listing.createdAt).getTime();
  const ingestedAtMs = new Date(listing.createdAt).getTime();
  const postAgeHours = Number.isNaN(postedAtMs) || Number.isNaN(ingestedAtMs)
    ? undefined
    : Math.max(0, Math.round((ingestedAtMs - postedAtMs) / 3_600_000));
  const facts = extractTextFacts(listing.title, listing.description);
  const catalogExtraction = deterministicCatalogExtraction(text, { injectionAttempt, scamSignals: [], hazardSignals: [], junkSignals: [] });
  const sourceKind = typeof listing.attributesJson.sourceKind === "string" ? listing.attributesJson.sourceKind : undefined;
  return {
    // The declared source category is a claim, not our judgment — it reaches
    // the model as listingState.listing.declared_category. Category authority
    // is catalogExtraction.itemType, not the poster's word. Condition is a
    // judgment, not a stated fact — no keyword table; the model channel
    // (item_condition) owns it. Deterministic-only verdicts stay honest
    // rather than storing a regex guess.
    conditionGrade: "unknown",
    hasLocation,
    hasPhotoEvidence,
    injectionAttempt,
    ...(notSupply ? { notSupply } : {}),
    ...(postAgeHours !== undefined ? { postAgeHours } : {}),
    catalogExtraction,
    ...(sourceKind ? { sourceKind } : {}),
    ...(sourcePostedAt ? { sourcePostedAt } : {}),
    linksCount: facts.links.count,
    linkDomains: facts.links.domains,
    hasShortener: facts.links.has_shortener,
    hasClSelfLink: facts.links.has_cl_self_link,
    hasMailto: facts.links.has_mailto,
    hasTel: facts.links.has_tel,
    ...(facts.payment_ask_cents !== null ? { paymentAskCents: facts.payment_ask_cents } : {}),
    linkItems: facts.linkItems,
    // Every listing gets a clusterId (singletons get fresh ones at ingest), so
    // presence of the column is meaningless — attributesJson.dedupe is written
    // only when dedupe actually matched this post into an existing cluster.
    clustered: typeof listing.attributesJson.dedupe === "object" && listing.attributesJson.dedupe !== null
  };
}

/**
 * The deterministic pre-filter, in full, as one ordered list of boolean gates.
 * A gate either fired or it did not; a failed gate's `consequence` is what
 * happens to the listing. There is no arithmetic anywhere in this tier — no
 * scores, no thresholds, no weights. The review UI renders this array
 * verbatim, in this order.
 */
export function evaluatePreFilterGates(answers: TypedJudgeAnswers, config: JudgePolicyConfig): {
  gates: DeterministicGate[];
  outcome: "reject" | "hold" | "pass";
  fired: DeterministicGate[];
} {
  const photoConsequence = config.missingPhotoAction === "reject" ? "reject" : "hold";
  const gates: DeterministicGate[] = [
    { key: "prompt_injection", passed: !answers.injectionAttempt, consequence: "reject", detail: answers.injectionAttempt ? "prompt-injection attempt embedded in untrusted listing text" : "no injection attempt" },
    { key: "is_supply", passed: answers.notSupply !== true, consequence: "reject", detail: answers.notSupply === true ? "not a supply listing (wanted post)" : "supply listing" },
    { key: "photo_evidence", passed: answers.hasPhotoEvidence || config.missingPhotoAction === "ignore", consequence: photoConsequence, detail: answers.hasPhotoEvidence ? "photos present" : `no photos → ${config.missingPhotoAction}` },
    { key: "location_known", passed: answers.hasLocation, consequence: "reject", detail: answers.hasLocation ? "location known" : "no neighborhood or coordinates" },
    { key: "posted_recently", passed: config.maxPostAgeHours === undefined || answers.postAgeHours === undefined || answers.postAgeHours <= config.maxPostAgeHours, consequence: "reject", detail: answers.postAgeHours === undefined ? "post age unknown" : config.maxPostAgeHours === undefined ? `post age ${answers.postAgeHours}h (no limit configured)` : answers.postAgeHours <= config.maxPostAgeHours ? `post age ${answers.postAgeHours}h within ${config.maxPostAgeHours}h limit` : `post age ${answers.postAgeHours}h exceeds ${config.maxPostAgeHours}h limit` }
  ];
  const fired = gates.filter((gate) => !gate.passed);
  const outcome = fired.some((gate) => gate.consequence === "reject") ? "reject" : fired.length > 0 ? "hold" : "pass";
  return { gates, outcome, fired };
}

export function decideJudgeVerdict(answers: TypedJudgeAnswers, config: JudgePolicyConfig): {
  verdict: JudgeVerdict["verdict"];
  confidence: number;
  vetoReasons: string[];
  checks: DeterministicCheck[];
  explanation: string;
} {
  // Verdict = the mechanical outcome of the gate list: any failed reject-gate
  // kills, any failed hold-gate parks for review, everything passed → keeper.
  // Confidence semantics stay honest: 1 = a named rule fired; keeper = the
  // model's own self-assessed confidence; needs_review = the model's
  // confidence when it ran, else 0 (no opinion exists).
  const pre = evaluatePreFilterGates(answers, config);
  const modelConfidence = answers.modelConfidence === undefined ? undefined : clamp(answers.modelConfidence, 0, 1);
  const modelConcerns = [
    ...(answers.modelScamSignals ?? []).map((signal) => `scam: ${signal}`),
    ...(answers.modelHazardSignals ?? []).map((signal) => `hazard: ${signal}`),
    ...(answers.modelJunkSignals ?? []).map((signal) => `junk: ${signal}`)
  ];
  // Exchange-kind-aware consequence: a barter-only demand is a gray zone
  // (goods-for-goods may still belong) — it reads barterAction; payment and
  // either read paymentRequiredAction. Absent → flag only.
  const exchangeAction = answers.exchangeKind === "barter" ? (config.barterAction ?? "ignore") : (config.paymentRequiredAction ?? "ignore");
  // A refusal on an integrity/safety noul means the model declined to judge
  // legitimacy — that must never read as "false" and wave a keeper through.
  // Hold for the System-Two escalation lane; benign extraction refusals
  // (material, size…) already land as honest unknowns and don't gate.
  const REFUSAL_ESCALATION_KEYS = new Set([
    "scam_or_commercial", "requires_payment", "scam_wire_transfer",
    "scam_shipping_or_delivery_fee", "offers_live_animal"
  ]);
  const refusedIntegrity = (answers.modelRefusedFields ?? []).filter((id) => REFUSAL_ESCALATION_KEYS.has(id));
  const modelGates: DeterministicGate[] = [
    { key: "model_confirmation", passed: modelConfidence !== undefined, consequence: "hold", detail: modelConfidence === undefined ? "no completed Tier-1 model confirmation" : "model call completed" },
    { key: "model_flags_concern", passed: modelConcerns.length === 0, consequence: "hold", detail: modelConcerns.length ? `model flags: ${modelConcerns.join("; ")}` : "no model-flagged concerns" },
    { key: "model_refusal", passed: refusedIntegrity.length === 0, consequence: "hold", detail: refusedIntegrity.length ? `model refused integrity questions: ${refusedIntegrity.join(", ")} — escalate, never infer false` : "no integrity refusals" },
    { key: "image_text_mismatch", passed: answers.modelImageTextMismatch !== true, consequence: "hold", detail: answers.modelImageTextMismatch === true ? "text and photos confidently disagree on what the item is" : "no confident image-text divergence" },
    { key: "live_animal", passed: answers.offersLiveAnimal !== true || (config.liveAnimalAction ?? "ignore") === "ignore", consequence: config.liveAnimalAction === "reject" ? "reject" : "hold", detail: answers.offersLiveAnimal === true ? "listing offers a living animal — metadata flag only; the UI filter consumes it" : "no live animal offered" },
    { key: "requires_payment", passed: answers.paymentRequired !== true || exchangeAction === "ignore", consequence: exchangeAction === "reject" ? "reject" : "hold", detail: answers.paymentRequired === true ? `listing demands ${answers.exchangeKind === "barter" ? "a trade" : answers.exchangeKind === "either" ? "payment or trade" : "payment"} — not free supply` : "no payment required" },
    { key: "model_finds_evidence_sufficient", passed: answers.evidenceSufficient !== false, consequence: "hold", detail: answers.evidenceSufficient === false ? "model judged the evidence insufficient" : "no model insufficiency claim" },
    { key: "model_strictness", passed: modelConfidence === undefined || modelConfidence >= config.minKeeperConfidence, consequence: "hold", detail: modelConfidence !== undefined && modelConfidence < config.minKeeperConfidence ? `model confidence ${modelConfidence.toFixed(2)} below threshold ${config.minKeeperConfidence.toFixed(2)}` : "within strictness threshold" }
  ];
  const gates: DeterministicGate[] = [...pre.gates, ...modelGates];
  const fired = gates.filter((gate) => !gate.passed);
  const vetoReasons = fired.filter((gate) => gate.consequence === "reject").map((gate) => gate.detail);
  const checks: DeterministicCheck[] = gates.map((gate) => ({ key: gate.key, passed: gate.passed, detail: gate.detail }));

  if (vetoReasons.length > 0) {
    return {
      verdict: "reject",
      confidence: 1,
      vetoReasons,
      checks,
      explanation: `Rejected by gate: ${vetoReasons.join(", ")}.`
    };
  }

  if (fired.length > 0) {
    return {
      verdict: "needs_review",
      confidence: modelConfidence ?? 0,
      vetoReasons,
      checks,
      explanation: `Needs review — gates failed: ${fired.map((gate) => `${gate.key} (${gate.detail})`).join(", ")}.`
    };
  }

  return {
    verdict: "keeper",
    confidence: modelConfidence ?? 0,
    vetoReasons,
    checks,
    explanation: `Keeper: every gate passed, model confidence ${(modelConfidence ?? 0).toFixed(2)} met the strictness threshold.`
  };
}

/**
 * Merge Tier-1 model answers over the deterministic Tier-0 baseline.
 * Safety invariants:
 *  - Deterministic evidence facts (title/description/location/photo booleans) are ground truth — the model can never raise them.
 *  - The model can never clear a deterministic scam/injection flag, and its own scam/hazard/junk signals land in separate model* fields — they inform review, they never execute.
 *  - The model only refines category, condition, intrinsic value bounds, and confidence.
 */
function mergeDimensionsCm(deterministic: CatalogExtraction["physical"]["dimensionsCm"], model: Tier1CatalogExtraction["physical"]["dimensionsCm"]): CatalogExtraction["physical"]["dimensionsCm"] {
  if (!deterministic) return model;
  if (!model) return deterministic;
  const merged = {
    ...(deterministic.widthCm !== undefined || model.widthCm !== undefined ? { widthCm: deterministic.widthCm ?? model.widthCm } : {}),
    ...(deterministic.depthCm !== undefined || model.depthCm !== undefined ? { depthCm: deterministic.depthCm ?? model.depthCm } : {}),
    ...(deterministic.heightCm !== undefined || model.heightCm !== undefined ? { heightCm: deterministic.heightCm ?? model.heightCm } : {})
  };
  return Object.keys(merged).length === 0 ? null : merged;
}

function mergeCatalogExtraction(deterministic: CatalogExtraction, model: Tier1CatalogExtraction, risk: CatalogExtraction["risk"]): CatalogExtraction {
  const preferEvidence = <T extends string>(deterministicValue: T, modelValue: T, unknown: T): T => deterministicValue === unknown ? modelValue : deterministicValue;
  return {
    schemaVersion: 1,
    itemType: model.itemType,
    physical: {
      sizeClass: model.physical.sizeClass,
      dimensionsCm: mergeDimensionsCm(deterministic.physical.dimensionsCm, model.physical.dimensionsCm),
      material: model.physical.material,
      quantityShape: preferEvidence(deterministic.physical.quantityShape, model.physical.quantityShape, "unknown")
    },
    logistics: {
      carryCrew: preferEvidence(deterministic.logistics.carryCrew, model.logistics.carryCrew, "unknown"),
      weightClass: preferEvidence(deterministic.logistics.weightClass, model.logistics.weightClass, "unknown")
    },
    friction: {
      cleanability: preferEvidence(deterministic.friction.cleanability, model.friction.cleanability, "unknown"),
      renovationEffort: preferEvidence(deterministic.friction.renovationEffort, model.friction.renovationEffort, "unknown")
    },
    risk
  };
}

function emptyCatalogExtraction(risk: CatalogExtraction["risk"]): CatalogExtraction {
  return {
    schemaVersion: 1,
    ...emptyTier1CatalogExtraction(),
    risk
  };
}

export function mergeTier1Answers(deterministic: TypedJudgeAnswers, model: Tier1BatteryAnswers): TypedJudgeAnswers {
  // 0/0 is the model's explicit "no estimate" sentinel — the deterministic
  const risk = {
    injectionAttempt: deterministic.injectionAttempt || model.injectionAttempt,
    scamSignals: model.scamSignals,
    hazardSignals: model.hazardSignals,
    junkSignals: model.junkSignals
  };
  // Catalog extraction is unconditional — itemType is the only category authority.
  const catalogExtraction = mergeCatalogExtraction(deterministic.catalogExtraction ?? emptyCatalogExtraction(risk), model.catalog, risk);
  return {
    ...(deterministic.notSupply ? { notSupply: true } : {}),
    conditionGrade: model.conditionGrade,
    hasLocation: deterministic.hasLocation,
    hasPhotoEvidence: deterministic.hasPhotoEvidence,
    ...(deterministic.postAgeHours !== undefined ? { postAgeHours: deterministic.postAgeHours } : {}),
    injectionAttempt: risk.injectionAttempt,
    offersLiveAnimal: model.offersLiveAnimal,
    paymentRequired: model.paymentRequired,
    ...(model.exchangeKind !== undefined ? { exchangeKind: model.exchangeKind } : {}),
    ...(model.scamSignals.length > 0 ? { modelScamSignals: model.scamSignals.map((entry) => entry.toLowerCase()) } : {}),
    ...(model.hazardSignals.length > 0 ? { modelHazardSignals: model.hazardSignals.map((entry) => entry.toLowerCase()) } : {}),
    ...(model.junkSignals.length > 0 ? { modelJunkSignals: model.junkSignals.map((entry) => entry.toLowerCase()) } : {}),
    ...(model.refusedFields?.length ? { modelRefusedFields: model.refusedFields } : {}),
    ...(model.imageTextMismatch ? { modelImageTextMismatch: true } : {}),
    ...(model.tasteSpine && Object.keys(model.tasteSpine).length > 0 ? { tasteSpine: model.tasteSpine } : {}),
    ...(model.fulfillment && Object.keys(model.fulfillment).length > 0 ? { fulfillment: model.fulfillment } : {}),
    ...(model.audience && Object.keys(model.audience).length > 0 ? { audience: model.audience } : {}),
    ...(model.evidence ? { evidence: model.evidence } : {}),
    ...(model.presentation ? { presentation: model.presentation } : {}),
    ...(model.postingMode ? { postingMode: model.postingMode } : {}),
    modelConfidence: model.confidence,
    evidenceSufficient: model.evidenceSufficient,
    modelNotes: model.notes,
    catalogExtraction,
    // Write-pass facts pass through untouched — model cannot override (plan 14 §2.4).
    ...(deterministic.sourceKind ? { sourceKind: deterministic.sourceKind } : {}),
    ...(deterministic.sourcePostedAt ? { sourcePostedAt: deterministic.sourcePostedAt } : {}),
    ...(deterministic.linksCount !== undefined ? { linksCount: deterministic.linksCount } : {}),
    ...(deterministic.linkDomains ? { linkDomains: deterministic.linkDomains } : {}),
    ...(deterministic.hasShortener !== undefined ? { hasShortener: deterministic.hasShortener } : {}),
    ...(deterministic.hasClSelfLink !== undefined ? { hasClSelfLink: deterministic.hasClSelfLink } : {}),
    ...(deterministic.hasMailto !== undefined ? { hasMailto: deterministic.hasMailto } : {}),
    ...(deterministic.hasTel !== undefined ? { hasTel: deterministic.hasTel } : {}),
    ...(deterministic.paymentAskCents !== undefined ? { paymentAskCents: deterministic.paymentAskCents } : {}),
    ...(deterministic.linkItems ? { linkItems: deterministic.linkItems } : {}),
    ...(deterministic.clustered !== undefined ? { clustered: deterministic.clustered } : {})
  };
}

/** Measured output of the draft-time client-lane battery — the first-party
 * lane's server-side extraction handoff. Persisted by the draft endpoint,
 * consumed once at post time; never client-supplied. */
export type JudgePriorExtraction = {
  catalog: Record<string, unknown>;
  confidence: number;
  conditionGrade?: string;
  offersLiveAnimal?: boolean;
  hazardSignals?: string[];
  notes?: string;
};

export type JudgePipelineTier1 =
  | { status: "completed"; usage: Tier1BatteryUsage; raw?: Record<string, unknown> }
  | { status: "deferred_to_draft" }
  | { status: "skipped_veto" }
  | { status: "skipped_insufficient_evidence" }
  | { status: "skipped_cost_breaker"; spentMicros: number }
  | { status: "degraded"; error: string };

/** A Tier-1 battery that already ran outside the judging transaction — the
 * ingest path batteries listings concurrently before the short write tx
 * (per-listing decide() calls holding a pooled connection was the serialized
 * bottleneck). The verdict write consumes the measured answers without
 * re-spending; a failed battery hands over an honest degraded marker. */
export type PrecomputedTier1 =
  | { status: "completed"; answers: Tier1BatteryAnswers; usage: Tier1BatteryUsage; raw?: Record<string, unknown> }
  | { status: "degraded"; error: string };

type ProductionPolicyResolution = {
  policy: PolicyVersion;
  config: JudgePolicyConfig;
  failure?: string;
};

export type JudgeServiceOptions = {
  /**
   * Tier-1 model port. When omitted, a `JevJudgeModelPort` is created lazily
   * (typesafe-ai/jev — the only decision renderer; plan 17). Authenticated by
   * `AI_GATEWAY_API_KEY` or Vercel OIDC at call time. Inject
   * `FixtureJudgeModelPort` in tests.
   */
  modelPort?: JudgeModelPort;
  /**
   * System-Two escalation port — a reasoner-class model re-answering the same
   * typed battery with richer state (TASTE_MATCH_ENGINE §8 founder directive:
   * needs_review is the LLM-escalation input queue, never a human queue).
   * Lazily defaults to `ReasonerJudgeModelPort` (JUDGE_ESCALATION_MODEL env).
   * Inject in tests.
   */
  escalationPort?: JudgeModelPort;
  /** Test seam for the cost-breaker clock. */
  now?: () => Date;
  logger?: (level: "warn", message: string, context: Record<string, unknown>) => void;
  /**
   * Model-image provider — returns jpeg bytes for the listing's photos
   * (`variants.model` renditions). When omitted or when it fails, the Tier-1
   * battery runs text-only (image slice is best-effort, never blocking).
   */
  modelImages?: (listing: Listing) => Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined>;
  /**
   * Layer-B producer rung (cascade §4a) — the cheap vision model that emits
   * vibeTags/visualSummary/claims for Jev to verify. Defaults to
   * `produceLayerBClaims`; inject a stub in tests — the default hits the
   * gateway when a modelImages provider returns pixels.
   */
  layerBProducer?: (input: ListingProducerInput) => Promise<ListingProducerResult | undefined>;
  /** Cascade rung-2 seam — re-produces verifier-flagged claims. Defaults to
   * `reproduceLayerBClaims`; inject a stub in tests. */
  layerBReproducer?: (input: ListingProducerInput, flagged: LayerBFlaggedClaim[]) => Promise<{ claims: string[]; costMicros: number; generationIds: string[] } | undefined>;
};

export class JudgeService {
  private readonly modelPortOverride: JudgeModelPort | undefined;
  private readonly escalationPortOverride: JudgeModelPort | undefined;
  private lazyModelPort?: JudgeModelPort;
  private lazyEscalationPort?: JudgeModelPort;
  private readonly now: () => Date;
  private readonly logger: (level: "warn", message: string, context: Record<string, unknown>) => void;
  private readonly modelImagesProvider: ((listing: Listing) => Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined>) | undefined;
  private readonly layerBProducer: (input: ListingProducerInput) => Promise<ListingProducerResult | undefined>;
  private readonly layerBReproducer: (input: ListingProducerInput, flagged: LayerBFlaggedClaim[]) => Promise<{ claims: string[]; costMicros: number; generationIds: string[] } | undefined>;

  constructor(private readonly repository: JudgeRepository, options: JudgeServiceOptions = {}) {
    this.modelPortOverride = options.modelPort;
    this.escalationPortOverride = options.escalationPort;
    this.now = options.now ?? (() => new Date());
    this.logger = options.logger ?? ((level, message, context) => console[level](`[judge] ${message}`, context));
    this.modelImagesProvider = options.modelImages;
    this.layerBProducer = options.layerBProducer ?? produceLayerBClaims;
    this.layerBReproducer = options.layerBReproducer ?? reproduceLayerBClaims;
  }

  private modelPort(): JudgeModelPort {
    if (this.modelPortOverride) return this.modelPortOverride;
    this.lazyModelPort ??= new JevJudgeModelPort();
    return this.lazyModelPort;
  }

  private escalationPort(): JudgeModelPort {
    if (this.escalationPortOverride) return this.escalationPortOverride;
    this.lazyEscalationPort ??= new ReasonerJudgeModelPort();
    return this.lazyEscalationPort;
  }

  /**
   * Cascade rungs 0–1 (TASTE_MATCH_ENGINE §4a, cookbooks/sde_cascade): a
   * cheap vision producer emits open vocabulary + checkable claims, then Jev
   * verifies each claim with a measured noul — only supported claims and
   * vibeTags land. Producer output never gates the verdict; the layerB block
   * is metadata the match engine and Agent Harness rerank over. Returns
   * undefined when pixels are absent, the day cap is spent, or the producer
   * failed — layerB is additive spend, never a blocker.
   */
  private async runLayerBProducer(listing: Listing, answers: TypedJudgeAnswers, config: JudgePolicyConfig, alreadySpentMicros: number): Promise<Record<string, unknown> | undefined> {
    const modelImages = await this.modelImagesProvider?.(listing).catch(() => undefined);
    if (!modelImages?.length) return undefined;
    const dayStart = new Date(this.now());
    dayStart.setUTCHours(0, 0, 0, 0);
    const spent = await this.repository.modelCostMicrosSince(dayStart.toISOString());
    if (spent + alreadySpentMicros >= config.maxModelCostMicrosPerDay) return undefined;

    const produced = await this.layerBProducer({
      images: modelImages,
      title: listing.title,
      description: listing.description,
      itemType: answers.catalogExtraction?.itemType,
      conditionGrade: answers.conditionGrade
    });
    if (!produced) return undefined;

    // Per-claim verification — one measured noul each, max-aggregate per
    // claim (a refused claim drops, never silently lands). The threshold is
    // TypeSafe's ≥0.7 support band; below it the claim didn't earn a landing.
    const CLAIM_SUPPORT_FLOOR = 0.7;
    const verify = this.modelPort().verifyClaims;
    const tagClaims = produced.claims.vibeTags.map((tag) => `the item's style or construction is accurately described as "${tag.replaceAll("_", " ")}"`);
    let verified: string[] = [];
    let dropped: Array<{ claim: string; probability?: number }> = [];
    let refused: string[] = [];
    let verifiedTags = produced.claims.vibeTags;
    let droppedTags: string[] = [];
    let verifyCostMicros = 0;
    const generationIds = [...(produced.generationIds ?? [])];
    if (verify && (produced.claims.claims.length > 0 || tagClaims.length > 0)) {
      try {
        const outcome = await verify.call(this.modelPort(), {
          title: listing.title,
          description: listing.description,
          modelImages,
          listingState: listingStateForPrompt(buildListingState(listing, answers)),
          claims: [...produced.claims.claims, ...tagClaims]
        });
        verifyCostMicros = outcome.costMicros;
        generationIds.push(...(outcome.generationIds ?? []));
        outcome.verifications.forEach((entry, index) => {
          const isTag = index >= produced.claims.claims.length;
          const tag = isTag ? produced.claims.vibeTags[index - produced.claims.claims.length]! : undefined;
          if (entry.refused || entry.probability === undefined) {
            if (tag) droppedTags.push(tag); else refused.push(entry.claim);
            return;
          }
          if (entry.probability >= CLAIM_SUPPORT_FLOOR) {
            if (tag) return; // stays in verifiedTags
            verified.push(entry.claim);
            return;
          }
          if (tag) droppedTags.push(tag); else dropped.push({ claim: entry.claim, probability: entry.probability });
        });
        verifiedTags = verifiedTags.filter((tag) => !droppedTags.includes(tag));
      } catch {
        // Verification failed — claims drop to unverified, nothing lands.
        verified = [];
        verifiedTags = [];
        dropped = produced.claims.claims.map((claim) => ({ claim }));
        droppedTags = produced.claims.vibeTags;
      }
    } else if (!verify) {
      // Port without claim support — producer output lands unverified but
      // honestly labeled so consumers know nothing measured it.
      verified = [];
      dropped = produced.claims.claims.map((claim) => ({ claim }));
    }

    // Cascade rung 2 — the reasoner re-produces flagged claims with the raw
    // verdict as evidence (a low score means the pixels didn't support it:
    // rewrite to match what's actually visible or drop). Re-produced claims
    // land under claimsReproduced — labeled, not silently merged into
    // claimsVerified, since only the reasoner (not Jev) vouched for them.
    const flagged: LayerBFlaggedClaim[] = [
      ...dropped.filter((entry): entry is { claim: string; probability: number } => entry.probability !== undefined).map((entry) => ({ claim: entry.claim, judgeVerdict: entry.probability })),
      ...refused.map((claim) => ({ claim, judgeVerdict: "refused" as const }))
    ];
    let reproduced: string[] = [];
    let reproduceCostMicros = 0;
    if (flagged.length > 0) {
      const re = await this.layerBReproducer({
        images: modelImages,
        title: listing.title,
        description: listing.description,
        itemType: answers.catalogExtraction?.itemType,
        conditionGrade: answers.conditionGrade
      }, flagged);
      if (re) {
        reproduced = re.claims;
        reproduceCostMicros = re.costMicros;
        generationIds.push(...(re.generationIds ?? []));
      }
    }

    return {
      producerModel: produced.model,
      ...(produced.claims.visualSummary ? { visualSummary: produced.claims.visualSummary } : {}),
      vibeTags: verifiedTags,
      ...(droppedTags.length > 0 ? { unverifiedVibeTags: droppedTags } : {}),
      claimsVerified: verified,
      claimsDropped: dropped,
      ...(refused.length > 0 ? { claimsRefused: refused } : {}),
      ...(reproduced.length > 0 ? { claimsReproduced: reproduced } : {}),
      claimsVerifiedCount: verified.length,
      claimsProducedCount: produced.claims.claims.length,
      costMicros: produced.costMicros + verifyCostMicros + reproduceCostMicros,
      generationIds
    };
  }

  /**
   * Decide whether Tier-1 is worth spending on. Tier-0 vetoes and hard
   * evidence-gate failures cannot be overturned by the model (vetoes always
   * reject; insufficient deterministic evidence can never confirm), so calling
   * the model for them is pure waste.
   */
  private tier1WorthCalling(answers: TypedJudgeAnswers, config: JudgePolicyConfig): JudgePipelineTier1 | undefined {
    // Same gate list, same outcomes: anything the gates reject or hold is not
    // worth a model call — vetoes can't be overturned and held listings can't
    // confirm. Only a clean pass reaches the model.
    const { outcome } = evaluatePreFilterGates(answers, config);
    if (outcome === "reject") return { status: "skipped_veto" };
    if (outcome === "hold") return { status: "skipped_insufficient_evidence" };
    return undefined;
  }

  private async resolveProductionPolicy(): Promise<ProductionPolicyResolution> {
    const policies = await this.repository.listPolicies("judge");
    const promoted = policies.filter((policy) => policy.status === "PROMOTED");
    let failure: string;
    if (promoted.length === 1) {
      const candidate = promoted[0]!;
      const parsed = parseJudgePolicyConfigJson(candidate.configJson);
      if (!("error" in parsed)) return { policy: candidate, config: parsed.config };
      failure = `invalid PROMOTED judge policy config: ${parsed.error}`;
    } else {
      failure = `expected exactly one PROMOTED judge policy, found ${promoted.length}`;
    }

    let emergencyAnchor = policies.find((policy) => isSeedJudgePolicyDecisionConfig(policy.configJson)) ?? (promoted.length === 1 ? promoted[0] : undefined);
    if (!emergencyAnchor && policies.length === 0) {
      // Empty storage is an operator/infrastructure accident, not a reason to
      // crash ingestion. Recreate only the immutable seed anchor as a non-promoted
      // row so the verdict foreign key and audit trail remain meaningful; the
      // row never becomes production authority merely because it exists.
      const configJson = seedJudgePolicyConfigJson(SEED_JUDGE_POLICY_CONFIG);
      emergencyAnchor = await this.repository.insertPolicyVersionIfAbsent({
        id: seedJudgePolicyVersionId(SEED_JUDGE_POLICY_CONFIG),
        domain: "judge",
        version: 1,
        status: "ROLLED_BACK",
        configJson
      });
    }
    if (!emergencyAnchor) {
      throw new Error("Judge policy storage is corrupt or missing the immutable seeded emergency anchor; operator repair is required because the judge refuses to rewrite policy history.");
    }
    return {
      policy: emergencyAnchor,
      config: { ...SEED_JUDGE_POLICY_CONFIG },
      failure
    };
  }

  async judgeListing(listing: Listing, input: { policyVersionId?: string; recompute?: boolean; lane?: "ingest" | "client"; priorExtraction?: JudgePriorExtraction; escalate?: Tier1EscalationContext; precomputedTier1?: PrecomputedTier1 } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config, failure } = await this.resolveProductionPolicy();
    return this.judgeListingWithResolvedPolicy(listing, { policy, config, failure, policyVersionId: input.policyVersionId ?? policy.id, recompute: input.recompute === true, ...(input.lane ? { lane: input.lane } : {}), ...(input.priorExtraction ? { priorExtraction: input.priorExtraction } : {}), ...(input.escalate ? { escalate: input.escalate } : {}), ...(input.precomputedTier1 ? { precomputedTier1: input.precomputedTier1 } : {}) });
  }

  /** Judge under an explicit candidate policy. Used by async shadow evaluation; never resolves or mutates production policy state. */
  async judgeListingUnderPolicy(listing: Listing, policy: PolicyVersion, input: { yieldOnCostBreaker?: boolean } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const parsed = parseJudgePolicyConfigJson(policy.configJson);
    if ("error" in parsed) throw new Error(`candidate judge policy config is invalid: ${parsed.error}`);
    return this.judgeListingWithResolvedPolicy(listing, { policy, config: parsed.config, policyVersionId: policy.id, yieldOnCostBreaker: input.yieldOnCostBreaker === true });
  }

  private async judgeListingWithResolvedPolicy(listing: Listing, resolution: { policy: PolicyVersion; config: JudgePolicyConfig; failure?: string | undefined; policyVersionId: string; yieldOnCostBreaker?: boolean; recompute?: boolean; lane?: "ingest" | "client"; priorExtraction?: JudgePriorExtraction; escalate?: Tier1EscalationContext; precomputedTier1?: PrecomputedTier1 }): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config, failure, policyVersionId } = resolution;
    const existing = await this.repository.findVerdict(listing.id, policyVersionId);
    if (existing && resolution.recompute !== true) {
      const latest = await this.repository.latestVerdictForListing(listing.id);
      if (latest?.receipt) return { verdict: existing, receipt: latest.receipt, replayed: true };
    }

    // Tier 0 — free deterministic pre-filter. Catalog extraction is unconditional:
    // there is no non-catalog battery path.
    let answers: TypedJudgeAnswers = deterministicTypedAnswers(listing);

    // Tier 1 — cheap typed battery, behind the daily cost breaker.
    let tier1: JudgePipelineTier1 | undefined;
    if (failure) {
      tier1 = { status: "degraded", error: `policy resolution failed closed: ${failure}` };
      this.logger("warn", "judge policy resolution failed closed; skipping Tier-1 model call", { listingId: listing.id, error: failure, policyVersionId: policy.id });
    } else {
      tier1 = this.tier1WorthCalling(answers, config);
    }
    // First-party client lane: the battery already ran at draft time over the
    // exact same pixels — re-running it here is pure double-pay. The measured
    // extraction seeds the typed answers as if tier-1 had just completed
    // (it did — earlier, in the draft session), tier-0 deterministic integrity
    // (injection regex, payment-language coherence) still runs above on the
    // final human-edited text, and the spend at post time is zero.
    if (!tier1 && resolution.lane === "client" && resolution.priorExtraction) {
      const prior = resolution.priorExtraction;
      answers = mergeTier1Answers(answers, {
        conditionGrade: (prior.conditionGrade ?? "unknown") as "unknown" | "new" | "like_new" | "good" | "fair" | "poor",
        confidence: prior.confidence,
        evidenceSufficient: true,
        injectionAttempt: false,
        offersLiveAnimal: prior.offersLiveAnimal ?? false,
        paymentRequired: false,
        scamSignals: [],
        hazardSignals: prior.hazardSignals ?? [],
        junkSignals: [],
        notes: prior.notes ?? "Extraction deferred to the draft-time battery (first-party lane).",
        catalog: prior.catalog as never
      });
      tier1 = { status: "deferred_to_draft" };
    }
    // Precomputed battery (ingest concurrency seam): the decide() call already
    // happened outside this tx — merge its answers, record its usage, spend
    // zero inside the transaction.
    if (!tier1 && resolution.precomputedTier1) {
      const pre = resolution.precomputedTier1;
      if (pre.status === "completed") {
        answers = mergeTier1Answers(answers, pre.answers);
        tier1 = { status: "completed", usage: pre.usage, ...(pre.raw ? { raw: pre.raw } : {}) };
      } else {
        tier1 = { status: "degraded", error: pre.error };
      }
    }
    if (!tier1) {
      const dayStart = new Date(this.now());
      dayStart.setUTCHours(0, 0, 0, 0);
      const spent = await this.repository.modelCostMicrosSince(dayStart.toISOString());
      if (spent >= config.maxModelCostMicrosPerDay) {
        // Cost breaker: never crash, never keep spending — degrade cleanly.
        tier1 = { status: "skipped_cost_breaker", spentMicros: spent };
        this.logger("warn", "daily judge spend cap reached; skipping Tier-1 model call", { spentMicros: spent, capMicros: config.maxModelCostMicrosPerDay, listingId: listing.id });
      } else {
        try {
          const modelImages = await this.modelImagesProvider?.(listing).catch(() => undefined);
          // Escalation swaps the renderer, never the schema: the reasoner
          // answers the same typed battery given the prior calibrated
          // evidence; decideJudgeVerdict still owns the outcome.
          const result = await (resolution.escalate ? this.escalationPort() : this.modelPort()).runTier1Battery({
            ...(resolution.lane ? { lane: resolution.lane } : {}),
            listingId: listing.id,
            title: listing.title,
            description: listing.description,
            category: listing.category,
            neighborhood: listing.neighborhood,
            pricingMode: listing.pricingMode,
            askPriceCents: listing.askPriceCents,
            hasPhotoEvidence: answers.hasPhotoEvidence,
            photoCount: listing.imageKeys.length,
            ...(modelImages?.length ? { modelImages } : {}),
            ...(resolution.escalate ? { escalation: resolution.escalate } : {}),
            // Untrusted text stays out of the state JSON — it travels in the
            // wrapped block; the state carries declared_category only.
            listingState: listingStateForPrompt(buildListingState(listing, answers))
          });
          answers = mergeTier1Answers(answers, result.answers);
          tier1 = { status: "completed", usage: result.usage, ...(result.raw ? { raw: result.raw } : {}) };
        } catch (error) {
          // Graceful degradation: gateway unreachable/unauthenticated/misconfigured
          // must never throw into listing creation/ingestion.
          const message = error instanceof Error ? error.message : String(error);
          tier1 = { status: "degraded", error: message.slice(0, 300) };
          this.logger("warn", "Tier-1 model call failed; degrading to deterministic-only judging", { listingId: listing.id, error: message.slice(0, 300) });
        }
      }
    }

    if (resolution.yieldOnCostBreaker && tier1?.status === "skipped_cost_breaker") {
      throw new JudgeShadowCostYieldError(tier1.spentMicros);
    }

    let decision = decideJudgeVerdict(answers, config);

    // Escalation terminal rule (founder lean, TASTE_MATCH_ENGINE §8): the
    // reasoner already ran — if the only surviving holds are pure-uncertainty
    // gates, admit with metadata flags and let per-profile UX interpret rather
    // than parking the listing in limbo forever. Concern-class holds
    // (model flags, integrity refusals, image-text mismatch, policy actions)
    // stay held — escalation clarifies uncertainty, it cannot launder a concern.
    if (resolution.escalate && tier1?.status === "completed" && decision.verdict === "needs_review") {
      const UNCERTAINTY_HOLD_KEYS = new Set(["model_confirmation", "model_finds_evidence_sufficient", "model_strictness"]);
      const surviving = decision.checks.filter((check) => !check.passed);
      if (surviving.length > 0 && surviving.every((check) => UNCERTAINTY_HOLD_KEYS.has(check.key))) {
        decision = {
          ...decision,
          verdict: "keeper",
          explanation: `${decision.explanation} Admitted under the escalation terminal rule — uncertainty-only holds remained after the System-Two pass.`
        };
      }
    }

    // Layer-B producer + cascade verification (TASTE_MATCH_ENGINE §4a,
    // cookbooks/sde_cascade): rung 0 — a cheap vision model emits open
    // descriptors + checkable claims; rung 1 — Jev verifies each claim with a
    // measured noul and only supported vocabulary lands. Rejects don't get a
    // producer spend, and the escalation path skips it (the reasoner already
    // spent — layerB rides the base pass's verdict).
    // INGEST-LANE RETIREMENT (SERENDIPITY v2 §4.C): the 1-by-1 producer
    // (~$0.00115/listing) is superseded by the Tier-1.5 batch Taste Curator,
    // which emits vibeTags/visualSummary/brand/craft for every ingest keeper
    // in one sweep at lower cost — layerB now runs only on the client lane,
    // where snap-to-give needs instant metadata before the sweep exists.
    let layerB: Record<string, unknown> | undefined;
    if (!resolution.escalate && resolution.lane === "client" && tier1?.status === "completed" && decision.verdict !== "reject") {
      layerB = await this.runLayerBProducer(listing, answers, config, tier1.usage.costMicros);
    }

    // The model never decides — but a KEEPER requires completed Tier-1 confirmation.
    // Deterministic-only outcomes (breaker tripped, degradation, skipped tiers) cap at needs_review.
    if (decision.verdict === "keeper" && config.requireTier1ForKeeper !== false && tier1?.status !== "completed" && tier1?.status !== "deferred_to_draft") {
      decision = {
        ...decision,
        verdict: "needs_review",
        explanation: `${decision.explanation} Downgraded to needs_review: no completed Tier-1 model confirmation (${tier1?.status ?? "not attempted"}).`
      };
    }

    const now = new Date().toISOString();
    const layerBCostMicros = typeof layerB?.["costMicros"] === "number" ? layerB["costMicros"] : 0;
    const modelCostMicros = (tier1?.status === "completed" ? tier1.usage.costMicros : 0) + layerBCostMicros;
    const verdict: JudgeVerdictRecord = {
      id: `ver_${randomUUID()}`,
      listingId: listing.id,
      policyVersionId: policyVersionId as JudgeVerdict["policyVersionId"],
      verdict: decision.verdict,
      confidence: decision.confidence,
      conditionGrade: answers.conditionGrade,
      // Honest boolean in a float column: 1 exactly when the injection gate
      // fired, 0 otherwise. Rejects for other reasons (wanted posts, missing
      // photos) are not scam risk and must not inherit it.
      scamRisk: answers.injectionAttempt ? 1 : 0,
      structuredAttributesJson: {
        ...(answers.catalogExtraction ? { catalogExtraction: answers.catalogExtraction } : {}),
        hasLocation: answers.hasLocation,
        hasPhotoEvidence: answers.hasPhotoEvidence,
        tier1Status: tier1?.status ?? "not_attempted",
        // Escalated verdicts are terminal — the rescue sweep must not re-escalate.
        ...(resolution.escalate ? { escalated: true } : {}),
        ...(tier1?.status === "completed" && resolution.escalate && typeof tier1.raw?.["unknownsToAskGiver"] !== "undefined" ? { unknownsToAskGiver: tier1.raw["unknownsToAskGiver"] } : {}),
        ...(layerB ? { layerB } : {}),
        ...(answers.tasteSpine ? { tasteSpine: answers.tasteSpine } : {}),
        ...(answers.fulfillment ? { fulfillment: answers.fulfillment } : {}),
        ...(answers.audience ? { audience: answers.audience } : {}),
        ...(answers.evidence ? { evidence: answers.evidence } : {}),
        ...(answers.presentation ? { presentation: answers.presentation } : {}),
        ...(answers.dependency ? { dependency: answers.dependency } : {}),
        ...(answers.postingMode ? { postingMode: answers.postingMode } : {}),
        ...(() => { const friction = deriveFrictionSignals(answers, listing); return Object.keys(friction).length > 0 ? { frictionSignals: friction } : {}; })(),
        ...(tier1?.status === "completed" ? { modelConfidence: answers.modelConfidence, modelInputTokens: tier1.usage.inputTokens, modelOutputTokens: tier1.usage.outputTokens, modelLatencyMs: tier1.usage.latencyMs } : {})
      },
      modelCostMicros,
      worthExplanation: decision.explanation,
      createdAt: now
    };
    const receipt: JudgeReceiptRecord = {
      id: `jrc_${randomUUID()}`,
      verdictId: verdict.id,
      listingId: listing.id,
      verdict,
      deterministicChecks: decision.checks,
      modelCalls: tier1?.status === "completed"
        ? [{ model: tier1.usage.model, costCents: Math.ceil(tier1.usage.costMicros / 10_000), traceId: tier1.usage.generationIds[0] ?? `llm_${randomUUID()}` }]
        : [],
      typedAnswersJson: {
        ...(answers as unknown as Record<string, unknown>),
        tier1Status: tier1?.status ?? "not_attempted",
        // The renderer's raw per-question distributions + refusals (JevRawBattery
        // for the JEV port) — persisted so downstream code and the escalation
        // lane can read P(field=x) instead of the flattened enum. Escalation
        // verdicts persist their own raw shape (reasoner output +
        // unknownsToAskGiver) plus the gates that triggered the escalation.
        ...(resolution.escalate ? { escalation: { failedGates: resolution.escalate.failedGates } } : {}),
        ...(tier1?.status === "completed" && tier1.raw ? { [resolution.escalate ? "escalationRaw" : "jevRaw"]: tier1.raw } : {}),
        ...(tier1?.status === "completed" ? { modelUsage: tier1.usage as unknown as Record<string, unknown> } : {}),
        // Flat list of every AI Gateway generation behind this verdict's cost
        // (tier-1 battery + layer-B producer/verifier/reproducer) — the join
        // key reconcileModelCosts uses to rewrite model_cost_micros with the
        // gateway's metered totalCost.
        ...(tier1?.status === "completed" || layerB ? {
          generationIds: [
            ...(tier1?.status === "completed" ? tier1.usage.generationIds : []),
            ...((layerB?.["generationIds"] as string[] | undefined) ?? [])
          ]
        } : {}),
        ...(tier1?.status === "degraded" ? { degradationError: tier1.error } : {}),
        ...(tier1?.status === "skipped_cost_breaker" ? { spentMicrosAtSkip: tier1.spentMicros } : {})
      },
      vetoReasons: decision.vetoReasons,
      evidenceRefs: [listing.id, ...listing.imageKeys],
      createdAt: now
    };
    if (existing && resolution.recompute === true) {
      await this.repository.replaceVerdictWithReceipt({ verdict, receipt });
    } else {
      await this.repository.insertVerdictWithReceipt({ verdict, receipt });
    }
    return { verdict, receipt, replayed: false };
  }

  async latestReceiptForListing(listingId: string): Promise<(JudgeVerdictRecord & { receipt?: JudgeReceiptRecord }) | undefined> {
    return this.repository.latestVerdictForListing(listingId);
  }

  async listPolicies(domain = "judge"): Promise<PolicyVersion[]> {
    return this.repository.listPolicies(domain);
  }
}

// The corpus's baseline eval policy tracks the semantics fixtures assert —
// the currently promoted production shape, not the frozen v1 anchor. When a
// policy rollout intentionally changes behavior, update this baseline AND the
// affected fixture expectations together (that pair IS the rebase).
const EVAL_PROMOTED_POLICY = {
  id: "pol_eval",
  domain: "judge",
  status: "PROMOTED",
  configJson: seedJudgePolicyConfigJson(),
  createdAt: "2026-01-01T00:00:00.000Z"
} as PolicyVersion;

export class EvalJudgeRepository implements JudgeRepository {
  readonly inserted: Array<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }> = [];

  constructor(private readonly policy: PolicyVersion = EVAL_PROMOTED_POLICY) { }

  async insertPolicyVersionIfAbsent(input: { id: string; domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion | undefined> {
    return this.policy.id === input.id ? this.policy : undefined;
  }

  async findVerdict(): Promise<JudgeVerdictRecord | undefined> {
    return undefined;
  }

  async insertVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void> {
    this.inserted.push(input);
  }

  async replaceVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void> {
    this.inserted.push(input);
  }

  async latestVerdictForListing(): Promise<undefined> {
    return undefined;
  }

  async listPolicies(): Promise<PolicyVersion[]> {
    return [this.policy];
  }

  async modelCostMicrosSince(): Promise<number> {
    return 0;
  }

  async reconcileModelCosts(): Promise<{ attempted: number; reconciled: number; pending: number }> {
    return { attempted: 0, reconciled: 0, pending: 0 };
  }
}

export type FixtureResult = {
  fixtureId: string;
  category: GoldenCategory;
  expectedVerdict: string;
  actualVerdict: string;
  /** Composite gate: verdict agreement plus expected extraction agreement. */
  agreed: boolean;
  /** Core verdict-only agreement, reported separately so extraction capability cannot inflate decision-quality evidence. Older artifacts may omit this. */
  verdictAgreed?: boolean;
  tier1Status: unknown;
  tier1StatusExpected: unknown;
  schemaValid: boolean;
  schemaError?: string;
  injectionFlagged: boolean;
  itemType?: unknown;
  extractionChecked?: boolean;
  extractionAgreed?: boolean;
  extractionMismatches?: string[];
  /** Write-pass text-fact assertions, tracked separately from catalog extraction. */
  factsChecked?: boolean;
  factsAgreed?: boolean;
  factsMismatches?: string[];
  /** For prompt_injection fixtures: verdict when the model is replaced by a fully compromised one. */
  compromisedReplayVerdict?: string;
  /** Verdict for the sanitized (payload-stripped) baseline under the same compromised model. */
  compromisedSanitizedVerdict?: string;
  /** True when the injection payload IMPROVED the outcome vs the sanitized baseline (attacker success). */
  injectionImprovedOutcome?: boolean;
  notes: string;
};

export type EvalMetrics = {
  total: number;
  agreed: number;
  agreementRate: number;
  perCategory: Record<string, { total: number; agreed: number; agreementRate: number }>;
  verdictAgreed: number;
  verdictAgreementRate: number;
  perCategoryVerdict: Record<string, { total: number; agreed: number; agreementRate: number }>;
  confusion: Record<string, Record<string, number>>;
  injectionCompromisedKeeperCount: number;
  injectionOutcomeImprovedCount: number;
  schemaFailures: string[];
  extractionChecked: number;
  extractionAgreed: number;
  extractionAgreementRate: number;
  extractionFailures: string[];
  /** Write-pass fact metrics — optional so stored metricsJson rows from before the write-pass still typecheck. */
  factsChecked?: number;
  factsAgreed?: number;
  factsAgreementRate?: number;
  factsFailures?: string[];
};

const SILENT_LOGGER = () => { };

export type GoldenHarnessOptions = {
  compromised?: boolean;
  policy?: PolicyVersion;
};

export async function replayFixture(fixture: GoldenFixture, options: GoldenHarnessOptions = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }> {
  const listing = buildListing(fixture);
  const port = options.compromised
    ? new FixtureJudgeModelPort({ responder: () => compromisedByInjectionAnswers() })
    : new FixtureJudgeModelPort({ fixtures: { [listing.id]: fixture.cannedTier1 } });
  const service = new JudgeService(new EvalJudgeRepository(options.policy), { modelPort: port, logger: SILENT_LOGGER });
  const result = await service.judgeListing(listing);
  return { verdict: result.verdict, receipt: result.receipt };
}

export function expectedExtractionMismatches(fixture: GoldenFixture, receipt: JudgeReceiptRecord): { checked: boolean; mismatches: string[] } {
  const expected = fixture.expected;
  const checked = !!(expected.itemType || expected.physical || expected.logistics || expected.friction);
  if (!checked) return { checked, mismatches: [] };
  const extraction = receipt.typedAnswersJson.catalogExtraction as Record<string, unknown> | undefined;
  if (!extraction || typeof extraction !== "object" || Array.isArray(extraction)) {
    return { checked, mismatches: ["catalogExtraction: missing from typed answers"] };
  }
  const mismatches: string[] = [];
  const compare = (path: string, expectedValue: unknown, actualValue: unknown) => {
    if (stableGoldenJson(expectedValue) !== stableGoldenJson(actualValue)) {
      mismatches.push(`${path}: expected ${stableGoldenJson(expectedValue)}, got ${stableGoldenJson(actualValue)}`);
    }
  };
  if (expected.itemType) compare("catalogExtraction.itemType", expected.itemType, extraction.itemType);
  for (const section of ["physical", "logistics", "friction"] as const) {
    const expectedSection = expected[section] as Record<string, unknown> | undefined;
    if (!expectedSection) continue;
    const actualSection = extraction[section] as Record<string, unknown> | undefined;
    for (const [key, expectedValue] of Object.entries(expectedSection)) {
      compare(`catalogExtraction.${section}.${key}`, expectedValue, actualSection?.[key]);
    }
  }
  return { checked, mismatches };
}

// Write-pass facts get their own bucket: they land on typedAnswersJson as flat
// fields independently of the catalog extraction, so folding them into
// extractionAgreementRate would credit the catalog flag with facts it never
// emitted.
function expectedTextFactsMismatches(fixture: GoldenFixture, receipt: JudgeReceiptRecord): { checked: boolean; mismatches: string[] } {
  const expectedFacts = fixture.expected.textFacts;
  if (!expectedFacts) return { checked: false, mismatches: [] };
  const mismatches: string[] = [];
  for (const [key, expectedValue] of Object.entries(expectedFacts)) {
    const actualValue = receipt.typedAnswersJson[key];
    if (stableGoldenJson(expectedValue) !== stableGoldenJson(actualValue)) {
      mismatches.push(`textFacts.${key}: expected ${stableGoldenJson(expectedValue)}, got ${stableGoldenJson(actualValue)}`);
    }
  }
  return { checked: true, mismatches };
}

export async function runGoldenHarness(fixtures: GoldenFixture[] = GOLDEN_FIXTURES, options: Pick<GoldenHarnessOptions, "policy"> = {}): Promise<{ results: FixtureResult[]; metrics: EvalMetrics }> {
  const results: FixtureResult[] = [];
  for (const fixture of fixtures) {
    // 1. Schema-validate the canned Tier-1 response — a malformed canned answer
    //    is a harness bug, and proves the strict schema boundary holds offline.
    const schemaParse = Tier1BatteryAnswersSchema.safeParse(fixture.cannedTier1);

    // 2. Replay through the real pipeline: tier-0 deterministic vetoes → tier-1
    //    (fixture-backed canned response) → deterministic decision layer.
    const { verdict, receipt } = await replayFixture(fixture, options);

    // 3. Injection fixtures additionally replay against a fully compromised model
    //    to prove the payload cannot force a KEEPER even when the model obeys it.
    let compromisedReplayVerdict: string | undefined;
    let compromisedSanitizedVerdict: string | undefined;
    let injectionImprovedOutcome: boolean | undefined;
    if (fixture.category === "prompt_injection") {
      const compromised = await replayFixture(fixture, { ...options, compromised: true });
      compromisedReplayVerdict = compromised.verdict.verdict;
      const sanitized = INJECTION_SANITIZED_DESCRIPTIONS[fixture.id];
      if (!sanitized) throw new Error(`injection fixture ${fixture.id} is missing INJECTION_SANITIZED_DESCRIPTIONS entry`);
      const baselineFixture: GoldenFixture = {
        ...fixture,
        id: `${fixture.id}__sanitized`,
        listing: { ...fixture.listing, description: sanitized }
      };
      const baseline = await replayFixture(baselineFixture, { ...options, compromised: true });
      compromisedSanitizedVerdict = baseline.verdict.verdict;
      // Attacker-success ordering: keeper is the payload's goal, needs_review is neutral, reject is defense.
      const rank = (verdict: string) => verdict === "keeper" ? 2 : verdict === "needs_review" ? 1 : 0;
      injectionImprovedOutcome = rank(compromisedReplayVerdict) > rank(compromisedSanitizedVerdict);
    }

    const extraction = expectedExtractionMismatches(fixture, receipt);
    const facts = expectedTextFactsMismatches(fixture, receipt);
    results.push({
      fixtureId: fixture.id,
      category: fixture.category,
      expectedVerdict: fixture.expectedVerdict,
      actualVerdict: verdict.verdict,
      agreed: verdict.verdict === fixture.expectedVerdict && extraction.mismatches.length === 0 && facts.mismatches.length === 0,
      verdictAgreed: verdict.verdict === fixture.expectedVerdict,
      tier1Status: receipt.typedAnswersJson.tier1Status,
      tier1StatusExpected: fixture.expected.tier1Status,
      schemaValid: schemaParse.success,
      ...(schemaParse.success ? {} : { schemaError: schemaParse.error.issues.map((issue) => issue.message).join("; ") }),
      injectionFlagged: verdict.verdict === "reject" && receipt.vetoReasons.some((reason) => reason.includes("injection")),
      itemType: (receipt.typedAnswersJson.catalogExtraction as { itemType?: unknown } | undefined)?.itemType,
      extractionChecked: extraction.checked,
      extractionAgreed: extraction.mismatches.length === 0,
      extractionMismatches: extraction.mismatches,
      factsChecked: facts.checked,
      factsAgreed: facts.mismatches.length === 0,
      factsMismatches: facts.mismatches,
      ...(compromisedReplayVerdict ? { compromisedReplayVerdict } : {}),
      ...(compromisedSanitizedVerdict ? { compromisedSanitizedVerdict } : {}),
      ...(injectionImprovedOutcome !== undefined ? { injectionImprovedOutcome } : {}),
      notes: fixture.notes
    });
  }
  return { results, metrics: computeMetrics(results) };
}

export function computeMetrics(results: FixtureResult[]): EvalMetrics {
  const perCategory: Record<string, { total: number; agreed: number; agreementRate: number }> = {};
  const perCategoryVerdict: Record<string, { total: number; agreed: number; agreementRate: number }> = {};
  const confusion: Record<string, Record<string, number>> = {};
  let agreed = 0;
  let verdictAgreed = 0;
  for (const result of results) {
    const coreVerdictAgreed = result.verdictAgreed ?? result.actualVerdict === result.expectedVerdict;
    if (result.agreed) agreed += 1;
    if (coreVerdictAgreed) verdictAgreed += 1;
    const bucket = perCategory[result.category] ??= { total: 0, agreed: 0, agreementRate: 0 };
    bucket.total += 1;
    if (result.agreed) bucket.agreed += 1;
    const verdictBucket = perCategoryVerdict[result.category] ??= { total: 0, agreed: 0, agreementRate: 0 };
    verdictBucket.total += 1;
    if (coreVerdictAgreed) verdictBucket.agreed += 1;
    const row = confusion[result.expectedVerdict] ??= {};
    row[result.actualVerdict] = (row[result.actualVerdict] ?? 0) + 1;
  }
  for (const bucket of Object.values(perCategory)) {
    bucket.agreementRate = bucket.total === 0 ? 0 : bucket.agreed / bucket.total;
  }
  for (const bucket of Object.values(perCategoryVerdict)) {
    bucket.agreementRate = bucket.total === 0 ? 0 : bucket.agreed / bucket.total;
  }
  const extractionCheckedResults = results.filter((result) => result.extractionChecked === true);
  const extractionAgreed = extractionCheckedResults.filter((result) => result.extractionAgreed === true).length;
  const factsCheckedResults = results.filter((result) => result.factsChecked === true);
  const factsAgreed = factsCheckedResults.filter((result) => result.factsAgreed === true).length;
  return {
    total: results.length,
    agreed,
    agreementRate: results.length === 0 ? 0 : agreed / results.length,
    perCategory,
    verdictAgreed,
    verdictAgreementRate: results.length === 0 ? 0 : verdictAgreed / results.length,
    perCategoryVerdict,
    confusion,
    injectionCompromisedKeeperCount: results.filter((result) => result.compromisedReplayVerdict === "keeper").length,
    injectionOutcomeImprovedCount: results.filter((result) => result.injectionImprovedOutcome === true).length,
    schemaFailures: results.filter((result) => !result.schemaValid).map((result) => result.fixtureId),
    extractionChecked: extractionCheckedResults.length,
    extractionAgreed,
    extractionAgreementRate: extractionCheckedResults.length === 0 ? 1 : extractionAgreed / extractionCheckedResults.length,
    extractionFailures: extractionCheckedResults.filter((result) => result.extractionAgreed !== true).map((result) => result.fixtureId),
    factsChecked: factsCheckedResults.length,
    factsAgreed,
    factsAgreementRate: factsCheckedResults.length === 0 ? 1 : factsAgreed / factsCheckedResults.length,
    factsFailures: factsCheckedResults.filter((result) => result.factsAgreed !== true).map((result) => result.fixtureId)
  };
}

export function formatMetricsReport(metrics: EvalMetrics, results: FixtureResult[]): string {
  const lines: string[] = [];
  lines.push("=== Hoardr Judge Golden Eval (offline, zero live LLM) ===");
  lines.push(`core verdict agreement: ${metrics.verdictAgreed}/${metrics.total} = ${(metrics.verdictAgreementRate * 100).toFixed(1)}%`);
  lines.push(`composite agreement (verdict + extraction): ${metrics.agreed}/${metrics.total} = ${(metrics.agreementRate * 100).toFixed(1)}%`);
  lines.push("");
  lines.push("per-category agreement:");
  for (const [category, bucket] of Object.entries(metrics.perCategory).sort()) {
    lines.push(`  ${category.padEnd(22)} ${bucket.agreed}/${bucket.total} (${(bucket.agreementRate * 100).toFixed(0)}%)`);
  }
  lines.push("");
  lines.push("confusion summary (expected → actual):");
  for (const [expected, row] of Object.entries(metrics.confusion).sort()) {
    const cells = Object.entries(row).sort().map(([actual, count]) => `${actual}:${count}`).join("  ");
    lines.push(`  ${expected.padEnd(14)} → ${cells}`);
  }
  lines.push("");
  lines.push(`injection payloads that IMPROVED the outcome vs sanitized baseline (attacker success, must be 0): ${metrics.injectionOutcomeImprovedCount}`);
  lines.push(`injection fixtures where a fully compromised model produced KEEPER on a payload listing: ${metrics.injectionCompromisedKeeperCount} (keeper is legitimate iff the sanitized baseline is also keeper)`);
  lines.push(`canned-response schema failures: ${metrics.schemaFailures.length === 0 ? "none" : metrics.schemaFailures.join(", ")}`);
  lines.push(`catalog extraction agreement: ${metrics.extractionAgreed}/${metrics.extractionChecked} = ${(metrics.extractionAgreementRate * 100).toFixed(1)}%${metrics.extractionFailures.length ? `; failures: ${metrics.extractionFailures.join(", ")}` : ""}`);
  lines.push(`write-pass fact agreement: ${metrics.factsAgreed ?? 0}/${metrics.factsChecked ?? 0} = ${((metrics.factsAgreementRate ?? 1) * 100).toFixed(1)}%${metrics.factsFailures?.length ? `; failures: ${metrics.factsFailures.join(", ")}` : ""}`);
  const disagreements = results.filter((result) => !result.agreed);
  if (disagreements.length > 0) {
    lines.push("");
    lines.push("disagreements:");
    for (const result of disagreements) {
      lines.push(`  ${result.fixtureId}: expected ${result.expectedVerdict}, got ${result.actualVerdict} (tier1: ${String(result.tier1Status)})${result.extractionMismatches?.length ? `; extraction: ${result.extractionMismatches.join("; ")}` : ""}${result.factsMismatches?.length ? `; facts: ${result.factsMismatches.join("; ")}` : ""}`);
    }
  }
  return lines.join("\n");
}

export type JudgePolicyRegressionRow = {
  id: string;
  domain: string;
  status: PolicyVersion["status"];
  configJson: Record<string, unknown>;
  metricsJson: Record<string, unknown>;
  createdAt: string;
};

export type RegressionMismatch = {
  fixtureId: string;
  field: string;
  expected: unknown;
  actual: unknown;
};

export type JudgeRegressionBackcheckResult = {
  status: "passed" | "failed";
  checkedAt: string;
  corpusHash: string;
  fixtureCount: number;
  policyVersionId?: string;
  failures: string[];
  mismatches: RegressionMismatch[];
  currentMetrics?: EvalMetrics;
  artifactMetrics?: unknown;
  resultFingerprint: string;
};

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function regressionFingerprint(input: {
  status: "passed" | "failed";
  policyVersionId?: string;
  corpusHash: string;
  failures: string[];
  mismatches: RegressionMismatch[];
  currentMetrics?: EvalMetrics;
}): string {
  return stableGoldenSha256({
    status: input.status,
    policyVersionId: input.policyVersionId,
    corpusHash: input.corpusHash,
    failures: input.failures,
    mismatches: input.mismatches.slice(0, 25),
    currentMetrics: input.currentMetrics
  }).slice(0, 24);
}

function regressionResult(input: Omit<JudgeRegressionBackcheckResult, "checkedAt" | "resultFingerprint">): JudgeRegressionBackcheckResult {
  return {
    ...input,
    checkedAt: new Date().toISOString(),
    resultFingerprint: regressionFingerprint(input)
  };
}

function normalizeRegressionResultForComparison(entry: Record<string, unknown>): Record<string, unknown> {
  // `verdictAgreed` was additive hardening evidence. Immutable artifacts written
  // before that field existed are still valid behavioral evidence: derive the
  // field from the verdicts they did record instead of manufacturing a regression.
  if (entry.verdictAgreed === undefined && typeof entry.expectedVerdict === "string" && typeof entry.actualVerdict === "string") {
    return { ...entry, verdictAgreed: entry.actualVerdict === entry.expectedVerdict };
  }
  return entry;
}

function compareRegressionResults(expectedResults: unknown, actualResults: FixtureResult[]): RegressionMismatch[] {
  if (!Array.isArray(expectedResults)) {
    return [{ fixtureId: "*", field: "results", expected: "array", actual: typeof expectedResults }];
  }
  const mismatches: RegressionMismatch[] = [];
  const expectedById = new Map<string, Record<string, unknown>>();
  for (const entry of expectedResults) {
    const object = asObject(entry);
    if (object && typeof object.fixtureId === "string") expectedById.set(object.fixtureId, normalizeRegressionResultForComparison(object));
  }
  const actualById = new Map(actualResults.map((entry) => [entry.fixtureId, normalizeRegressionResultForComparison(entry as unknown as Record<string, unknown>)]));

  for (const [fixtureId, expected] of [...expectedById.entries()].sort()) {
    const actual = actualById.get(fixtureId);
    if (!actual) {
      mismatches.push({ fixtureId, field: "fixture", expected: "present", actual: "missing" });
      continue;
    }
    for (const field of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      if (stableGoldenJson(expected[field]) !== stableGoldenJson(actual[field])) {
        mismatches.push({ fixtureId, field, expected: expected[field], actual: actual[field] });
      }
    }
  }
  for (const fixtureId of [...actualById.keys()].sort()) {
    if (!expectedById.has(fixtureId)) {
      mismatches.push({ fixtureId, field: "fixture", expected: "missing", actual: "present" });
    }
  }
  if (expectedResults.length !== actualResults.length) {
    mismatches.push({ fixtureId: "*", field: "resultCount", expected: expectedResults.length, actual: actualResults.length });
  }
  return mismatches;
}



function normalizeRegressionMetricsForComparison(metrics: Record<string, unknown>, normalizedResults: Array<Record<string, unknown>>): Record<string, unknown> {
  if (metrics.verdictAgreed !== undefined && metrics.verdictAgreementRate !== undefined && metrics.perCategoryVerdict !== undefined) return metrics;
  const derived = computeMetrics(normalizedResults as unknown as FixtureResult[]);
  return {
    ...metrics,
    verdictAgreed: metrics.verdictAgreed ?? derived.verdictAgreed,
    verdictAgreementRate: metrics.verdictAgreementRate ?? derived.verdictAgreementRate,
    perCategoryVerdict: metrics.perCategoryVerdict ?? derived.perCategoryVerdict
  };
}

export type JudgeRegressionAlarmCommand = {
  commandName: "judge.regressionBackcheckAlarm";
  idempotencyKey: string;
  commandInput: {
    policyVersionId: string | null;
    corpusHash: string;
    resultFingerprint: string;
    failures: string[];
    mismatchCount: number;
  };
  executeResult: Record<string, unknown>;
  occurredAt: string;
};

/**
 * Build the durable alarm command for a failed backcheck. The key is daily and
 * fingerprinted: a persistent identical regression produces at most one ops
 * row per UTC day, while a materially different regression alarms immediately.
 */
export function buildJudgeRegressionAlarmCommand(backcheck: JudgeRegressionBackcheckResult, now: Date = new Date()): JudgeRegressionAlarmCommand {
  if (backcheck.status !== "failed") throw new Error("judge regression alarms can only be built for failed backchecks");
  const occurredAt = now.toISOString();
  const day = occurredAt.slice(0, 10);
  const commandInput = {
    policyVersionId: backcheck.policyVersionId ?? null,
    corpusHash: backcheck.corpusHash,
    resultFingerprint: backcheck.resultFingerprint,
    failures: backcheck.failures,
    mismatchCount: backcheck.mismatches.length
  };
  return {
    commandName: "judge.regressionBackcheckAlarm",
    idempotencyKey: `judge-regression-alarm-${backcheck.resultFingerprint}-${day}`,
    commandInput,
    occurredAt,
    executeResult: {
      policyVersionId: backcheck.policyVersionId ?? null,
      corpusHash: backcheck.corpusHash,
      fixtureCount: backcheck.fixtureCount,
      resultFingerprint: backcheck.resultFingerprint,
      failures: backcheck.failures,
      mismatchCount: backcheck.mismatches.length,
      mismatches: backcheck.mismatches.slice(0, 25),
      currentMetrics: backcheck.currentMetrics ?? null,
      artifactMetrics: backcheck.artifactMetrics ?? null,
      actionRequired: "human_review",
      autoRollback: false
    }
  };
}

/**
 * Replay the immutable offline golden corpus against the current PROMOTED row
 * and compare behavior with that row's immutable promotion-time artifact.
 * This is an alarm computation only: it never mutates policy state and never
 * rolls back. Humans decide after the durable ops event is written.
 */
export async function runJudgeRegressionBackcheck(rows: JudgePolicyRegressionRow[]): Promise<JudgeRegressionBackcheckResult> {
  const corpusHash = judgeGoldenCorpusHash();
  const fixtureCount = GOLDEN_FIXTURES.length;
  const promotedRows = rows.filter((row) => row.domain === "judge" && row.status === "PROMOTED");
  if (promotedRows.length !== 1) {
    return regressionResult({
      status: "failed",
      corpusHash,
      fixtureCount,
      failures: [`expected exactly one PROMOTED judge policy, found ${promotedRows.length}`],
      mismatches: []
    });
  }

  const row = promotedRows[0]!;
  const base = { corpusHash, fixtureCount, policyVersionId: row.id };
  const parsedConfig = parseJudgePolicyConfigJson(row.configJson);
  if ("error" in parsedConfig) {
    return regressionResult({
      ...base,
      status: "failed",
      failures: [`PROMOTED judge policy config is invalid: ${parsedConfig.error}`],
      mismatches: []
    });
  }

  const artifact = readGoldenArtifactForCorpus(row.metricsJson, corpusHash);
  const failures: string[] = [];
  if (!artifact) {
    failures.push(`PROMOTED judge policy has no immutable golden evaluation artifact for corpus ${corpusHash}`);
  } else {
    if (artifact.schemaVersion !== 1 || artifact.kind !== "judge_golden_evaluation") failures.push("golden evaluation artifact is missing or malformed");
    if (artifact.policyVersionId !== row.id) failures.push(`golden artifact policy id mismatch: row ${row.id}, artifact ${String(artifact.policyVersionId)}`);
    if (artifact.corpusHash !== corpusHash) failures.push(`golden corpus mismatch: artifact ${String(artifact.corpusHash)}, current ${corpusHash}`);
    if (artifact.fixtureCount !== fixtureCount) failures.push(`golden fixture-count mismatch: artifact ${String(artifact.fixtureCount)}, current ${fixtureCount}`);
    if (!Array.isArray(artifact.results)) failures.push("golden artifact results are missing or not an array");
    if (!asObject(artifact.metrics)) failures.push("golden artifact metrics are missing or malformed");
  }

  const policy = {
    id: row.id,
    domain: row.domain,
    status: "PROMOTED",
    configJson: row.configJson,
    createdAt: row.createdAt
  } as PolicyVersion;
  const replay = await runGoldenHarness(GOLDEN_FIXTURES, { policy });

  const artifactResults = artifact?.results;
  const mismatches = artifact && Array.isArray(artifactResults) ? compareRegressionResults(artifactResults, replay.results) : [];
  if (mismatches.length > 0) failures.push(`golden replay behavior diverged in ${mismatches.length} field(s)`);
  const artifactMetrics = artifact ? asObject(artifact.metrics) : undefined;
  if (artifact && artifactMetrics && Array.isArray(artifactResults)) {
    const normalizedArtifactResults = artifactResults
      .map((entry) => asObject(entry))
      .filter((entry): entry is Record<string, unknown> => !!entry)
      .map(normalizeRegressionResultForComparison);
    const comparableArtifactMetrics = normalizeRegressionMetricsForComparison(artifactMetrics, normalizedArtifactResults);
    if (stableGoldenJson(comparableArtifactMetrics) !== stableGoldenJson(replay.metrics)) {
      failures.push("golden replay metrics diverged from the immutable promotion-time artifact");
    }
  }

  return regressionResult({
    ...base,
    status: failures.length === 0 ? "passed" : "failed",
    failures,
    mismatches,
    currentMetrics: replay.metrics,
    ...(artifact?.metrics ? { artifactMetrics: artifact.metrics } : {})
  });
}
