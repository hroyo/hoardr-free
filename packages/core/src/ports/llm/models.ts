/**
 * Central model registry — the single place every model pick in the system
 * lives. Two concerns, deliberately separated:
 *
 * 1. ROLES — which model fills which slot in the architecture. Changing a
 *    renderer is a one-line edit here (or an env var at runtime); no port
 *    hardcodes a gateway id. Keep this table current — it is the founder's
 *    observability surface for "what are we paying which vendor, for what".
 * 2. PRICING — approximate USD-per-token rates for cost estimation, keyed by
 *    gateway id (not role: one model can fill two roles). Feeds only the
 *    budget breaker + receipt accounting, never billing.
 *
 * Adding a model: pricing entry here, role assignment here, done.
 */

export type ModelPricing = { input: number; output: number };

/** Approximate static price table, USD per token, for models routed through
 * AI Gateway. Values from https://ai-gateway.vercel.sh/v1/models on 2026-12;
 * refresh when changing a renderer. */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  "typesafe-ai/jev-1.14.0": { input: 0.00000004, output: 0 },
  "openai/gpt-5-nano": { input: 0.00000005, output: 0.0000004 },
  "openai/gpt-5-mini": { input: 0.00000025, output: 0.000002 },
  "google/gemini-2.5-flash": { input: 0.0000003, output: 0.0000025 },
  "google/gemini-2.5-flash-lite": { input: 0.0000001, output: 0.0000004 },
  "google/gemini-embedding-001": { input: 0.00000015, output: 0 },
  // haiku-5.5 rates carried over from 4.5 pending verification — estimate-only.
  "anthropic/claude-haiku-5.5": { input: 0.000001, output: 0.000005 },
  // muse-ember is provider-free while Meta subsidizes onboarding — zero rates
  // are CORRECT today but mean spend through this model is invisible to the
  // daily cost breaker. Revisit when real pricing lands; do not let the zero
  // leak into a post-free-tier world unnoticed.
  "meta/muse-ember-1.1": { input: 0, output: 0 }
};

/** Fallback assuming a cheap small model; clearly approximate. */
const DEFAULT_PRICE: ModelPricing = { input: 0.0000001, output: 0.0000004 };

export type ModelRole =
  /** Tier-1 judge battery — TypeSafe's decision model. The instrument itself:
   * per-question calibrated distributions. Not swappable for a chat model. */
  | "jevBattery"
  /** System-Two escalation lane — a reasoner-class chat model re-answering
   * the same typed battery with prior distributions as evidence. */
  | "judgeEscalation"
  /** Layer-B producer — cheap vision model emitting open claims/vibeTags/
   * visualSummary that JEV nouls then verify. */
  | "listingProducer"
  /** Scout/agent harness chat — user-facing conversational model. */
  | "agentChat"
  /** Demand-side taste embeddings. */
  | "demandEmbedding"
  /** Snap-to-Give draft copywriter — title/description generation from the
   * client-lane extraction. Presentation text, not judgment. */
  | "listingCopy"
  /** Tier-1.5 Taste Curator — single-pass batch vision extraction of the
   * SupplyDesireProfile over ~12 keepers side-by-side (SERENDIPITY v2 §4).
   * Runs with thinkingBudget: 0 — measured 2.3× cheaper, 3.2× faster AND
   * sharper calibration than thinking-on. */
  | "desireBatcher"
  /** Cost-breaker fallback + brand-only bulk backfill — 5× cheaper but
   * softer editorial judgment (probe-proven), so never the primary. */
  | "desireBatcherFallback";

export type ModelRoleEntry = {
  /** Default gateway id — pinned, never floating. */
  model: string;
  /** Runtime override seam — env var checked before the default. */
  envVar?: string;
  notes: string;
};

export const MODEL_ROLES: Record<ModelRole, ModelRoleEntry> = {
  jevBattery: {
    model: "typesafe-ai/jev-1.14.0",
    notes: "The calibrated decision instrument — per-question probability distributions. Deliberately no env override: the battery's calibration evidence is pinned to this renderer."
  },
  judgeEscalation: {
    model: "anthropic/claude-haiku-5.5",
    envVar: "JUDGE_ESCALATION_MODEL",
    notes: "System-Two reasoner. Trial candidate: meta/muse-ember-1.1 (free-tier, reasoning-level dial) — evaluate resolution-vs-agreement on real holds before switching this default."
  },
  listingProducer: {
    model: "google/gemini-2.5-flash",
    envVar: "LISTING_PRODUCER_MODEL",
    notes: "Layer-B rung 0 — open claims the JEV cascade verifies. Cheap vision is correct here; spend goes to the verifier rungs."
  },
  agentChat: {
    model: "google/gemini-2.5-flash",
    envVar: "AGENT_CHAT_MODEL",
    notes: "Scout conversational harness. Shares the producer model today — independent role because the chat UX and producer workloads have different latency/quality tradeoffs."
  },
  demandEmbedding: {
    model: "google/gemini-embedding-001",
    notes: "Taste-embedding renderer — changing it invalidates stored vectors; a switch is a re-embedding migration, not a config tweak."
  },
  listingCopy: {
    model: "google/gemini-2.5-flash",
    envVar: "LISTING_COPY_MODEL",
    notes: "Draft copy generation — latency-sensitive (human waiting in the snap-to-give flow), quality-uncritical since the human edits."
  },
  desireBatcher: {
    model: "google/gemini-2.5-flash",
    envVar: "DESIRE_BATCHER_MODEL",
    notes: "Tier-1.5 Taste Curator — probe-proven primary ($0.00113/listing, 24/24 Zod-valid with thinkingBudget: 0). Always invoke with providerOptions.google.thinkingConfig.thinkingBudget = 0."
  },
  desireBatcherFallback: {
    model: "google/gemini-2.5-flash-lite",
    envVar: "DESIRE_BATCHER_FALLBACK_MODEL",
    notes: "Cost-breaker fallback + standalone brand-only backfill ($0.00022/listing, 5× cheaper). Softer craftTier/qualityFlags judgment vs flash — probe-proven, so fallback only."
  }
};

/** Resolve the effective model for a role: env override wins, pinned default
 * otherwise. Ports call this at construction — never hardcode a gateway id. */
export function modelIdFor(role: ModelRole): string {
  const entry = MODEL_ROLES[role];
  return (entry.envVar ? process.env[entry.envVar] : undefined) ?? entry.model;
}

/** 1 USD = 1,000,000 micros. Unknown models price at the cheap-small fallback —
 * clearly approximate, observational use only. */
export function estimateCostMicros(model: string, inputTokens: number, outputTokens: number): number {
  const price = MODEL_PRICING[model] ?? DEFAULT_PRICE;
  return Math.ceil((inputTokens * price.input + outputTokens * price.output) * 1_000_000);
}
