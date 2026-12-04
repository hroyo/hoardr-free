import { createHash, randomUUID } from "node:crypto";
import { HoardrDomainError, type ConditionGrade, type JudgeReceipt, type JudgeVerdict, type Listing, type PolicyVersion } from "@hoardr/contracts";

export type JudgePolicyConfig = {
  minKeeperConfidence: number;
  minEvidenceScore: number;
  maxModelCostMicrosPerDay: number;
  missingPhotoAction: "reject" | "needs_review" | "ignore";
  fairValueFloorCents: number;
};

export const DEFAULT_JUDGE_POLICY_CONFIG: JudgePolicyConfig = {
  minKeeperConfidence: 0.68,
  minEvidenceScore: 2,
  maxModelCostMicrosPerDay: 5_000_000,
  missingPhotoAction: "needs_review",
  fairValueFloorCents: 500
};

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
  const missingPhotoNeedsReview = !answers.hasPhotoEvidence && config.missingPhotoAction === "needs_review";
  const insufficientEvidence = answers.evidenceScore < config.minEvidenceScore;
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

function policyConfig(policy: PolicyVersion): JudgePolicyConfig {
  return { ...DEFAULT_JUDGE_POLICY_CONFIG, ...(policy.configJson as Partial<JudgePolicyConfig>) };
}

function stablePolicyId(config: JudgePolicyConfig): string {
  const digest = createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  return `pol_judge_${digest}`;
}

export class JudgeService {
  constructor(private readonly repository: JudgeRepository) {}

  private async promotedPolicy(): Promise<{ policy: PolicyVersion; config: JudgePolicyConfig }> {
    const id = stablePolicyId(DEFAULT_JUDGE_POLICY_CONFIG);
    const policy = await this.repository.ensurePolicyVersion({
      domain: "judge",
      version: 1,
      status: "PROMOTED",
      configJson: DEFAULT_JUDGE_POLICY_CONFIG as unknown as Record<string, unknown>
    });
    return { policy: policy.id === id ? policy : { ...policy, id: policy.id }, config: policyConfig(policy) };
  }

  async judgeListing(listing: Listing, input: { policyVersionId?: string } = {}): Promise<{ verdict: JudgeVerdictRecord; receipt: JudgeReceiptRecord; replayed: boolean }> {
    const { policy, config } = await this.promotedPolicy();
    const policyVersionId = input.policyVersionId ?? policy.id;
    const existing = await this.repository.findVerdict(listing.id, policyVersionId);
    if (existing) {
      const latest = await this.repository.latestVerdictForListing(listing.id);
      if (latest?.receipt) return { verdict: existing, receipt: latest.receipt, replayed: true };
    }

    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const spent = await this.repository.modelCostMicrosSince(dayStart.toISOString());
    if (spent >= config.maxModelCostMicrosPerDay) {
      throw new HoardrDomainError("CAP_EXCEEDED", "Daily judge spend cap has been reached.");
    }

    const answers = deterministicTypedAnswers(listing);
    const decision = decideJudgeVerdict(answers, config);
    const now = new Date().toISOString();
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
        hasPhotoEvidence: answers.hasPhotoEvidence
      },
      modelCostMicros: 0,
      worthExplanation: decision.explanation,
      createdAt: now
    };
    const receipt: JudgeReceiptRecord = {
      id: `jrc_${randomUUID()}`,
      verdictId: verdict.id,
      listingId: listing.id,
      verdict,
      deterministicChecks: decision.checks,
      modelCalls: [],
      typedAnswersJson: answers as unknown as Record<string, unknown>,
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
