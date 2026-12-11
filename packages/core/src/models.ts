/**
 * Central model registry — the single place every model pick in the system
 * lives. Two concerns, deliberately separated:
 *
 * 1. ROLES — which model fills which slot in the architecture. One entry
 *    per AI call site: changing a renderer is a one-line edit here (or an
 *    env var at runtime); no port hardcodes a gateway id. Keep this table
 *    current — it is the founder's observability surface for "what are we
 *    paying which vendor, for what".
 * 2. PRICING — approximate USD-per-token rates, keyed by gateway id (not
 *    role: one model can fill two roles). ESTIMATE-ONLY: it feeds the
 *    synchronous budget breaker and seeds receipt cost at write time. The
 *    source of truth for real spend is AI Gateway's own telemetry — every
 *    response carries providerMetadata.gateway.generationId and the ports
 *    capture it; SqlJudgeRepository.reconcileModelCosts() rewrites stored
 *    costs to the gateway's metered totalCost once usage ingests.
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
  /** Cascade rung 2 — re-produces verifier-flagged claims with the raw Jev
   * verdicts as evidence. Separate entry so the rewrite pass can run a
   * different renderer than rung 0. */
  | "listingReproducer"
  /** Hoardr agent harness chat — user-facing conversational model. */
  | "agentChat"
  /** Project-intake chat surface (mobile_project_intake) — the OpenUI
   * checklist-generation conversation. Separate entry so the structured
   * intake flow can run a different renderer than general chat. */
  | "agentProjectIntake"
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
    notes: "System-Two reasoner. meta/muse-ember-1.1 trial blocked (2026-12-11): Meta enforces OpenAI-strict structured outputs — 'required' must cover every property, incompatible with EscalationObjectSchema's nested optionals until the port gains a nullable-schema or text+parse path."
  },
  listingProducer: {
    model: "google/gemini-2.5-flash",
    envVar: "LISTING_PRODUCER_MODEL",
    notes: "Layer-B rung 0 — open claims the JEV cascade verifies. Cheap vision is correct here; spend goes to the verifier rungs."
  },
  listingReproducer: {
    model: "google/gemini-2.5-flash",
    envVar: "LISTING_REPRODUCER_MODEL",
    notes: "Layer-B rung 2 — rewrite of verifier-flagged claims with raw Jev verdicts as evidence. Lower volume than rung 0; quality matters more than latency here."
  },
  agentChat: {
    model: "google/gemini-2.5-flash",
    envVar: "AGENT_CHAT_MODEL",
    notes: "Hoardr conversational harness (mobile_chat surface). Shares the producer model today — independent role because the chat UX and producer workloads have different latency/quality tradeoffs."
  },
  agentProjectIntake: {
    model: "google/gemini-2.5-flash",
    envVar: "AGENT_PROJECT_INTAKE_MODEL",
    notes: "Project-intake conversational surface — the OpenUI checklist-generation chat. Structured-output-heavy turn shapes make this the first candidate for a stronger renderer if intake quality wobbles."
  },
  demandEmbedding: {
    model: "google/gemini-embedding-001",
    envVar: "DEMAND_EMBEDDING_MODEL",
    notes: "Taste-embedding renderer — changing it invalidates stored vectors; a switch is a re-embedding migration, not a config tweak. Resolved in createGatewayEmbeddingPort via the injected-env read (test seam), same envVar name."
  },
  listingCopy: {
    model: "google/gemini-2.5-flash",
    envVar: "LISTING_COPY_MODEL",
    notes: "Draft copy generation — latency-sensitive (human waiting in the snap-to-give flow), quality-uncritical since the human edits."
  },
  desireBatcher: {
    model: "google/gemini-2.5-flash-lite",
    envVar: "DESIRE_BATCHER_MODEL",
    notes: "Tier-1.5 Taste Curator — promoted to flash-lite 2026-12-11 on founder cost call ($0.00022 vs $0.00113/listing, 5× cheaper, ~16s/batch). Known probe-proven tradeoff vs flash: softer craftTier/qualityFlags judgment (missed mostly_trash_lot on the 24-listing benchmark) — monitor flag recall. Google models always invoke with thinkingBudget: 0."
  },
  desireBatcherFallback: {
    model: "google/gemini-2.5-flash-lite",
    envVar: "DESIRE_BATCHER_FALLBACK_MODEL",
    notes: "Breaker-fallback slot — currently identical to the primary since the 2026-12-11 lite promotion removed the cheaper step. Kept as the swap point for a backup renderer; meta/muse-ember-1.1 is probe-proven 24/24 valid at $0 but ~4× slower (artifacts/desire-v21-muse-ember-dev.md)."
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

/* ------------------------------------------------------------------ */
/* Gateway telemetry — the source of truth for real spend.             */
/* ------------------------------------------------------------------ */

/** The AI Gateway generation id stamped on every served call — the join key
 * back to the gateway's own record (`GET /v1/generation`, `getGenerationInfo`).
 * Surfaced by the AI SDK as `providerMetadata.gateway.generationId` on
 * generateText/generateObject/decide/embed results. */
export function gatewayGenerationId(result: { providerMetadata?: unknown } | undefined | null): string | undefined {
  const meta = (result?.providerMetadata as Record<string, unknown> | undefined)?.["gateway"] as { generationId?: unknown } | undefined;
  return typeof meta?.generationId === "string" ? meta.generationId : undefined;
}

/** Real billed cost stamped on the response itself — `providerMetadata.gateway`
 * carries the metered breakdown (`gatewayCost` = totalCost incl. surcharges,
 * matching GET /v1/generation's totalCost). Returns micros, or undefined when
 * the gateway didn't stamp a cost (e.g. some BYOK/decision-model paths) — the
 * caller falls back to the MODEL_PRICING estimate. */
export function gatewayInlineCostMicros(result: { providerMetadata?: unknown } | undefined | null): number | undefined {
  const meta = (result?.providerMetadata as Record<string, unknown> | undefined)?.["gateway"] as { gatewayCost?: unknown; cost?: unknown } | undefined;
  const raw = meta?.gatewayCost ?? meta?.cost;
  const usd = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(usd) ? Math.ceil(usd * 1_000_000) : undefined;
}

/** providerOptions block attaching reporting tags to a gateway request —
 * `role:*` makes the gateway's Logs/Custom Reporting answer "spend per role"
 * without our own pricing table. */
export function gatewayRoleTags(role: ModelRole): { gateway: { tags: string[] } } {
  return { gateway: { tags: [`role:${role}`] } };
}

/** Real metered cost for served generations, in micros — the gateway's own
 * record, versus the MODEL_PRICING estimate. Usage events ingest
 * asynchronously, so lookups retry HTTP 404s (per the AI Gateway usage docs).
 * Returns undefined when any generation is not resolvable within the retry
 * budget — callers keep the estimate in that case. */
export async function generationCostMicros(
  generationIds: readonly string[],
  options: {
    retries?: number;
    delayMs?: number;
    /** Test seam: overrides the gateway lookup. */
    lookup?: (id: string) => Promise<{ totalCost: number }>;
    sleep?: (ms: number) => Promise<void>;
  } = {}
): Promise<number | undefined> {
  if (generationIds.length === 0) return undefined;
  const retries = options.retries ?? 6;
  const delayMs = options.delayMs ?? 2_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const lookup = options.lookup ?? (async (id: string) => (await (await import("ai")).gateway.getGenerationInfo({ id })) as { totalCost: number });
  let micros = 0;
  for (const id of generationIds) {
    let resolved: { totalCost: number } | undefined;
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        resolved = await lookup(id);
        break;
      } catch (error) {
        const status = typeof error === "object" && error !== null && "statusCode" in error ? (error as { statusCode?: unknown }).statusCode : undefined;
        if (status !== 404 || attempt === retries - 1) return undefined;
        await sleep(delayMs);
      }
    }
    if (!resolved) return undefined;
    micros += Math.ceil(resolved.totalCost * 1_000_000);
  }
  return micros;
}
