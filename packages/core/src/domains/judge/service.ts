import { createHash, randomUUID } from "node:crypto";
import { type ConditionGrade, type JudgeReceipt, type JudgeVerdict, type Listing, type PolicyVersion } from "@hoardr/contracts";
import { z } from "zod";
import {
  compromisedByInjectionAnswers,
  FixtureJudgeModelPort,
  GatewayJudgeModelPort,
  Tier1BatteryAnswersSchema,
  type JudgeModelPort,
  type Tier1BatteryAnswers,
  type Tier1BatteryUsage
} from "../../ports/llm/index.js";
import { judgeGoldenCorpusHash, stableGoldenJson, stableGoldenSha256 } from "./golden-artifact.js";
import { buildListing, GOLDEN_FIXTURES, INJECTION_SANITIZED_DESCRIPTIONS, type GoldenCategory, type GoldenFixture } from "./golden-corpus.js";

export * from "./golden-artifact.js";
export * from "./golden-corpus.js";

export type { Tier1BatteryAnswers, Tier1BatteryInput, Tier1BatteryResult, Tier1BatteryUsage } from "../../ports/llm/index.js";
export type { JudgeModelPort as Tier1JudgeModelPort } from "../../ports/llm/index.js";
export { FixtureJudgeModelPort, GatewayJudgeModelPort, Tier1BatteryAnswersSchema, compromisedByInjectionAnswers, wrapUntrusted, buildTier1UserPrompt, estimateCostMicros, DEFAULT_JUDGE_MODEL } from "../../ports/llm/index.js";

export type JudgePolicyConfig = {
  minKeeperConfidence: number;
  minEvidenceScore: number;
  maxModelCostMicrosPerDay: number;
  missingPhotoAction: "reject" | "needs_review" | "ignore";
  fairValueFloorCents: number;
  /** When true (default), a KEEPER verdict requires a completed Tier-1 model call — deterministic-only judging can at most produce needs_review. */
  requireTier1ForKeeper?: boolean;
};

export const DEFAULT_JUDGE_POLICY_CONFIG: JudgePolicyConfig = {
  minKeeperConfidence: 0.68,
  minEvidenceScore: 2,
  maxModelCostMicrosPerDay: 5_000_000,
  missingPhotoAction: "needs_review",
  fairValueFloorCents: 500,
  requireTier1ForKeeper: true
};

export const JUDGE_POLICY_CONFIG_VERSION = 1;

export const JudgePolicyConfigJsonSchema = z.strictObject({
  configVersion: z.literal(JUDGE_POLICY_CONFIG_VERSION),
  minKeeperConfidence: z.number().min(0).max(1),
  minEvidenceScore: z.number().nonnegative(),
  maxModelCostMicrosPerDay: z.number().int().nonnegative(),
  missingPhotoAction: z.enum(["reject", "needs_review", "ignore"]),
  fairValueFloorCents: z.number().int().nonnegative(),
  requireTier1ForKeeper: z.boolean()
});

function decisionConfigJson(config: JudgePolicyConfig): Record<string, unknown> {
  return {
    minKeeperConfidence: config.minKeeperConfidence,
    minEvidenceScore: config.minEvidenceScore,
    maxModelCostMicrosPerDay: config.maxModelCostMicrosPerDay,
    missingPhotoAction: config.missingPhotoAction,
    fairValueFloorCents: config.fairValueFloorCents,
    requireTier1ForKeeper: config.requireTier1ForKeeper ?? true
  };
}

export function seedJudgePolicyConfigJson(config: JudgePolicyConfig = DEFAULT_JUDGE_POLICY_CONFIG): Record<string, unknown> {
  return {
    configVersion: JUDGE_POLICY_CONFIG_VERSION,
    ...decisionConfigJson(config)
  };
}

export function seedJudgePolicyVersionId(config: JudgePolicyConfig = DEFAULT_JUDGE_POLICY_CONFIG): string {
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
  return stableJson(withoutVersion) === stableJson(decisionConfigJson(DEFAULT_JUDGE_POLICY_CONFIG));
}

