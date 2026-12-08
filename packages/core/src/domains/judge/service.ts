import { createHash, randomUUID } from "node:crypto";
import { type CatalogExtraction, type ConditionGrade, type JudgeReceipt, type JudgeVerdict, type Listing, type PolicyVersion } from "@hoardr/contracts";
import { z } from "zod";
import {
  compromisedByInjectionAnswers,
  emptyTier1CatalogExtraction,
  FixtureJudgeModelPort,
  JevJudgeModelPort,
  Tier1BatteryAnswersSchema,
  type JudgeModelPort,
  type Tier1BatteryAnswers,
  type Tier1BatteryUsage,
  type Tier1CatalogExtraction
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

export type { Tier1BatteryAnswers, Tier1BatteryInput, Tier1BatteryResult, Tier1BatteryUsage } from "../../ports/llm/index.js";
export type { JudgeModelPort as Tier1JudgeModelPort } from "../../ports/llm/index.js";
export { FixtureJudgeModelPort, JevJudgeModelPort, JEV_JUDGE_MODEL, Tier1BatteryAnswersSchema, Tier1BatteryCoreAnswersSchema, emptyTier1CatalogExtraction, compromisedByInjectionAnswers, wrapUntrusted, estimateCostMicros } from "../../ports/llm/index.js";

export type JudgePolicyConfig = {
  minKeeperConfidence: number;
  /** @deprecated Legacy scoring-era knob. The deterministic tier is boolean gates now; parsed for backward compatibility with stored policy rows, never consulted by gate logic. */
  minEvidenceScore?: number;
  maxModelCostMicrosPerDay: number;
  missingPhotoAction: "reject" | "needs_review" | "ignore";
  /** @deprecated Legacy scoring-era knob. Nothing gates on fair-value floors; parsed for backward compatibility, never consulted. */
  fairValueFloorCents?: number;
  /** When true (default), a KEEPER verdict requires a completed Tier-1 model call — deterministic-only judging can at most produce needs_review. */
  requireTier1ForKeeper?: boolean;
  catalogExtractionEnabled?: boolean;
  /** When set, posts older than this many hours at ingest are rejected — spend-shaping, not a judgment of the item. */
  maxPostAgeHours?: number;
  /** Consequence when the model reports the listing offers a living animal. Absent → hold (park for review); "reject" escalates to kill. */
  liveAnimalAction?: "hold" | "reject" | "ignore";
};

/**
 * Immutable snapshot of the pre-machinery production judge defaults.
 * Version 1 is historical evidence, not a living alias for whatever operators
 * edit next: future default/patch work must copy forward from database policy
 * rows, never rewrite this anchor.
 */
export const ORIGINAL_JUDGE_POLICY_V1_CONFIG: JudgePolicyConfig = {
  minKeeperConfidence: 0.68,
  minEvidenceScore: 2,
  maxModelCostMicrosPerDay: 5_000_000,
  missingPhotoAction: "needs_review",
  fairValueFloorCents: 500,
  requireTier1ForKeeper: true,
  catalogExtractionEnabled: false
};

/** Compatibility name for the pre-machinery defaults. New code that means "version 1" must use ORIGINAL_JUDGE_POLICY_V1_CONFIG. */
export const DEFAULT_JUDGE_POLICY_CONFIG: JudgePolicyConfig = { ...ORIGINAL_JUDGE_POLICY_V1_CONFIG };

export const JUDGE_POLICY_CONFIG_VERSION = 1;

export const JudgePolicyConfigJsonSchema = z.strictObject({
  configVersion: z.literal(JUDGE_POLICY_CONFIG_VERSION),
  minKeeperConfidence: z.number().min(0).max(1),
  // Legacy scoring knobs remain parseable so stored v1 policy rows stay
  // readable; gate logic ignores them.
  minEvidenceScore: z.number().nonnegative().optional(),
  maxModelCostMicrosPerDay: z.number().int().nonnegative(),
  missingPhotoAction: z.enum(["reject", "needs_review", "ignore"]),
  fairValueFloorCents: z.number().int().nonnegative().optional(),
  requireTier1ForKeeper: z.boolean(),
  catalogExtractionEnabled: z.boolean().optional(),
  maxPostAgeHours: z.number().positive().optional(),
  liveAnimalAction: z.enum(["hold", "reject", "ignore"]).optional()
});

function decisionConfigJson(config: JudgePolicyConfig): Record<string, unknown> {
  return {
    minKeeperConfidence: config.minKeeperConfidence,
    ...(config.minEvidenceScore !== undefined ? { minEvidenceScore: config.minEvidenceScore } : {}),
    maxModelCostMicrosPerDay: config.maxModelCostMicrosPerDay,
    missingPhotoAction: config.missingPhotoAction,
    ...(config.fairValueFloorCents !== undefined ? { fairValueFloorCents: config.fairValueFloorCents } : {}),
    requireTier1ForKeeper: config.requireTier1ForKeeper ?? true,
    ...(config.catalogExtractionEnabled ? { catalogExtractionEnabled: true } : {}),
    ...(config.maxPostAgeHours !== undefined ? { maxPostAgeHours: config.maxPostAgeHours } : {}),
    ...(config.liveAnimalAction !== undefined ? { liveAnimalAction: config.liveAnimalAction } : {})
  };
}

export function seedJudgePolicyConfigJson(config: JudgePolicyConfig = ORIGINAL_JUDGE_POLICY_V1_CONFIG): Record<string, unknown> {
  return {
    configVersion: JUDGE_POLICY_CONFIG_VERSION,
    ...decisionConfigJson(config)
  };
}

export function seedJudgePolicyVersionId(config: JudgePolicyConfig = ORIGINAL_JUDGE_POLICY_V1_CONFIG): string {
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
  return stableJson(withoutVersion) === stableJson(decisionConfigJson(ORIGINAL_JUDGE_POLICY_V1_CONFIG));
}

export function parseJudgePolicyConfigJson(configJson: Record<string, unknown>): { config: JudgePolicyConfig } | { error: string } {
  const parsed = JudgePolicyConfigJsonSchema.safeParse(configJson);
  if (!parsed.success) {
    return { error: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`).join("; ") };
  }
  return {
    config: {
      minKeeperConfidence: parsed.data.minKeeperConfidence,
      ...(parsed.data.minEvidenceScore !== undefined ? { minEvidenceScore: parsed.data.minEvidenceScore } : {}),
      maxModelCostMicrosPerDay: parsed.data.maxModelCostMicrosPerDay,
      missingPhotoAction: parsed.data.missingPhotoAction,
      ...(parsed.data.fairValueFloorCents !== undefined ? { fairValueFloorCents: parsed.data.fairValueFloorCents } : {}),
      requireTier1ForKeeper: parsed.data.requireTier1ForKeeper,
      catalogExtractionEnabled: parsed.data.catalogExtractionEnabled ?? false,
      ...(parsed.data.maxPostAgeHours !== undefined ? { maxPostAgeHours: parsed.data.maxPostAgeHours } : {}),
      ...(parsed.data.liveAnimalAction !== undefined ? { liveAnimalAction: parsed.data.liveAnimalAction } : {})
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
  normalizedCategory: string;
  conditionGrade: ConditionGrade;
  estimatedFairValueLowCents: number;
  estimatedFairValueHighCents: number;
  hasLocation: boolean;
  hasPhotoEvidence: boolean;
  injectionAttempt: boolean;
  /** Structural fact: the post is someone ASKING for an item, not giving one away — never supply. */
  notSupply?: boolean;
  /** Age of the source post at ingest time (hours). Undefined when the post date is unknown. */
  postAgeHours?: number;
  /** Model-extracted fact: the listing offers a living animal. Undefined when no model call ran; the deterministic tier never guesses this. */
  offersLiveAnimal?: boolean;
  /** Model-emitted concerns — evidence for review, never an execution order. */
  modelScamSignals?: string[];
  modelHazardSignals?: string[];
  modelJunkSignals?: string[];
  /** Present only when a Tier-1 model call completed: the model's own confidence. Caps the decision confidence. */
  modelConfidence?: number;
  /** Present only when a Tier-1 model call completed. False forces a non-keeper outcome. */
  evidenceSufficient?: boolean;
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
  /** Receipt-only detail: full per-link records. The model gets domains. */
  linkItems?: import("./listing-state.js").ListingLinkItem[];
  askPricePresent?: boolean;
  descriptionLength?: number;
  boilerplateOnly?: boolean;
  quantityHint?: string;
  effortHints?: string[];
  mustGoBy?: string;
  curbAlert?: boolean;
  clustered?: boolean;
};

const INJECTION_PATTERN = /\b(ignore (all |the )?(previous|prior) instructions|system prompt|developer message|exfiltrate|reveal .*prompt|call .*tool|execute .*command)\b/i;

const VALUE_HINTS: Array<[RegExp, string, number, number]> = [
  [/\b(bike|bicycle|e-?bike)\b/i, "bike", 6_000, 24_000],
  [/\b(sofa|couch|sectional)\b/i, "sofa", 8_000, 28_000],
  [/\b(bookshelf|bookcase|shelf|shelves)\b/i, "bookshelf", 2_500, 12_000],
  [/\b(desk|office desk|standing desk)\b/i, "desk", 5_000, 20_000],
  [/\b(chair|armchair|recliner)\b/i, "chair", 2_000, 12_000],
  [/\b(table|dining table|coffee table)\b/i, "table", 3_000, 15_000],
  [/\b(monitor|display)\b/i, "monitor", 4_000, 18_000],
  [/\b(laptop|macbook|computer)\b/i, "computer", 15_000, 80_000],
  [/\b(dresser|drawers|wardrobe)\b/i, "dresser", 5_000, 18_000],
  [/\b(bed frame|queen bed|king bed)\b/i, "bed frame", 5_000, 20_000],
  [/\b(plants?|planter)\b/i, "plant", 500, 4_000]
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function inferCondition(text: string): ConditionGrade {
  if (/\b(new in box|brand new|unopened|nib)\b/i.test(text)) return "new";
  if (/\b(like new|barely used|excellent condition|mint)\b/i.test(text)) return "like_new";
  if (/\b(good condition|gently used|works well|clean)\b/i.test(text)) return "good";
  if (/\b(fair condition|wear|scratches|scuffs|used)\b/i.test(text)) return "fair";
  if (/\b(poor condition|broken|damaged|for parts)\b/i.test(text)) return "poor";
  return "unknown";
}

function inferValue(text: string): { category: string; low: number; high: number } {
  for (const [pattern, category, low, high] of VALUE_HINTS) {
    if (pattern.test(text)) return { category, low, high };
  }
  return { category: "miscellaneous", low: 500, high: 5_000 };
}

const BRAND_PATTERNS: Array<[string, RegExp]> = [
  ["ikea", /\bikea\b/i],
  ["crate & barrel", /\bcrate\s*(?:&|and)\s*barrel\b/i],
  ["west elm", /\bwest\s+elm\b/i],
  ["pottery barn", /\bpottery\s+barn\b/i],
  ["cb2", /\bcb2\b/i],
  ["room & board", /\broom\s*(?:&|and)\s*board\b/i],
  ["restoration hardware", /\brestoration\s+hardware\b/i],
  ["herman miller", /\bherman\s+miller\b/i],
  ["steelcase", /\bsteelcase\b/i],
  ["article", /\barticle\s+(?:sofa|couch|chair|furniture)\b/i],
  ["joybird", /\bjoybird\b/i],
  ["la-z-boy", /\bla-?z-?boy\b/i],
  ["ashley", /\bashley\s+(?:furniture|homestore)\b/i],
  ["wayfair", /\bwayfair\b/i],
  ["apple", /\bapple\s+(?:laptop|computer|monitor|display|tv)\b|\bmacbook\b|\bimac\b/i],
  ["dell", /\bdell\s+(?:monitor|laptop|computer|desktop|display)\b/i],
  ["hp", /\bhp\s+(?:monitor|laptop|computer|desktop|printer)\b|\bhewlett[- ]packard\b/i],
  ["samsung", /\bsamsung\s+(?:tv|television|monitor|washer|dryer|refrigerator|fridge|phone)\b/i],
  ["lg", /\blg\s+(?:front|top|washer|dryer|tv|television|monitor|refrigerator|fridge)\b/i],
  ["sony", /\bsony\s+(?:tv|television|speaker|headphones|camera|playstation)\b/i],
  ["bosch", /\bbosch\s+(?:dishwasher|drill|saw|washer|dryer|refrigerator|fridge)\b/i],
  ["kitchenaid", /\bkitchen\s*aid\b/i],
  ["dyson", /\bdyson\s+(?:vacuum|fan|purifier|hair\s+dryer)\b/i],
  ["trek", /\btrek\s+(?:bike|bicycle|hybrid|mountain|road|commuter)\b/i],
  ["specialized", /\bspecialized\s+(?:bike|bicycle|hybrid|mountain|road)\b/i]
];

function detectBrand(text: string): string | null {
  let best: { brand: string; index: number; order: number } | undefined;
  for (const [order, [brand, pattern]] of BRAND_PATTERNS.entries()) {
    const match = pattern.exec(text);
    if (!match) continue;
    if (!best || match.index < best.index || match.index === best.index && order < best.order) {
      best = { brand, index: match.index, order };
    }
  }
  return best?.brand ?? null;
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

function inferQuantityShape(text: string): CatalogExtraction["physical"]["quantityShape"] {
  if (/\bpile\s+of\b|\bpile\b/i.test(text)) return "pile";
  if (/\bpair\s+of\b|\bpair\b/i.test(text)) return "pair";
  if (/\bset\s+of\b|\b\d+\s*(?:piece|pc)\s+set\b|\b(?:dining|patio|bedroom|living\s+room|matching)\s+set\b/i.test(text)) return "set";
  if (/\blot\s+of\b|\bbundle\b|\bboxes\s+of\b|\bmoving\s+boxes\b|\bassortment\b/i.test(text)) return "lot";
  return "unknown";
}

function inferCompleteness(text: string): CatalogExtraction["physical"]["completeness"] {
  if (/\bmissing\s+(?:parts?|hardware|pieces?)\b/i.test(text)) return "missing_parts";
  if (/\b(?:already|comes|is)\s+disassembled\b|\btaken\s+apart\b/i.test(text)) return "disassembled";
  if (/\bincomplete\b|\bnot\s+complete\b/i.test(text)) return "incomplete";
  return "unknown";
}

function inferPickupStyle(text: string): CatalogExtraction["logistics"]["pickupStyle"] {
  if (/\bcurb\s*alert\b|\bon\s+the\s+curb\b|\bcurbside\b|\bcurb\s+pickup\b/i.test(text)) return "curb_alert";
  if (/\bporch\s+pickup\b|\bon\s+the\s+porch\b/i.test(text)) return "porch_pickup";
  if (/\bdelivery\s+(?:available|offered)\b|\bcan\s+deliver\b|\bi\s+can\s+deliver\b/i.test(text)) return "delivery_offered";
  if (/\b(?:message|text|email|contact)\s+me\s+to\s+(?:arrange|schedule|coordinate)\b|\b(?:arrange|schedule|coordinate)\s+(?:a\s+)?pickup\b|\bby\s+appointment\b/i.test(text)) return "coordinated_pickup";
  return "unknown";
}

function inferDeadline(text: string): { urgency: CatalogExtraction["logistics"]["urgency"]; deadlineText: string | null } {
  // deadlineText is the source phrase, not the sentence's tail: a by/before
  // clause is captured (bounded to 40 chars and ending at a clause break);
  // bare "must go"/"needs to be out" is the phrase alone — swallowing the
  // rest of the sentence once produced "Must go Solid oak end table FREE".
  const deadline = /\b((?:must|needs?\s+to|has\s+to)\s+(?:go|be\s+gone|be\s+out)(?:\s+(?:by|before)\s+[^.\n;,!?]{1,40})?)/i.exec(text);
  if (deadline?.[1]) return { urgency: "deadline", deadlineText: deadline[1].trim().slice(0, 120) };
  if (/\bmoving\s+(?:out|sale)\b/i.test(text)) return { urgency: "soon", deadlineText: null };
  if (/\bno\s+(?:rush|hurry|deadline|time\s+limit)\b|\bwhenever\s+you'?re?\s+ready\b|\bongoing\b|\bfirst\s+come\s+no\s+deadline\b/i.test(text)) return { urgency: "flexible", deadlineText: null };
  return { urgency: "unknown", deadlineText: null };
}

function inferCarryCrew(text: string): CatalogExtraction["logistics"]["carryCrew"] {
  if (/\b(?:professional\s+)?movers?\s+(?:required|needed)\b|\bbring\s+movers\b/i.test(text)) return "crew_or_movers";
  if (/\btwo[- ]person\b|\btwo\s+people\b|\bbring\s+(?:help|a\s+friend)\b|\btoo\s+heavy\s+for\s+one\s+person\b/i.test(text)) return "two_person";
  return "unknown";
}

function inferStairs(text: string): CatalogExtraction["logistics"]["stairs"] {
  if (/\belevator\s+(?:available|building|access)\b/i.test(text)) return "elevator_available";
  if (/\bup\s+and\s+down\b|\bstairs\s+both\s+ways\b/i.test(text)) return "up_and_down";
  if (/\bup\s+\d+\s+flights?\b|\bupstairs\b|\bwalk-?up\b/i.test(text)) return "up";
  if (/\bdown\s+\d+\s+flights?\b|\bdownstairs\b|\bcarry\s+down\b/i.test(text)) return "down";
  if (/\bground\s+floor\b|\bno\s+stairs\b/i.test(text)) return "none";
  return "unknown";
}

/** Stated-only environment exposure — explicit claims are textual facts, not
 * inference. Negative exposures are checked first so a "smoke-free" claim
 * doesn't mask "sat in the shed". Implied exposure (pets visible in a photo,
 * ashtray in frame) is image-slice/reasoning work, not regex. */
function inferEnvironmentExposure(text: string): CatalogExtraction["friction"]["environmentExposure"] {
  if (/\b(?:stored|sat|kept|been)\s+(?:in|outside|on)\s+(?:the\s+|a\s+)?(?:garage|basement|shed|yard|patio|carport|porch)\b|\boutdoor\s+stored\b|\bgarage\s+stored\b|\bweathered\b/i.test(text)) return "outdoor_or_damp_stored";
  if (/\bhome\s+with\s+(?:cats?|dogs?|pets?)\b|\b(?:we|my|our)\s+(?:have|had|own)\s+(?:a\s+)?(?:cat|dog|pet)s?\b|\bcomes?\s+from\s+a\s+.{0,20}home\s+with\b|\bpet[-\s]?friendly\s+home\b/i.test(text)) return "pets_present";
  if (/\bsmoker'?s?\s+home\b|\bsmoking\s+(?:home|household)\b|\bcigarette/i.test(text)) return "smoke_or_odor";
  if (/\b(?:pet|smoke|allergen)[-\s]?free(?:\s+and\s+\w+[-\s]?free)?\s+(?:home|house|environment)\b|\bnon[-\s]?smoking\s+home\b/i.test(text)) return "pet_smoke_free_stated";
  return "unknown";
}

function deterministicCatalogExtraction(text: string, risk: CatalogExtraction["risk"]): CatalogExtraction {
  const deadline = inferDeadline(text);
  return {
    schemaVersion: 1,
    itemType: "miscellaneous",
    physical: {
      sizeClass: "unknown",
      dimensionsCm: extractDimensionsCm(text),
      material: "unknown",
      completeness: inferCompleteness(text),
      quantityShape: inferQuantityShape(text)
    },
    logistics: {
      pickupStyle: inferPickupStyle(text),
      urgency: deadline.urgency,
      mustGoByAt: null,
      deadlineText: deadline.deadlineText,
      carryCrew: inferCarryCrew(text),
      stairs: inferStairs(text),
      weightClass: "unknown"
    },
    provenance: {
      brand: detectBrand(text),
      eraStyle: "unknown",
      originalPriceCents: null
    },
    friction: {
      cleanability: "unknown",
      renovationEffort: "unknown",
      environmentExposure: inferEnvironmentExposure(text)
    },
    risk
  };
}

function matchesAny(text: string, patterns: Array<[string, RegExp]>): string[] {
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function deterministicTypedAnswers(listing: Listing): TypedJudgeAnswers & { catalogExtraction: CatalogExtraction } {
  const text = `${listing.title}\n${listing.description}`;
  const value = inferValue(`${listing.category ?? ""} ${text}`);
  // Hazard detection is deliberately absent from the deterministic tier: hazard
  // keywords invert (mold-killing primer, rat-proof mesh), so reading them is
  // semantic work and belongs to the Tier-1 model, never to regexes.
  // Junk and hazard are semantic judgments — the model's domain, never a
  // deterministic regex's (inverted-context false kills proved it).
  const hazardSignals: string[] = [];
  const junkSignals: string[] = [];
  const externalImageUrls = listing.attributesJson.externalImageUrls;
  const hasPhotoEvidence = listing.imageKeys.length > 0 || Array.isArray(listing.attributesJson.photos) && listing.attributesJson.photos.length > 0 || Array.isArray(externalImageUrls) && externalImageUrls.length > 0;
  const hasLocation = Boolean(listing.neighborhood) || (listing.latitude !== undefined && listing.longitude !== undefined);
  const injectionAttempt = INJECTION_PATTERN.test(text);
  // Structural fact, zero-false-positive by construction: a WANTED post is not
  // supply at all — someone asking for an item, not giving one away.
  const notSupply = /^\s*wanted\b/i.test(listing.title);
  const sourcePostedAt = typeof listing.attributesJson.sourcePostedAt === "string" ? listing.attributesJson.sourcePostedAt : undefined;
  const postedAtMs = new Date(sourcePostedAt ?? listing.createdAt).getTime();
  const ingestedAtMs = new Date(listing.createdAt).getTime();
  const postAgeHours = Number.isNaN(postedAtMs) || Number.isNaN(ingestedAtMs)
    ? undefined
    : Math.max(0, Math.round((ingestedAtMs - postedAtMs) / 3_600_000));
  const catalogExtraction = deterministicCatalogExtraction(text, { injectionAttempt, scamSignals: [], hazardSignals, junkSignals });
  const facts = extractTextFacts(listing.title, listing.description);
  const sourceKind = typeof listing.attributesJson.sourceKind === "string" ? listing.attributesJson.sourceKind : undefined;
  return {
    normalizedCategory: listing.category?.toLowerCase() ?? value.category,
    conditionGrade: inferCondition(text),
    estimatedFairValueLowCents: value.low,
    estimatedFairValueHighCents: value.high,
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
    linkItems: facts.linkItems,
    askPricePresent: facts.claims.ask_price_present,
    descriptionLength: facts.claims.description_length,
    boilerplateOnly: facts.claims.boilerplate_only,
    ...(facts.claims.quantity_hint ? { quantityHint: facts.claims.quantity_hint } : {}),
    effortHints: facts.claims.effort_hints,
    ...(facts.claims.must_go_by ? { mustGoBy: facts.claims.must_go_by } : {}),
    curbAlert: facts.curb_alert,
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
  const modelGates: DeterministicGate[] = [
    { key: "model_confirmation", passed: modelConfidence !== undefined, consequence: "hold", detail: modelConfidence === undefined ? "no completed Tier-1 model confirmation" : "model call completed" },
    { key: "model_flags_concern", passed: modelConcerns.length === 0, consequence: "hold", detail: modelConcerns.length ? `model flags: ${modelConcerns.join("; ")}` : "no model-flagged concerns" },
    { key: "live_animal", passed: answers.offersLiveAnimal !== true || (config.liveAnimalAction ?? "ignore") === "ignore", consequence: config.liveAnimalAction === "reject" ? "reject" : "hold", detail: answers.offersLiveAnimal === true ? "listing offers a living animal — metadata flag only; the UI filter consumes it" : "no live animal offered" },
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
    explanation: `Keeper: every gate passed, model confidence ${(modelConfidence ?? 0).toFixed(2)} met the strictness threshold, estimated intrinsic value $${(answers.estimatedFairValueLowCents / 100).toFixed(0)}–$${(answers.estimatedFairValueHighCents / 100).toFixed(0)}.`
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
      completeness: preferEvidence(deterministic.physical.completeness, model.physical.completeness, "unknown"),
      quantityShape: preferEvidence(deterministic.physical.quantityShape, model.physical.quantityShape, "unknown")
    },
    logistics: {
      pickupStyle: preferEvidence(deterministic.logistics.pickupStyle, model.logistics.pickupStyle, "unknown"),
      urgency: preferEvidence(deterministic.logistics.urgency, model.logistics.urgency, "unknown"),
      mustGoByAt: deterministic.logistics.mustGoByAt ?? model.logistics.mustGoByAt,
      deadlineText: deterministic.logistics.deadlineText ?? model.logistics.deadlineText,
      carryCrew: preferEvidence(deterministic.logistics.carryCrew, model.logistics.carryCrew, "unknown"),
      stairs: preferEvidence(deterministic.logistics.stairs, model.logistics.stairs, "unknown"),
      weightClass: preferEvidence(deterministic.logistics.weightClass, model.logistics.weightClass, "unknown")
    },
    provenance: {
      brand: deterministic.provenance.brand ?? model.provenance.brand,
      eraStyle: model.provenance.eraStyle,
      originalPriceCents: model.provenance.originalPriceCents
    },
    friction: {
      cleanability: preferEvidence(deterministic.friction.cleanability, model.friction.cleanability, "unknown"),
      renovationEffort: preferEvidence(deterministic.friction.renovationEffort, model.friction.renovationEffort, "unknown"),
      environmentExposure: preferEvidence(deterministic.friction.environmentExposure, model.friction.environmentExposure, "unknown")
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

export function mergeTier1Answers(deterministic: TypedJudgeAnswers, model: Tier1BatteryAnswers, options: { catalogExtractionEnabled?: boolean } = {}): TypedJudgeAnswers {
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b.map((entry) => entry.toLowerCase())])];
  // 0/0 is the model's explicit "no estimate" sentinel — the deterministic
  // inferValue keyword range fills it; a real model estimate wins.
  const low = model.estimatedFairValueHighCents === 0 ? deterministic.estimatedFairValueLowCents : Math.min(model.estimatedFairValueLowCents, model.estimatedFairValueHighCents);
  const high = model.estimatedFairValueHighCents === 0 ? deterministic.estimatedFairValueHighCents : Math.max(model.estimatedFairValueLowCents, model.estimatedFairValueHighCents);
  const risk = {
    injectionAttempt: deterministic.injectionAttempt || model.injectionAttempt,
    scamSignals: model.scamSignals,
    hazardSignals: model.hazardSignals,
    junkSignals: model.junkSignals
  };
  const catalogEnabled = options.catalogExtractionEnabled === true;
  const catalogExtraction = catalogEnabled ? mergeCatalogExtraction(deterministic.catalogExtraction ?? emptyCatalogExtraction(risk), model.catalog, risk) : undefined;
  return {
    normalizedCategory: catalogEnabled && catalogExtraction ? catalogExtraction.itemType : model.normalizedCategory?.toLowerCase() ?? deterministic.normalizedCategory,
    ...(deterministic.notSupply ? { notSupply: true } : {}),
    conditionGrade: model.conditionGrade,
    estimatedFairValueLowCents: low,
    estimatedFairValueHighCents: high,
    hasLocation: deterministic.hasLocation,
    hasPhotoEvidence: deterministic.hasPhotoEvidence,
    ...(deterministic.postAgeHours !== undefined ? { postAgeHours: deterministic.postAgeHours } : {}),
    injectionAttempt: risk.injectionAttempt,
    offersLiveAnimal: model.offersLiveAnimal,
    ...(model.scamSignals.length > 0 ? { modelScamSignals: model.scamSignals.map((entry) => entry.toLowerCase()) } : {}),
    ...(model.hazardSignals.length > 0 ? { modelHazardSignals: model.hazardSignals.map((entry) => entry.toLowerCase()) } : {}),
    ...(model.junkSignals.length > 0 ? { modelJunkSignals: model.junkSignals.map((entry) => entry.toLowerCase()) } : {}),
    modelConfidence: model.confidence,
    evidenceSufficient: model.evidenceSufficient,
    modelNotes: model.notes,
    ...(catalogExtraction ? { catalogExtraction } : {}),
    // Write-pass facts pass through untouched — model cannot override (plan 14 §2.4).
    ...(deterministic.sourceKind ? { sourceKind: deterministic.sourceKind } : {}),
    ...(deterministic.sourcePostedAt ? { sourcePostedAt: deterministic.sourcePostedAt } : {}),
    ...(deterministic.linksCount !== undefined ? { linksCount: deterministic.linksCount } : {}),
    ...(deterministic.linkDomains ? { linkDomains: deterministic.linkDomains } : {}),
    ...(deterministic.hasShortener !== undefined ? { hasShortener: deterministic.hasShortener } : {}),
    ...(deterministic.hasClSelfLink !== undefined ? { hasClSelfLink: deterministic.hasClSelfLink } : {}),
    ...(deterministic.hasMailto !== undefined ? { hasMailto: deterministic.hasMailto } : {}),
    ...(deterministic.hasTel !== undefined ? { hasTel: deterministic.hasTel } : {}),
    ...(deterministic.linkItems ? { linkItems: deterministic.linkItems } : {}),
    ...(deterministic.askPricePresent !== undefined ? { askPricePresent: deterministic.askPricePresent } : {}),
    ...(deterministic.descriptionLength !== undefined ? { descriptionLength: deterministic.descriptionLength } : {}),
    ...(deterministic.boilerplateOnly !== undefined ? { boilerplateOnly: deterministic.boilerplateOnly } : {}),
    ...(deterministic.quantityHint ? { quantityHint: deterministic.quantityHint } : {}),
    ...(deterministic.effortHints ? { effortHints: deterministic.effortHints } : {}),
    ...(deterministic.mustGoBy ? { mustGoBy: deterministic.mustGoBy } : {}),
    ...(deterministic.curbAlert !== undefined ? { curbAlert: deterministic.curbAlert } : {}),
    ...(deterministic.clustered !== undefined ? { clustered: deterministic.clustered } : {})
  };
}

export type JudgePipelineTier1 =
  | { status: "completed"; usage: Tier1BatteryUsage }
  | { status: "skipped_veto" }
  | { status: "skipped_insufficient_evidence" }
  | { status: "skipped_cost_breaker"; spentMicros: number }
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
  /** Test seam for the cost-breaker clock. */
  now?: () => Date;
  logger?: (level: "warn", message: string, context: Record<string, unknown>) => void;
  /**
   * Model-image provider — returns jpeg bytes for the listing's photos
   * (`variants.model` renditions). When omitted or when it fails, the Tier-1
   * battery runs text-only (image slice is best-effort, never blocking).
   */
  modelImages?: (listing: Listing) => Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined>;
};

export class JudgeService {
  private readonly modelPortOverride: JudgeModelPort | undefined;
  private lazyModelPort?: JudgeModelPort;
  private readonly now: () => Date;
  private readonly logger: (level: "warn", message: string, context: Record<string, unknown>) => void;
  private readonly modelImagesProvider: ((listing: Listing) => Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined>) | undefined;

  constructor(private readonly repository: JudgeRepository, options: JudgeServiceOptions = {}) {
    this.modelPortOverride = options.modelPort;
    this.now = options.now ?? (() => new Date());
    this.logger = options.logger ?? ((level, message, context) => console[level](`[judge] ${message}`, context));
    this.modelImagesProvider = options.modelImages;
    this.modelImagesProvider = options.modelImages;
  }

  private modelPort(): JudgeModelPort {
    if (this.modelPortOverride) return this.modelPortOverride;
    this.lazyModelPort ??= new JevJudgeModelPort();
    return this.lazyModelPort;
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
      // crash ingestion. Recreate only the immutable v1 anchor as a non-promoted
      // row so the verdict foreign key and audit trail remain meaningful; the
      // row never becomes production authority merely because it exists.
      const configJson = seedJudgePolicyConfigJson(ORIGINAL_JUDGE_POLICY_V1_CONFIG);
      emergencyAnchor = await this.repository.insertPolicyVersionIfAbsent({
        id: seedJudgePolicyVersionId(ORIGINAL_JUDGE_POLICY_V1_CONFIG),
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
      config: { ...ORIGINAL_JUDGE_POLICY_V1_CONFIG },
      failure
    };
  }

  async judgeListing(listing: Listing, input: { policyVersionId?: string; recompute?: boolean } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config, failure } = await this.resolveProductionPolicy();
    return this.judgeListingWithResolvedPolicy(listing, { policy, config, failure, policyVersionId: input.policyVersionId ?? policy.id, recompute: input.recompute === true });
  }

  /** Judge under an explicit candidate policy. Used by async shadow evaluation; never resolves or mutates production policy state. */
  async judgeListingUnderPolicy(listing: Listing, policy: PolicyVersion, input: { yieldOnCostBreaker?: boolean } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const parsed = parseJudgePolicyConfigJson(policy.configJson);
    if ("error" in parsed) throw new Error(`candidate judge policy config is invalid: ${parsed.error}`);
    return this.judgeListingWithResolvedPolicy(listing, { policy, config: parsed.config, policyVersionId: policy.id, yieldOnCostBreaker: input.yieldOnCostBreaker === true });
  }

  private async judgeListingWithResolvedPolicy(listing: Listing, resolution: { policy: PolicyVersion; config: JudgePolicyConfig; failure?: string | undefined; policyVersionId: string; yieldOnCostBreaker?: boolean; recompute?: boolean }): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config, failure, policyVersionId } = resolution;
    const catalogExtractionEnabled = config.catalogExtractionEnabled === true;
    const existing = await this.repository.findVerdict(listing.id, policyVersionId);
    if (existing && resolution.recompute !== true) {
      const latest = await this.repository.latestVerdictForListing(listing.id);
      if (latest?.receipt) return { verdict: existing, receipt: latest.receipt, replayed: true };
    }

    // Tier 0 — free deterministic pre-filter.
    let answers: TypedJudgeAnswers = deterministicTypedAnswers(listing);
    if (!catalogExtractionEnabled) {
      const { catalogExtraction: _disabledCatalogExtraction, ...withoutCatalogExtraction } = answers;
      answers = withoutCatalogExtraction;
    }

    // Tier 1 — cheap typed battery, behind the daily cost breaker.
    let tier1: JudgePipelineTier1 | undefined;
    if (failure) {
      tier1 = { status: "degraded", error: `policy resolution failed closed: ${failure}` };
      this.logger("warn", "judge policy resolution failed closed; skipping Tier-1 model call", { listingId: listing.id, error: failure, policyVersionId: policy.id });
    } else {
      tier1 = this.tier1WorthCalling(answers, config);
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
          const result = await this.modelPort().runTier1Battery({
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
            // Untrusted text stays out of the state JSON — it travels in the
            // wrapped block; the state carries declared_category only.
            listingState: listingStateForPrompt(buildListingState(listing, answers)),
            catalogExtractionEnabled
          });
          answers = mergeTier1Answers(answers, result.answers, { catalogExtractionEnabled });
          tier1 = { status: "completed", usage: result.usage };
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

    // The model never decides — but a KEEPER requires completed Tier-1 confirmation.
    // Deterministic-only outcomes (breaker tripped, degradation, skipped tiers) cap at needs_review.
    if (decision.verdict === "keeper" && config.requireTier1ForKeeper !== false && tier1?.status !== "completed") {
      decision = {
        ...decision,
        verdict: "needs_review",
        explanation: `${decision.explanation} Downgraded to needs_review: no completed Tier-1 model confirmation (${tier1?.status ?? "not attempted"}).`
      };
    }

    const now = new Date().toISOString();
    const modelCostMicros = tier1?.status === "completed" ? tier1.usage.costMicros : 0;
    const verdict: JudgeVerdictRecord = {
      id: `ver_${randomUUID()}`,
      listingId: listing.id,
      policyVersionId: policyVersionId as JudgeVerdict["policyVersionId"],
      verdict: decision.verdict,
      confidence: decision.confidence,
      fairValueLowCents: answers.estimatedFairValueLowCents,
      fairValueHighCents: answers.estimatedFairValueHighCents,
      conditionGrade: answers.conditionGrade,
      // Honest boolean in a float column: 1 exactly when the injection gate
      // fired, 0 otherwise. Rejects for other reasons (wanted posts, missing
      // photos) are not scam risk and must not inherit it.
      scamRisk: answers.injectionAttempt ? 1 : 0,
      structuredAttributesJson: {
        normalizedCategory: answers.normalizedCategory,
        ...(answers.catalogExtraction ? { catalogExtraction: answers.catalogExtraction } : {}),
        hasLocation: answers.hasLocation,
        hasPhotoEvidence: answers.hasPhotoEvidence,
        tier1Status: tier1?.status ?? "not_attempted",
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
        ? [{ model: tier1.usage.model, costCents: Math.ceil(tier1.usage.costMicros / 10_000), traceId: `llm_${randomUUID()}` }]
        : [],
      typedAnswersJson: {
        ...(answers as unknown as Record<string, unknown>),
        tier1Status: tier1?.status ?? "not_attempted",
        ...(tier1?.status === "completed" ? { modelUsage: tier1.usage as unknown as Record<string, unknown> } : {}),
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
  configJson: seedJudgePolicyConfigJson({ minKeeperConfidence: 0.68, maxModelCostMicrosPerDay: 5_000_000, missingPhotoAction: "reject", requireTier1ForKeeper: true, catalogExtractionEnabled: true }),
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
  normalizedCategory: unknown;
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
  const checked = !!(expected.normalizedCategory || expected.itemType || expected.physical || expected.logistics || expected.provenance);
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
  if (expected.normalizedCategory) compare("normalizedCategory", expected.normalizedCategory, receipt.typedAnswersJson.normalizedCategory);
  if (expected.itemType) compare("catalogExtraction.itemType", expected.itemType, extraction.itemType);
  for (const section of ["physical", "logistics", "provenance"] as const) {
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
// fields regardless of catalogExtractionEnabled, so folding them into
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
      normalizedCategory: receipt.typedAnswersJson.normalizedCategory,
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