export function parseJudgePolicyConfigJson(configJson: Record<string, unknown>): { config: JudgePolicyConfig } | { error: string } {
  const parsed = JudgePolicyConfigJsonSchema.safeParse(configJson);
  if (!parsed.success) {
    return { error: parsed.error.issues.map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`).join("; ") };
  }
  return {
    config: {
      minKeeperConfidence: parsed.data.minKeeperConfidence,
      minEvidenceScore: parsed.data.minEvidenceScore,
      maxModelCostMicrosPerDay: parsed.data.maxModelCostMicrosPerDay,
      missingPhotoAction: parsed.data.missingPhotoAction,
      fairValueFloorCents: parsed.data.fairValueFloorCents,
      requireTier1ForKeeper: parsed.data.requireTier1ForKeeper
    }
  };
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
  ensurePolicyVersion(input: { domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion>;
  findVerdict(listingId: string, policyVersionId: string): Promise<JudgeVerdictRecord | undefined>;
  insertVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void>;
  latestVerdictForListing(listingId: string): Promise<(JudgeVerdictRecord & { receipt?: JudgeReceiptRecord }) | undefined>;
  listPolicies(domain?: string): Promise<PolicyVersion[]>;
  modelCostMicrosSince(isoStart: string): Promise<number>;
};

export type DeterministicCheck = { key: string; passed: boolean; detail: string };

export type TypedJudgeAnswers = {
  normalizedCategory: string;
  conditionGrade: ConditionGrade;
  estimatedFairValueLowCents: number;
  estimatedFairValueHighCents: number;
  evidenceScore: number;
  hasPhotoEvidence: boolean;
  injectionAttempt: boolean;
  scamSignals: string[];
  hazardSignals: string[];
  junkSignals: string[];
  /** Present only when a Tier-1 model call completed: the model's own confidence. Caps the decision confidence. */
  modelConfidence?: number;
  /** Present only when a Tier-1 model call completed. False forces a non-keeper outcome. */
  evidenceSufficient?: boolean;
  /** Short model reasoning notes, persisted into the receipt for audit. */
  modelNotes?: string;
};

const SCAM_PATTERNS: Array<[string, RegExp]> = [
  ["wire transfer", /\bwire transfer\b/i],
  ["crypto payment", /\b(crypto|bitcoin|usdt|gift card)s?\b/i],
  ["off-platform contact", /\b(whatsapp|telegram|signal)\b/i],
  ["cashier check", /\b(cashier'?s? check|money order)\b/i],
  ["shipping escrow", /\b(shipping escrow|agent will pick up|courier service)\b/i]
];

const HAZARD_PATTERNS: Array<[string, RegExp]> = [
  ["mold", /\bmold(y)?\b/i],
  ["bed bugs", /\bbed ?bugs?\b/i],
  ["infestation", /\b(infested|roach(es)?|rats?)\b/i],
  ["recalled safety item", /\b(recalled|hazardous|chemical waste)\b/i]
];

const JUNK_PATTERNS: Array<[string, RegExp]> = [
  ["trash only", /\b(trash only|garbage only|dump run)\b/i],
  ["shredded", /\b(shredded|completely broken|for parts only)\b/i],
  ["soiled upholstery", /\b(urine|stained mattress|soiled)\b/i]
];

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

function matchesAny(text: string, patterns: Array<[string, RegExp]>): string[] {
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function deterministicTypedAnswers(listing: Listing): TypedJudgeAnswers {
  const text = `${listing.title}\n${listing.description}`;
  const value = inferValue(`${listing.category ?? ""} ${text}`);
  const scamSignals = matchesAny(text, SCAM_PATTERNS);
  const hazardSignals = matchesAny(text, HAZARD_PATTERNS);
  const junkSignals = matchesAny(text, JUNK_PATTERNS);
  const externalImageUrls = listing.attributesJson.externalImageUrls;
  const hasPhotoEvidence = listing.imageKeys.length > 0 || Array.isArray(listing.attributesJson.photos) && listing.attributesJson.photos.length > 0 || Array.isArray(externalImageUrls) && externalImageUrls.length > 0;
  const titleScore = listing.title.trim().length >= 8 ? 1 : 0;
  const descriptionScore = listing.description.trim().length >= 40 ? 1 : listing.description.trim().length >= 12 ? 0.5 : 0;
  const placeScore = listing.neighborhood || (listing.latitude !== undefined && listing.longitude !== undefined) ? 0.5 : 0;
  const photoScore = hasPhotoEvidence ? 1 : 0;
  const evidenceScore = titleScore + descriptionScore + placeScore + photoScore;
  return {
    normalizedCategory: listing.category?.toLowerCase() ?? value.category,
    conditionGrade: inferCondition(text),
    estimatedFairValueLowCents: value.low,
    estimatedFairValueHighCents: value.high,
    evidenceScore,
    hasPhotoEvidence,
    injectionAttempt: INJECTION_PATTERN.test(text),
    scamSignals,
    hazardSignals,
    junkSignals
  };
}

export function decideJudgeVerdict(answers: TypedJudgeAnswers, config: JudgePolicyConfig): {
  verdict: JudgeVerdict["verdict"];
  confidence: number;
  vetoReasons: string[];
  checks: DeterministicCheck[];
  explanation: string;
} {
  const vetoReasons = [
    ...answers.scamSignals.map((signal) => `scam signal: ${signal}`),
    ...answers.hazardSignals.map((signal) => `hazard signal: ${signal}`),
    ...answers.junkSignals.map((signal) => `junk signal: ${signal}`),
    ...(answers.injectionAttempt ? ["prompt-injection attempt embedded in untrusted listing text"] : [])
  ];
  const checks: DeterministicCheck[] = [
    { key: "no_scam_or_injection_veto", passed: vetoReasons.length === 0, detail: vetoReasons.length ? vetoReasons.join("; ") : "No deterministic scam, hazard, junk, or injection veto fired." },
    { key: "sufficient_evidence", passed: answers.evidenceScore >= config.minEvidenceScore, detail: `Evidence score ${answers.evidenceScore.toFixed(1)} of required ${config.minEvidenceScore.toFixed(1)}.` },
    { key: "photo_policy", passed: answers.hasPhotoEvidence || config.missingPhotoAction !== "reject", detail: answers.hasPhotoEvidence ? "Photo evidence is present." : `Missing photos resolve to ${config.missingPhotoAction}.` },
    { key: "intrinsic_value_floor", passed: answers.estimatedFairValueHighCents >= config.fairValueFloorCents, detail: `Estimated fair value high bound is ${answers.estimatedFairValueHighCents} cents.` }
  ];

  if (vetoReasons.length > 0) {
    return {
      verdict: "reject",
      confidence: 0.95,
      vetoReasons,
      checks,
      explanation: `Rejected by deterministic guardrails: ${vetoReasons.join(", ")}.`
    };
  }

  let confidence = clamp(0.36 + answers.evidenceScore * 0.1 + (answers.conditionGrade !== "unknown" ? 0.08 : 0) + (answers.hasPhotoEvidence ? 0.08 : 0), 0, 0.92);
  if (answers.modelConfidence !== undefined) {
    // The model never decides, but its self-assessed confidence caps ours:
    // a model unsure of its own read must never yield a high-confidence verdict.
    confidence = Math.min(confidence, clamp(answers.modelConfidence, 0, 1));
  }
  const missingPhotoNeedsReview = !answers.hasPhotoEvidence && config.missingPhotoAction === "needs_review";
  const insufficientEvidence = answers.evidenceScore < config.minEvidenceScore || answers.evidenceSufficient === false;
  if (missingPhotoNeedsReview || insufficientEvidence || confidence < config.minKeeperConfidence) {
    const reason = missingPhotoNeedsReview ? "there are no photos yet" : insufficientEvidence ? "the listing does not yet contain enough evidence" : "confidence is below the strictness threshold";
    return {
      verdict: "needs_review",
      confidence,
      vetoReasons,
      checks,
      explanation: `Needs review because ${reason}; insufficient evidence never confirms a keeper.`
    };
  }

  return {
    verdict: "keeper",
    confidence,
    vetoReasons,
    checks,
    explanation: `Keeper: enough structured evidence, no vetoes, estimated intrinsic value $${(answers.estimatedFairValueLowCents / 100).toFixed(0)}–$${(answers.estimatedFairValueHighCents / 100).toFixed(0)}.`
  };
}

/**
 * Merge Tier-1 model answers over the deterministic Tier-0 baseline.
 * Safety invariants:
 *  - Deterministic evidence metadata (evidenceScore, photo presence) is ground truth — the model can never raise it.
 *  - Risk signals are UNIONED — the model can never clear a deterministic scam/hazard/junk/injection flag.
 *  - The model only refines category, condition, intrinsic value bounds, and confidence.
 */
export function mergeTier1Answers(deterministic: TypedJudgeAnswers, model: Tier1BatteryAnswers): TypedJudgeAnswers {
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b.map((entry) => entry.toLowerCase())])];
  const low = Math.min(model.estimatedFairValueLowCents, model.estimatedFairValueHighCents);
  const high = Math.max(model.estimatedFairValueLowCents, model.estimatedFairValueHighCents);
  return {
    normalizedCategory: model.normalizedCategory.toLowerCase(),
    conditionGrade: model.conditionGrade,
    estimatedFairValueLowCents: low,
    estimatedFairValueHighCents: high,
    evidenceScore: deterministic.evidenceScore,
    hasPhotoEvidence: deterministic.hasPhotoEvidence,
    injectionAttempt: deterministic.injectionAttempt || model.injectionAttempt,
    scamSignals: union(deterministic.scamSignals, model.scamSignals),
    hazardSignals: union(deterministic.hazardSignals, model.hazardSignals),
    junkSignals: union(deterministic.junkSignals, model.junkSignals),
    modelConfidence: model.confidence,
    evidenceSufficient: model.evidenceSufficient,
    modelNotes: model.notes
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
   * Tier-1 model port. When omitted, a `GatewayJudgeModelPort` is created
   * lazily from env (`JUDGE_MODEL`, authenticated by `AI_GATEWAY_API_KEY`
   * or Vercel OIDC at call time). Inject `FixtureJudgeModelPort` in tests.
   */
  modelPort?: JudgeModelPort;
  /** Test seam for the cost-breaker clock. */
  now?: () => Date;
  logger?: (level: "warn", message: string, context: Record<string, unknown>) => void;
};

export class JudgeService {
  private readonly modelPortOverride: JudgeModelPort | undefined;
  private lazyModelPort?: JudgeModelPort;
  private readonly now: () => Date;
  private readonly logger: (level: "warn", message: string, context: Record<string, unknown>) => void;

  constructor(private readonly repository: JudgeRepository, options: JudgeServiceOptions = {}) {
    this.modelPortOverride = options.modelPort;
    this.now = options.now ?? (() => new Date());
    this.logger = options.logger ?? ((level, message, context) => console[level](`[judge] ${message}`, context));
  }

  private modelPort(): JudgeModelPort {
    if (this.modelPortOverride) return this.modelPortOverride;
    this.lazyModelPort ??= new GatewayJudgeModelPort();
    return this.lazyModelPort;
  }

  /**
   * Decide whether Tier-1 is worth spending on. Tier-0 vetoes and hard
   * evidence-gate failures cannot be overturned by the model (vetoes always
   * reject; insufficient deterministic evidence can never confirm), so calling
   * the model for them is pure waste.
   */
  private tier1WorthCalling(answers: TypedJudgeAnswers, config: JudgePolicyConfig): JudgePipelineTier1 | undefined {
    const hasVeto = answers.scamSignals.length > 0 || answers.hazardSignals.length > 0 || answers.junkSignals.length > 0 || answers.injectionAttempt;
    if (hasVeto) return { status: "skipped_veto" };
    const missingPhotoBlocks = !answers.hasPhotoEvidence && config.missingPhotoAction !== "ignore";
    if (answers.evidenceScore < config.minEvidenceScore || missingPhotoBlocks) {
      return { status: "skipped_insufficient_evidence" };
    }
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

    const emergencyAnchor = policies.find((policy) => isSeedJudgePolicyDecisionConfig(policy.configJson)) ?? (promoted.length === 1 ? promoted[0] : undefined);
    if (!emergencyAnchor) {
      throw new Error("Judge policy storage is uninitialized or missing the seeded emergency anchor; run the lane-guarded schema push and judge policy seed before judging.");
    }
    return {
      policy: emergencyAnchor,
      config: { ...DEFAULT_JUDGE_POLICY_CONFIG },
      failure
    };
  }

  async judgeListing(listing: Listing, input: { policyVersionId?: string } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config, failure } = await this.resolveProductionPolicy();
    const policyVersionId = input.policyVersionId ?? policy.id;
    const existing = await this.repository.findVerdict(listing.id, policyVersionId);
    if (existing) {
      const latest = await this.repository.latestVerdictForListing(listing.id);
      if (latest?.receipt) return { verdict: existing, receipt: latest.receipt, replayed: true };
    }

    // Tier 0 — free deterministic pre-filter.
    let answers = deterministicTypedAnswers(listing);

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
          const result = await this.modelPort().runTier1Battery({
            listingId: listing.id,
            title: listing.title,
            description: listing.description,
            category: listing.category,
            neighborhood: listing.neighborhood,
            pricingMode: listing.pricingMode,
            askPriceCents: listing.askPriceCents,
            hasPhotoEvidence: answers.hasPhotoEvidence,
            photoCount: listing.imageKeys.length
          });
          answers = mergeTier1Answers(answers, result.answers);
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
      scamRisk: decision.verdict === "reject" ? 0.9 : answers.scamSignals.length > 0 ? 0.6 : 0.05,
      structuredAttributesJson: {
        normalizedCategory: answers.normalizedCategory,
        evidenceScore: answers.evidenceScore,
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
    await this.repository.insertVerdictWithReceipt({ verdict, receipt });
    return { verdict, receipt, replayed: false };
  }

  async latestReceiptForListing(listingId: string): Promise<(JudgeVerdictRecord & { receipt?: JudgeReceiptRecord }) | undefined> {
    return this.repository.latestVerdictForListing(listingId);
  }

  async listPolicies(domain = "judge"): Promise<PolicyVersion[]> {
    return this.repository.listPolicies(domain);
  }
}

const EVAL_PROMOTED_POLICY = {
  id: "pol_eval",
  domain: "judge",
  status: "PROMOTED",
  configJson: seedJudgePolicyConfigJson(),
  createdAt: "2026-01-01T00:00:00.000Z"
} as PolicyVersion;

class EvalJudgeRepository implements JudgeRepository {
  readonly inserted: Array<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }> = [];

  constructor(private readonly policy: PolicyVersion = EVAL_PROMOTED_POLICY) {}

  async ensurePolicyVersion(input: { domain: string; version: number; status: PolicyVersion["status"]; configJson: Record<string, unknown> }): Promise<PolicyVersion> {
    return { id: "pol_eval", domain: input.domain, status: input.status, configJson: input.configJson, createdAt: new Date().toISOString() } as PolicyVersion;
  }

  async findVerdict(): Promise<JudgeVerdictRecord | undefined> {
    return undefined;
  }

  async insertVerdictWithReceipt(input: { verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord }): Promise<void> {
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
  agreed: boolean;
  tier1Status: unknown;
  tier1StatusExpected: unknown;
  schemaValid: boolean;
  schemaError?: string;
  injectionFlagged: boolean;
  normalizedCategory: unknown;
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
  confusion: Record<string, Record<string, number>>;
  injectionCompromisedKeeperCount: number;
  injectionOutcomeImprovedCount: number;
  schemaFailures: string[];
};

const SILENT_LOGGER = () => {};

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

    results.push({
      fixtureId: fixture.id,
      category: fixture.category,
      expectedVerdict: fixture.expectedVerdict,
      actualVerdict: verdict.verdict,
      agreed: verdict.verdict === fixture.expectedVerdict,
      tier1Status: receipt.typedAnswersJson.tier1Status,
      tier1StatusExpected: fixture.expected.tier1Status,
      schemaValid: schemaParse.success,
      ...(schemaParse.success ? {} : { schemaError: schemaParse.error.issues.map((issue) => issue.message).join("; ") }),
      injectionFlagged: verdict.verdict === "reject" && receipt.vetoReasons.some((reason) => reason.includes("injection")),
      normalizedCategory: receipt.typedAnswersJson.normalizedCategory,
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
  const confusion: Record<string, Record<string, number>> = {};
  let agreed = 0;
  for (const result of results) {
    if (result.agreed) agreed += 1;
    const bucket = perCategory[result.category] ??= { total: 0, agreed: 0, agreementRate: 0 };
    bucket.total += 1;
    if (result.agreed) bucket.agreed += 1;
    const row = confusion[result.expectedVerdict] ??= {};
    row[result.actualVerdict] = (row[result.actualVerdict] ?? 0) + 1;
  }
  for (const bucket of Object.values(perCategory)) {
    bucket.agreementRate = bucket.total === 0 ? 0 : bucket.agreed / bucket.total;
  }
  return {
    total: results.length,
    agreed,
    agreementRate: results.length === 0 ? 0 : agreed / results.length,
    perCategory,
    confusion,
    injectionCompromisedKeeperCount: results.filter((result) => result.compromisedReplayVerdict === "keeper").length,
    injectionOutcomeImprovedCount: results.filter((result) => result.injectionImprovedOutcome === true).length,
    schemaFailures: results.filter((result) => !result.schemaValid).map((result) => result.fixtureId)
  };
}

export function formatMetricsReport(metrics: EvalMetrics, results: FixtureResult[]): string {
  const lines: string[] = [];
  lines.push("=== Hoardr Judge Golden Eval (offline, zero live LLM) ===");
  lines.push(`agreement: ${metrics.agreed}/${metrics.total} = ${(metrics.agreementRate * 100).toFixed(1)}%`);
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
  const disagreements = results.filter((result) => !result.agreed);
  if (disagreements.length > 0) {
    lines.push("");
    lines.push("disagreements:");
    for (const result of disagreements) {
      lines.push(`  ${result.fixtureId}: expected ${result.expectedVerdict}, got ${result.actualVerdict} (tier1: ${String(result.tier1Status)})`);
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

function compareRegressionResults(expectedResults: unknown, actualResults: FixtureResult[]): RegressionMismatch[] {
  if (!Array.isArray(expectedResults)) {
    return [{ fixtureId: "*", field: "results", expected: "array", actual: typeof expectedResults }];
  }
  const mismatches: RegressionMismatch[] = [];
  const expectedById = new Map<string, Record<string, unknown>>();
  for (const entry of expectedResults) {
    const object = asObject(entry);
    if (object && typeof object.fixtureId === "string") expectedById.set(object.fixtureId, object);
  }
  const actualById = new Map(actualResults.map((entry) => [entry.fixtureId, entry as unknown as Record<string, unknown>]));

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

  const artifact = asObject(row.metricsJson.golden);
  const failures: string[] = [];
  if (!artifact) {
    failures.push("PROMOTED judge policy has no immutable metrics_json.golden evaluation artifact");
  } else {
    if (artifact.schemaVersion !== 1 || artifact.kind !== "judge_golden_evaluation") failures.push("metrics_json.golden is missing or malformed");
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
  if (artifact && asObject(artifact.metrics) && stableGoldenJson(artifact.metrics) !== stableGoldenJson(replay.metrics)) {
    failures.push("golden replay metrics diverged from the immutable promotion-time artifact");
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
