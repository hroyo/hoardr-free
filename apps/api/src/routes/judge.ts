import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices, modelImagesProviderFor } from "../realtime/composition.js";
import {
  buildJudgeRegressionAlarmCommand,
  catalogProjectionFromVerdict,
  diffFlagResolution,
  isJudgeShadowSampledListing,
  JudgeService,
  JudgeShadowCostYieldError,
  judgeShadowCostDecision,
  parseJudgePolicyConfigJson,
  runJudgeRegressionBackcheck,
  runLiveGoldenReplay,
  formatLiveReplayReport,
  selectNeedsReviewRescueBatch,
  buildJudgeWorldDriftAlarmCommand,
  emptyJudgeWorldDistribution,
  evaluateJudgeWorldDrift,
  runDesireBatch,
  assembleDesireProfile,
  JevJudgeModelPort,
  desireMirrorAttrs,
  desireJevFacts,
  DESIRE_BATCH_SIZE,
  type JudgeRegressionBackcheckResult,
  type JudgePolicyRegressionRow
} from "@hoardr/core";
import { SqlJudgeRepository } from "../realtime/sql-judge-repository.js";
import { SqlSupplyRepository } from "../realtime/sql-supply-repository.js";
import { desireMediaForListings } from "../realtime/desire-media.js";
import type { PolicyVersion } from "@hoardr/contracts";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const judgeListingSchema = z.object({
  listingId: z.string().min(1),
  policyVersionId: z.string().min(1).optional(),
  /** Force a fresh battery over an existing verdict — the backfill path for
   * new attrs (JEV audit §6): without it, judged listings replay and stale
   * structuredAttributes keep their old vocabulary. */
  recompute: z.boolean().optional()
});

const resolveFlagSchema = z.object({
  status: z.enum(["resolved", "dismissed"]),
  note: z.string().max(2000).optional()
});

function invalid(error: ZodError): Response {
  return Response.json({ type: "invalid_arguments", message: "Request body failed validation.", issues: error.issues }, { status: 400 });
}

async function parseBody<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    return schema.parse(await c.req.json());
  } catch (error) {
    if (error instanceof ZodError) return invalid(error);
    throw error;
  }
}

function hasScope(c: ApiContext, scope: string): boolean {
  const principal = c.get("principal");
  return principal.scopes.includes("*") || principal.scopes.includes(scope);
}

function forbidden(c: ApiContext, scope: string) {
  return c.json({ type: "untrusted_sender", message: `Missing required scope: ${scope}` }, 403);
}

function internalWorkerOnly(c: ApiContext): Response | undefined {
  if (c.get("credentialKind") !== "internal_worker") {
    return c.json({ type: "untrusted_sender", message: "This operation requires the internal worker credential." }, 403);
  }
  return undefined;
}

/** Plan 22 audit gate: flag queue + resolve are founder-tier surfaces.
 * `principal.trustTier` is already resolved by the auth middleware —
 * users.trust_tier for sessions, 5 for the internal worker credential.
 * Unlike the supply.ts flag gate (flagger_id fk→users.id needs a real
 * user), resolvedBy is free-text inside resolution_json — a tier≥4
 * system actor resolves headlessly under its own actorId. */
function requireAuditTier(c: ApiContext): { flaggerId: string } | Response {
  const principal = c.get("principal");
  const flaggerId =
    principal.actorType === "human" ? principal.actorId : (principal.onBehalfOfUserId ?? principal.actorId);
  if (!flaggerId || principal.trustTier < 4) {
    return c.json({ type: "untrusted_sender", message: "Listing flags require trustTier ≥ 4." }, 403);
  }
  return { flaggerId };
}


type OpsAlarmWebhookResult =
  | { configured: false; delivery: "not_configured" }
  | { configured: true; delivered: true; status: number }
  | { configured: true; delivered: false; error: string };

async function publishOpsAlarmWebhook(payload: Record<string, unknown>): Promise<OpsAlarmWebhookResult> {
  const rawUrl = process.env.OPS_ALARM_WEBHOOK_URL;
  if (!rawUrl) return { configured: false, delivery: "not_configured" };
  try {
    const url = new URL(rawUrl);
    const localhost = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(localhost && url.protocol === "http:")) {
      return { configured: true, delivered: false, error: "OPS_ALARM_WEBHOOK_URL must use https (localhost http is allowed for lane testing)" };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!response.ok) return { configured: true, delivered: false, error: `ops alarm webhook returned HTTP ${response.status}` };
      return { configured: true, delivered: true, status: response.status };
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    return { configured: true, delivered: false, error: error instanceof Error ? error.message : String(error) };
  }
}

type PromotedPolicySqlRow = {
  id: string;
  domain: string;
  status: PolicyVersion["status"];
  config_json: Record<string, unknown> | string;
  metrics_json: Record<string, unknown> | string;
  created_at: Date | string;
};

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function regressionResponseShape(backcheck: JudgeRegressionBackcheckResult): Record<string, unknown> {
  return {
    checkedAt: backcheck.checkedAt,
    corpusHash: backcheck.corpusHash,
    fixtureCount: backcheck.fixtureCount,
    ...(backcheck.policyVersionId ? { policyVersionId: backcheck.policyVersionId } : {}),
    failures: backcheck.failures,
    mismatchCount: backcheck.mismatches.length,
    mismatches: backcheck.mismatches.slice(0, 25),
    ...(backcheck.currentMetrics ? { currentMetrics: backcheck.currentMetrics } : {}),
    resultFingerprint: backcheck.resultFingerprint
  };
}

type ShadowListingRow = {
  id: string;
  incumbent_verdict_id: string;
  incumbent_verdict: "keeper" | "reject" | "needs_review";
  incumbent_confidence: number;
};

type ShadowAggregateRow = {
  compared_count: string | number;
  divergence_count: string | number;
};

type ShadowDivergenceRow = {
  listing_id: string;
  incumbent_verdict: string;
  candidate_verdict: string;
  incumbent_confidence: number;
  candidate_confidence: number;
  candidate_created_at: Date | string;
};

function boundedInteger(raw: string | null, fallback: number, min: number, max: number): number {
  const parsed = raw ? Number(raw) : fallback;
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function boundedNumber(raw: string | null, fallback: number, min: number, max: number): number {
  const parsed = raw ? Number(raw) : fallback;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

async function refreshShadowDivergenceArtifact(input: {
  services: ReturnType<typeof getApiServices>;
  incumbentPolicyVersionId: string;
  candidatePolicyVersionId: string;
}): Promise<Record<string, unknown>> {
  const counts = await input.services.client.sql<ShadowAggregateRow[]>`
    select count(*) as compared_count,
      count(*) filter (where candidate.verdict <> incumbent.verdict) as divergence_count
    from verdicts candidate
    inner join verdicts incumbent
      on incumbent.listing_id = candidate.listing_id
      and incumbent.policy_version_id = ${input.incumbentPolicyVersionId}
    where candidate.policy_version_id = ${input.candidatePolicyVersionId}
  `;
  const divergenceRows = await input.services.client.sql<ShadowDivergenceRow[]>`
    select candidate.listing_id, incumbent.verdict as incumbent_verdict, candidate.verdict as candidate_verdict,
      incumbent.confidence as incumbent_confidence, candidate.confidence as candidate_confidence,
      candidate.created_at as candidate_created_at
    from verdicts candidate
    inner join verdicts incumbent
      on incumbent.listing_id = candidate.listing_id
      and incumbent.policy_version_id = ${input.incumbentPolicyVersionId}
    where candidate.policy_version_id = ${input.candidatePolicyVersionId}
      and candidate.verdict <> incumbent.verdict
    order by candidate.created_at desc
    limit 100
  `;
  const artifact = {
    schemaVersion: 1,
    kind: "judge_shadow_divergence",
    generatedAt: new Date().toISOString(),
    comparedCount: Number(counts[0]?.compared_count ?? 0),
    divergenceCount: Number(counts[0]?.divergence_count ?? 0),
    divergences: divergenceRows.map((row) => ({
      listingId: row.listing_id,
      incumbentPolicyVersionId: input.incumbentPolicyVersionId,
      candidatePolicyVersionId: input.candidatePolicyVersionId,
      incumbentVerdict: row.incumbent_verdict,
      candidateVerdict: row.candidate_verdict,
      incumbentConfidence: row.incumbent_confidence,
      candidateConfidence: row.candidate_confidence,
      candidateJudgedAt: iso(row.candidate_created_at)
    }))
  };
  await input.services.client.sql`
    update policy_versions
    set metrics_json = jsonb_set(metrics_json, '{shadow}', ${JSON.stringify(artifact)}::jsonb, true)
    where id = ${input.candidatePolicyVersionId} and domain = 'judge' and status = 'EVALUATING'
  `;
  return artifact;
}

async function executeShadowSweep(c: ApiContext): Promise<Record<string, unknown>> {
  const services = getApiServices();
  const url = new URL(c.req.url);
  const limit = boundedInteger(url.searchParams.get("limit"), 10, 1, 100);
  const lookbackHours = boundedInteger(url.searchParams.get("lookbackHours"), 72, 1, 24 * 30);
  const policies = await services.judge.listPolicies("judge");
  const evaluating = policies.filter((policy) => policy.status === "EVALUATING");
  if (evaluating.length === 0) {
    return { status: "no_evaluating_candidate", sampledCount: 0, processedCount: 0, userVisibleWrites: false };
  }
  if (evaluating.length > 1) {
    return { status: "refused_ambiguous_evaluating_candidates", evaluatingPolicyVersionIds: evaluating.map((policy) => policy.id), sampledCount: 0, processedCount: 0, userVisibleWrites: false };
  }
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) {
    return { status: "refused_invalid_promoted_state", promotedCount: promoted.length, sampledCount: 0, processedCount: 0, userVisibleWrites: false };
  }
  const candidate = evaluating[0]!;
  const incumbent = promoted[0]!;
  const parsedConfig = parseJudgePolicyConfigJson(candidate.configJson);
  if ("error" in parsedConfig) {
    return { status: "refused_invalid_candidate_config", candidatePolicyVersionId: candidate.id, error: parsedConfig.error, sampledCount: 0, processedCount: 0, userVisibleWrites: false };
  }

  const cutoff = new Date(Date.now() - lookbackHours * 60 * 60 * 1000).toISOString();
  const rows = await services.client.sql<ShadowListingRow[]>`
    select listing.id, incumbent.id as incumbent_verdict_id, incumbent.verdict as incumbent_verdict, incumbent.confidence as incumbent_confidence
    from listings listing
    inner join verdicts incumbent
      on incumbent.listing_id = listing.id
      and incumbent.policy_version_id = ${incumbent.id}
    left join verdicts candidate
      on candidate.listing_id = listing.id
      and candidate.policy_version_id = ${candidate.id}
    where listing.created_at >= ${cutoff}
      and candidate.id is null
    order by listing.created_at desc
    limit 500
  `;
  const sampled = rows.filter((row) => isJudgeShadowSampledListing(row.id)).slice(0, limit);
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const costRepository = new SqlJudgeRepository(services.client);
  let totalSpentMicros = await costRepository.modelCostMicrosSince(dayStart.toISOString());
  const shadowCostRows = await services.client.sql<Array<{ total: number | string | null }>>`
    select coalesce(sum(model_cost_micros), 0) as total
    from verdicts
    where created_at >= ${dayStart.toISOString()} and policy_version_id = ${candidate.id}
  `;
  let shadowSpentMicros = Number(shadowCostRows[0]?.total ?? 0);

  const judged: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  let costYield: Record<string, unknown> | undefined;
  for (const row of sampled) {
    const decision = judgeShadowCostDecision({
      totalSpentMicros,
      shadowSpentMicros,
      dailyCapMicros: parsedConfig.config.maxModelCostMicrosPerDay
    });
    if (!decision.permitted) {
      costYield = { reason: decision.reason, totalSpentMicros, shadowSpentMicros, shadowCapMicros: decision.shadowCapMicros, dailyCapMicros: parsedConfig.config.maxModelCostMicrosPerDay };
      break;
    }
    try {
      const listing = await services.supply.getListing(row.id);
      if (!listing) {
        errors.push({ listingId: row.id, error: "listing disappeared before shadow judging" });
        continue;
      }
      const result = await services.client.sql.begin(async (sql) => {
        const shadowJudge = new JudgeService(new SqlJudgeRepository({ sql: sql as never }), {
          modelImages: modelImagesProviderFor(new SqlSupplyRepository({ sql: sql as never }), services.storage)
        });
        return shadowJudge.judgeListingUnderPolicy(listing, candidate, { yieldOnCostBreaker: true });
      });
      totalSpentMicros += result.verdict.modelCostMicros;
      shadowSpentMicros += result.verdict.modelCostMicros;
      judged.push({
        listingId: row.id,
        incumbentVerdict: row.incumbent_verdict,
        candidateVerdict: result.verdict.verdict,
        diverged: row.incumbent_verdict !== result.verdict.verdict,
        replayed: result.replayed,
        modelCostMicros: result.verdict.modelCostMicros,
        tier1Status: result.verdict.structuredAttributesJson.tier1Status
      });
    } catch (error) {
      if (error instanceof JudgeShadowCostYieldError) {
        costYield = { reason: "daily_cost_breaker", totalSpentMicros: error.spentMicros, shadowSpentMicros, dailyCapMicros: parsedConfig.config.maxModelCostMicrosPerDay };
        break;
      }
      errors.push({ listingId: row.id, error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) });
    }
  }

  const divergenceArtifact = await refreshShadowDivergenceArtifact({
    services,
    incumbentPolicyVersionId: incumbent.id,
    candidatePolicyVersionId: candidate.id
  });
  // Cost truth pass: rewrite estimate-seeded model_cost_micros with the
  // gateway's metered cost — by sweep end, early generations have ingested.
  const costReconcile = await costRepository.reconcileModelCosts().catch(() => undefined);
  return {
    status: costYield ? "yielded_under_cost_pressure" : "completed",
    incumbentPolicyVersionId: incumbent.id,
    candidatePolicyVersionId: candidate.id,
    lookbackHours,
    candidatePoolCount: rows.length,
    sampledCount: sampled.length,
    processedCount: judged.length,
    divergenceArtifact,
    judged,
    errors,
    ...(costYield ? { costYield } : {}),
    ...(costReconcile ? { costReconcile } : {}),
    userVisibleWrites: false
  };
}

async function shadowSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeShadowSweep(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, 200);
}

type NeedsReviewRescueRow = {
  id: string;
  verdict_id: string;
  judged_at: Date | string;
  tier1_status: string | null;
  verdict_photo_count: number | string | null;
  current_photo_count: number | string | null;
  // Prior tier-1 measured state — the escalation pass's evidence. Only read
  // when routing to the reasoner; null for degraded/skipped verdicts.
  prior_typed_answers: Record<string, unknown> | null;
  deterministic_checks: Array<{ key: string; passed: boolean; detail: string }> | null;
};

function numeric(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

/** Re-examine production needs_review limbo through the same command/event/write-back path as a normal production judgment. The sweep is deliberately small and time-gated: it rescues changed or recoverable evidence without spinning the model forever on permanent insufficient evidence. */
async function executeNeedsReviewRescueSweep(c: ApiContext): Promise<Record<string, unknown>> {
  const services = getApiServices();
  const url = new URL(c.req.url);
  const limit = boundedInteger(url.searchParams.get("limit"), 5, 1, 25);
  const intervalHours = boundedInteger(url.searchParams.get("intervalHours"), 6, 1, 24 * 14);
  const policies = await services.judge.listPolicies("judge");
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) {
    return { status: "refused_invalid_promoted_state", promotedCount: promoted.length, selectedCount: 0, processedCount: 0 };
  }
  const policy = promoted[0]!;
  const parsedConfig = parseJudgePolicyConfigJson(policy.configJson);
  if ("error" in parsedConfig) {
    return { status: "refused_invalid_promoted_config", promotedPolicyVersionId: policy.id, error: parsedConfig.error, selectedCount: 0, processedCount: 0 };
  }

  const rows = await services.client.sql<NeedsReviewRescueRow[]>`
    select listing.id, verdict.id as verdict_id, verdict.created_at as judged_at,
      verdict.structured_attributes_json->>'tier1Status' as tier1_status,
      case
        when receipt.evidence_refs is null or jsonb_array_length(receipt.evidence_refs) = 0 then 0
        else greatest(jsonb_array_length(receipt.evidence_refs) - 1, 0)
      end as verdict_photo_count,
      jsonb_array_length(listing.image_keys) as current_photo_count,
      receipt.typed_answers_json as prior_typed_answers,
      receipt.deterministic_checks_json as deterministic_checks
    from listings listing
    inner join verdicts verdict
      on verdict.listing_id = listing.id
      and verdict.policy_version_id = ${policy.id}
    left join judge_receipts receipt on receipt.verdict_id = verdict.id
    where listing.status = 'ACTIVE'
      and verdict.verdict = 'needs_review'
      -- Escalated verdicts are terminal — the System-Two pass already ran;
      -- re-queuing them would spin reasoner spend on unresolvable holds.
      and coalesce((verdict.structured_attributes_json->>'escalated')::boolean, false) = false
    order by verdict.created_at asc
    limit 500
  `;
  const candidates = rows.map((row) => ({
    listingId: row.id,
    verdictId: row.verdict_id,
    judgedAt: iso(row.judged_at),
    tier1Status: row.tier1_status ?? "not_attempted",
    verdictPhotoCount: numeric(row.verdict_photo_count),
    currentPhotoCount: numeric(row.current_photo_count),
    priorTypedAnswers: row.prior_typed_answers,
    deterministicChecks: row.deterministic_checks ?? []
  }));
  const eligible = selectNeedsReviewRescueBatch({ candidates, intervalHours, limit: 500 });
  const selected = eligible.slice(0, limit);
  const priorContext = new Map(candidates.map((candidate) => [candidate.listingId, { priorTypedAnswers: candidate.priorTypedAnswers, deterministicChecks: candidate.deterministicChecks }]));

  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const costRepository = new SqlJudgeRepository(services.client);
  let spentMicros = await costRepository.modelCostMicrosSince(dayStart.toISOString());
  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  let costYield: Record<string, unknown> | undefined;

  for (const candidate of selected) {
    if (spentMicros >= parsedConfig.config.maxModelCostMicrosPerDay) {
      costYield = { reason: "daily_cost_breaker", spentMicros, dailyCapMicros: parsedConfig.config.maxModelCostMicrosPerDay };
      break;
    }
    const hourBucket = new Date().toISOString().slice(0, 13);
    // Route by due reason: new evidence (photos changed, gateway recovered)
    // re-runs the JEV battery; a completed battery re-judged purely on elapsed
    // time would return the same self-consistent answer — THAT is the
    // System-Two escalation lane's job (reasoner + prior calibrated state).
    const route = candidate.dueReasons.includes("photo_evidence_changed") || candidate.dueReasons.includes("gateway_recovery")
      ? "recompute"
      : candidate.tier1Status === "completed" ? "escalate" : "recompute";
    const prior = priorContext.get(candidate.listingId);
    const failedGates = (prior?.deterministicChecks ?? []).filter((check) => !check.passed).map((check) => ({ key: check.key, detail: check.detail }));
    const priorTyped = prior?.priorTypedAnswers ?? {};
    try {
      const result = await services.runDomainCommand({
        callerScope: c.get("principal").actorId,
        commandName: "judge.judgeListing",
        idempotencyKey: `needs-review-rescue-${candidate.listingId}-${hourBucket}`,
        commandInput: {
          listingId: candidate.listingId,
          rescue: true,
          rescueRoute: route,
          rescueFromVerdictId: candidate.verdictId,
          rescueDueReasons: candidate.dueReasons
        },
        eventType: "judge.listing_judged",
        eventPayload: (response) => ({
          listingId: candidate.listingId,
          verdictId: (response.verdict as { id: string }).id,
          verdict: (response.verdict as { verdict: string }).verdict,
          confidence: (response.verdict as { confidence: number }).confidence,
          rescue: true,
          rescueRoute: route,
          rescueFromVerdictId: candidate.verdictId,
          rescueDueReasons: candidate.dueReasons,
          occurredAt: new Date().toISOString()
        }),
        execute: async (tx) => {
          const listing = await tx.supply.getListing(candidate.listingId);
          if (!listing) throw new Error("Listing not found.");
          const judged = await tx.judge.judgeListing(listing, {
            recompute: true,
            ...(route === "escalate" && failedGates.length > 0
              ? { escalate: { failedGates, ...(priorTyped["jevRaw"] ? { priorRaw: priorTyped["jevRaw"] as Record<string, unknown> } : {}), priorAnswers: priorTyped } }
              : {})
          });
          await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
          if (judged.verdict.verdict === "reject") {
            await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          }
          return { ...judged, rescueFromVerdictId: candidate.verdictId, rescueDueReasons: candidate.dueReasons };
        }
      });
      const verdict = (result.response as { verdict?: Record<string, unknown> }).verdict ?? {};
      spentMicros += Number(verdict.modelCostMicros ?? 0);
      results.push({
        listingId: candidate.listingId,
        rescueFromVerdictId: candidate.verdictId,
        dueReasons: candidate.dueReasons,
        rescueRoute: route,
        verdictId: verdict.id,
        verdict: verdict.verdict,
        rescued: verdict.verdict !== "needs_review",
        commandReplayed: result.replayed,
        modelCostMicros: Number(verdict.modelCostMicros ?? 0),
        tier1Status: (verdict.structuredAttributesJson as Record<string, unknown> | undefined)?.tier1Status
      });
      if ((verdict.structuredAttributesJson as Record<string, unknown> | undefined)?.tier1Status === "skipped_cost_breaker") {
        costYield = { reason: "daily_cost_breaker", spentMicros, dailyCapMicros: parsedConfig.config.maxModelCostMicrosPerDay };
        break;
      }
    } catch (error) {
      errors.push({ listingId: candidate.listingId, verdictId: candidate.verdictId, error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) });
    }
  }

  const costReconcile = await costRepository.reconcileModelCosts().catch(() => undefined);
  return {
    status: costYield ? "yielded_under_cost_pressure" : errors.length > 0 ? "completed_with_errors" : "completed",
    promotedPolicyVersionId: policy.id,
    intervalHours,
    poolCount: rows.length,
    eligibleCount: eligible.length,
    selectedCount: selected.length,
    processedCount: results.length,
    rescuedCount: results.filter((entry) => entry.rescued === true).length,
    results,
    errors,
    ...(costYield ? { costYield } : {}),
    ...(costReconcile ? { costReconcile } : {})
  };
}

async function needsReviewRescueHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeNeedsReviewRescueSweep(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, 200);
}

/**
 * Unjudged-listing sweep (TASTE_MATCH_ENGINE §8 — the retry story for
 * in-request judging): a decide() throw or a crash between the ingest and
 * judge commands parks a listing with NO verdict row — nothing else retries
 * it. This sweep re-judges ACTIVE listings missing a verdict under the
 * promoted policy once they're past the in-flight grace window.
 */
async function executeUnjudgedListingSweep(c: ApiContext): Promise<Record<string, unknown>> {
  const services = getApiServices();
  const url = new URL(c.req.url);
  const limit = boundedInteger(url.searchParams.get("limit"), 10, 1, 50);
  // Grace window: a listing younger than this may simply be mid-pipeline
  // (the ingest command and the judge command are separate transactions now).
  const minAgeMinutes = boundedInteger(url.searchParams.get("minAgeMinutes"), 15, 1, 60 * 24 * 7);
  const policies = await services.judge.listPolicies("judge");
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) {
    return { status: "refused_invalid_promoted_state", promotedCount: promoted.length, selectedCount: 0, processedCount: 0 };
  }
  const policy = promoted[0]!;

  const cutoff = new Date(Date.now() - minAgeMinutes * 60 * 1000).toISOString();
  const rows = await services.client.sql<Array<{ id: string }>>`
    select listing.id
    from listings listing
    left join verdicts verdict
      on verdict.listing_id = listing.id
      and verdict.policy_version_id = ${policy.id}
    where listing.status = 'ACTIVE'
      and verdict.id is null
      and listing.created_at <= ${cutoff}
    order by listing.created_at asc
    limit ${limit}
  `;

  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const costRepository = new SqlJudgeRepository(services.client);
  let spentMicros = await costRepository.modelCostMicrosSince(dayStart.toISOString());
  const parsedConfig = parseJudgePolicyConfigJson(policy.configJson);
  const capMicros = "error" in parsedConfig ? Number.POSITIVE_INFINITY : parsedConfig.config.maxModelCostMicrosPerDay;

  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  let costYield: Record<string, unknown> | undefined;

  for (const row of rows) {
    if (spentMicros >= capMicros) {
      costYield = { reason: "daily_cost_breaker", spentMicros, dailyCapMicros: capMicros };
      break;
    }
    const hourBucket = new Date().toISOString().slice(0, 13);
    try {
      const result = await services.runDomainCommand({
        callerScope: c.get("principal").actorId,
        commandName: "judge.judgeListing",
        idempotencyKey: `unjudged-sweep-${row.id}-${hourBucket}`,
        commandInput: { listingId: row.id, unjudgedSweep: true },
        eventType: "judge.listing_judged",
        eventPayload: (response) => ({
          listingId: row.id,
          verdictId: (response.verdict as { id: string }).id,
          verdict: (response.verdict as { verdict: string }).verdict,
          confidence: (response.verdict as { confidence: number }).confidence,
          unjudgedSweep: true,
          occurredAt: new Date().toISOString()
        }),
        execute: async (tx) => {
          const listing = await tx.supply.getListing(row.id);
          if (!listing) throw new Error("Listing not found.");
          const judged = await tx.judge.judgeListing(listing);
          await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
          if (judged.verdict.verdict === "reject") {
            await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          }
          return judged;
        }
      });
      const verdict = (result.response as { verdict?: Record<string, unknown> }).verdict ?? {};
      spentMicros += Number(verdict.modelCostMicros ?? 0);
      results.push({
        listingId: row.id,
        verdictId: verdict.id,
        verdict: verdict.verdict,
        commandReplayed: result.replayed,
        modelCostMicros: Number(verdict.modelCostMicros ?? 0),
        tier1Status: (verdict.structuredAttributesJson as Record<string, unknown> | undefined)?.tier1Status
      });
      if ((verdict.structuredAttributesJson as Record<string, unknown> | undefined)?.tier1Status === "skipped_cost_breaker") {
        costYield = { reason: "daily_cost_breaker", spentMicros, dailyCapMicros: capMicros };
        break;
      }
    } catch (error) {
      errors.push({ listingId: row.id, error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) });
    }
  }

  const costReconcile = await costRepository.reconcileModelCosts().catch(() => undefined);
  return {
    status: costYield ? "yielded_under_cost_pressure" : errors.length > 0 ? "completed_with_errors" : "completed",
    promotedPolicyVersionId: policy.id,
    minAgeMinutes,
    selectedCount: rows.length,
    processedCount: results.length,
    results,
    errors,
    ...(costYield ? { costYield } : {}),
    ...(costReconcile ? { costReconcile } : {})
  };
}

async function unjudgedSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeUnjudgedListingSweep(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, 200);
}

type WorldDriftAggregateRow = {
  current_total: number | string;
  baseline_total: number | string;
  current_keeper: number | string;
  baseline_keeper: number | string;
  current_reject: number | string;
  baseline_reject: number | string;
  current_needs_review: number | string;
  baseline_needs_review: number | string;
  current_degraded: number | string;
  baseline_degraded: number | string;
  current_cost_micros: number | string;
  baseline_cost_micros: number | string;
};

type WorldDriftMixRow = {
  key: string;
  current_count: number | string;
  baseline_count: number | string;
};

function distributionsFromWorldDriftRows(input: {
  aggregate: WorldDriftAggregateRow;
  confidenceRows: WorldDriftMixRow[];
  categoryRows: WorldDriftMixRow[];
}) {
  const current = emptyJudgeWorldDistribution();
  const baseline = emptyJudgeWorldDistribution();
  current.total = numeric(input.aggregate.current_total);
  baseline.total = numeric(input.aggregate.baseline_total);
  current.keeper = numeric(input.aggregate.current_keeper);
  baseline.keeper = numeric(input.aggregate.baseline_keeper);
  current.reject = numeric(input.aggregate.current_reject);
  baseline.reject = numeric(input.aggregate.baseline_reject);
  current.needsReview = numeric(input.aggregate.current_needs_review);
  baseline.needsReview = numeric(input.aggregate.baseline_needs_review);
  current.degraded = numeric(input.aggregate.current_degraded);
  baseline.degraded = numeric(input.aggregate.baseline_degraded);
  current.costMicros = numeric(input.aggregate.current_cost_micros);
  baseline.costMicros = numeric(input.aggregate.baseline_cost_micros);
  for (const row of input.confidenceRows) {
    current.confidenceBuckets[row.key] = numeric(row.current_count);
    baseline.confidenceBuckets[row.key] = numeric(row.baseline_count);
  }
  for (const row of input.categoryRows) {
    current.categories[row.key] = numeric(row.current_count);
    baseline.categories[row.key] = numeric(row.baseline_count);
  }
  return { current, baseline };
}

async function executeWorldDriftCheck(c: ApiContext): Promise<Record<string, unknown>> {
  const services = getApiServices();
  const policies = await services.judge.listPolicies("judge");
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) return { status: "refused_invalid_promoted_state", promotedCount: promoted.length };
  const policy = promoted[0]!;
  const url = new URL(c.req.url);
  const now = Date.now();
  const currentStart = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const baselineStart = new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString();
  const aggregateRows = await services.client.sql<WorldDriftAggregateRow[]>`
    select
      count(*) filter (where created_at >= ${currentStart})::int as current_total,
      count(*) filter (where created_at < ${currentStart})::int as baseline_total,
      count(*) filter (where created_at >= ${currentStart} and verdict = 'keeper')::int as current_keeper,
      count(*) filter (where created_at < ${currentStart} and verdict = 'keeper')::int as baseline_keeper,
      count(*) filter (where created_at >= ${currentStart} and verdict = 'reject')::int as current_reject,
      count(*) filter (where created_at < ${currentStart} and verdict = 'reject')::int as baseline_reject,
      count(*) filter (where created_at >= ${currentStart} and verdict = 'needs_review')::int as current_needs_review,
      count(*) filter (where created_at < ${currentStart} and verdict = 'needs_review')::int as baseline_needs_review,
      count(*) filter (where created_at >= ${currentStart} and structured_attributes_json->>'tier1Status' in ('degraded', 'skipped_cost_breaker'))::int as current_degraded,
      count(*) filter (where created_at < ${currentStart} and structured_attributes_json->>'tier1Status' in ('degraded', 'skipped_cost_breaker'))::int as baseline_degraded,
      coalesce(sum(model_cost_micros) filter (where created_at >= ${currentStart}), 0)::float8 as current_cost_micros,
      coalesce(sum(model_cost_micros) filter (where created_at < ${currentStart}), 0)::float8 as baseline_cost_micros
    from verdicts
    where policy_version_id = ${policy.id}
      and created_at >= ${baselineStart}
  `;
  const aggregate = aggregateRows[0];
  if (!aggregate) return { status: "error", error: "world-drift aggregate query returned no rows" };
  const confidenceRows = await services.client.sql<WorldDriftMixRow[]>`
    select
      case
        when confidence < 0.3 then '0.0-0.3'
        when confidence < 0.5 then '0.3-0.5'
        when confidence < 0.68 then '0.5-0.68'
        when confidence < 0.85 then '0.68-0.85'
        else '0.85-1.0'
      end as key,
      count(*) filter (where created_at >= ${currentStart})::int as current_count,
      count(*) filter (where created_at < ${currentStart})::int as baseline_count
    from verdicts
    where policy_version_id = ${policy.id}
      and created_at >= ${baselineStart}
    group by 1
  `;
  const categoryRows = await services.client.sql<WorldDriftMixRow[]>`
    select
      case
        when raw_item_type like '%.%' then split_part(raw_item_type, '.', 1)
        else raw_item_type
      end as key,
      count(*) filter (where created_at >= ${currentStart})::int as current_count,
      count(*) filter (where created_at < ${currentStart})::int as baseline_count
    from (
      select
        coalesce(
          nullif(structured_attributes_json->'catalogExtraction'->>'itemType', ''),
          'uncategorized'
        ) as raw_item_type,
        created_at
      from verdicts
      where policy_version_id = ${policy.id}
        and created_at >= ${baselineStart}
    ) verdict_rows
    group by 1
  `;
  const { current, baseline } = distributionsFromWorldDriftRows({ aggregate, confidenceRows, categoryRows });
  const drift = evaluateJudgeWorldDrift({
    current,
    baseline,
    config: {
      ...(url.searchParams.get("driftMinSample") ? { minSampleCount: boundedInteger(url.searchParams.get("driftMinSample"), 20, 1, 1000) } : {}),
      ...(url.searchParams.get("driftMaxVerdictRateShift") ? { maxVerdictRateShift: boundedNumber(url.searchParams.get("driftMaxVerdictRateShift"), 0.2, 0, 1) } : {}),
      ...(url.searchParams.get("driftMaxDegradedRate") ? { maxDegradedRate: boundedNumber(url.searchParams.get("driftMaxDegradedRate"), 0.05, 0, 1) } : {}),
      ...(url.searchParams.get("driftMaxConfidenceHistogramShift") ? { maxConfidenceHistogramShift: boundedNumber(url.searchParams.get("driftMaxConfidenceHistogramShift"), 0.25, 0, 1) } : {}),
      ...(url.searchParams.get("driftMaxCategoryMixShift") ? { maxCategoryMixShift: boundedNumber(url.searchParams.get("driftMaxCategoryMixShift"), 0.25, 0, 1) } : {}),
      ...(url.searchParams.get("driftMaxCostMicros") ? { maxCostMicrosPerDay: boundedInteger(url.searchParams.get("driftMaxCostMicros"), 4_000_000, 0, 100_000_000) } : {})
    }
  });
  let alarm: Record<string, unknown> = {};
  if (drift.status === "failed") {
    const command = buildJudgeWorldDriftAlarmCommand(drift);
    const written = await services.runDomainCommand({
      callerScope: c.get("principal").actorId,
      commandName: command.commandName,
      idempotencyKey: command.idempotencyKey,
      commandInput: command.commandInput,
      eventType: "ops.judge_world_drift_detected",
      eventPayload: (response) => ({ ...response, occurredAt: command.occurredAt }),
      execute: async () => command.executeResult
    });
    const notification = await publishOpsAlarmWebhook({
      type: "ops.judge_world_drift_detected",
      eventId: written.event.id,
      occurredAt: command.occurredAt,
      evidence: command.executeResult
    });
    alarm = { alarmEventId: written.event.id, alarmReplayed: written.replayed, alarmNotification: notification };
  }
  return { ...drift, promotedPolicyVersionId: policy.id, windowHours: 24, baselineWindowHours: 168, rowCount: current.total + baseline.total, ...alarm };
}

async function worldDriftHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeWorldDriftCheck(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, result.status === "failed" ? 500 : 200);
}

async function regressionBackcheckHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const services = getApiServices();
  const rows = await services.client.sql<PromotedPolicySqlRow[]>`
    select id, domain, status, config_json, metrics_json, created_at
    from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
    order by created_at asc
  `;
  const regressionRows: JudgePolicyRegressionRow[] = rows.map((row) => ({
    id: row.id,
    domain: row.domain,
    status: row.status,
    configJson: jsonObject(row.config_json),
    metricsJson: jsonObject(row.metrics_json),
    createdAt: iso(row.created_at)
  }));
  const backcheck = await runJudgeRegressionBackcheck(regressionRows);
  const rescue = await executeNeedsReviewRescueSweep(c);
  const unjudged = await executeUnjudgedListingSweep(c);
  const worldDrift = await executeWorldDriftCheck(c);
  const shadow = await executeShadowSweep(c);
  if (backcheck.status === "passed") {
    const worldDriftFailed = worldDrift.status === "failed";
    return c.json({ status: worldDriftFailed ? "world_drift_detected" : "passed", ...regressionResponseShape(backcheck), rescue, unjudged, worldDrift, shadow, verifiedAt: new Date().toISOString() }, worldDriftFailed ? 500 : 200);
  }

  const alarmCommand = buildJudgeRegressionAlarmCommand(backcheck);
  const alarm = await services.runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: alarmCommand.commandName,
    idempotencyKey: c.req.header("idempotency-key") ?? alarmCommand.idempotencyKey,
    commandInput: alarmCommand.commandInput,
    eventType: "ops.judge_regression_detected",
    eventPayload: (response) => ({ ...response, occurredAt: alarmCommand.occurredAt }),
    execute: async () => alarmCommand.executeResult
  });
  const notification = await publishOpsAlarmWebhook({
    type: "ops.judge_regression_detected",
    eventId: alarm.event.id,
    occurredAt: alarmCommand.occurredAt,
    evidence: alarmCommand.executeResult
  });
  return c.json({
    status: "regression_detected",
    ...regressionResponseShape(backcheck),
    alarmEventId: alarm.event.id,
    alarmReplayed: alarm.replayed,
    alarmNotification: notification,
    rescue,
    unjudged,
    worldDrift,
    shadow,
    verifiedAt: new Date().toISOString()
  }, 500);
}

async function liveReplayHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const services = getApiServices();
  const rows = await services.client.sql<PromotedPolicySqlRow[]>`
    select id, domain, status, config_json, metrics_json, created_at
    from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
    order by created_at asc
  `;
  if (rows.length !== 1) {
    return c.json({ status: "refused_invalid_promoted_state", promotedCount: rows.length }, 409);
  }
  const row = rows[0]!;
  const policy: PolicyVersion = { id: row.id as PolicyVersion["id"], domain: row.domain, status: row.status, configJson: jsonObject(row.config_json), createdAt: iso(row.created_at) };
  const { artifact } = await runLiveGoldenReplay({ policy });
  // Write-once: the artifact is immutable evidence keyed by corpus hash. A
  // rerun over an unchanged corpus must produce a new corpus-hash key or fail.
  const attached = await services.client.sql<{ id: string }[]>`
    update policy_versions
    set metrics_json = jsonb_set(coalesce(metrics_json, '{}'::jsonb), array['liveGolden', ${artifact.corpusHash}], ${JSON.stringify(artifact)}::jsonb, true)
    where id = ${row.id} and domain = 'judge' and status = 'PROMOTED'
      and coalesce(metrics_json, '{}'::jsonb) #> array['liveGolden', ${artifact.corpusHash}] is null
    returning id
  `;
  if (attached.length === 0) {
    return c.json({ status: "refused_existing_artifact", corpusHash: artifact.corpusHash, policyVersionId: row.id }, 409);
  }
  return c.json({
    status: "attached",
    policyVersionId: row.id,
    corpusHash: artifact.corpusHash,
    model: artifact.model,
    promptSchemaHash: artifact.promptSchemaHash,
    metrics: {
      verdictAgreementRate: artifact.metrics.verdictAgreementRate,
      agreementRate: artifact.metrics.agreementRate,
      calibration: artifact.metrics.calibration,
      tier1Completed: artifact.metrics.tier1Completed,
      totalCostMicros: artifact.metrics.totalCostMicros,
      meanLatencyMs: artifact.metrics.meanLatencyMs,
      confusion: artifact.metrics.confusion
    },
    report: formatLiveReplayReport(artifact)
  }, 200);
}

// ---------------------------------------------------------------------------
// Tier-1.5 desire sweep (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §4.C) — the
// Taste Curator batch pass over unscored keepers. curbAlert=true mystery
// piles are excluded (probe-proven noise); identifiable curb drops stay in.
// ---------------------------------------------------------------------------

type DesireSweepRow = {
  id: string;
  title: string;
  description: string;
  canonical_category: string | null;
  attrs: Record<string, unknown> | string | null;
  source_kind: string | null;
  verdict: string | null;
  condition_grade: string | null;
  structured_attributes_json: Record<string, unknown> | string | null;
};

/** Jev confirmation/veto bands on the Curator's stock_photo_only flag —
 * the measured photo_retail_capture probability overrules the uncalibrated
 * LLM flag at the edges; the middle band stays the Curator's call. Live
 * eval (18 listings, 2026-12-15): real photos ≤0.10, retail captures ≥0.67. */
const RETAIL_CAPTURE_CONFIRM_FLOOR = 0.8;
const RETAIL_CAPTURE_VETO_FLOOR = 0.5;

/** The verdict's Jev photo_retail_capture probability — undefined when the
 * listing predates the noul or had no photos (stays the Curator's call). */
function retailCaptureProbability(row: DesireSweepRow): number | undefined {
  const evidence = desireJsonObject(row.structured_attributes_json)["evidence"];
  const p = evidence !== null && typeof evidence === "object" && !Array.isArray(evidence)
    ? (evidence as Record<string, unknown>)["photoRetailCapture"]
    : undefined;
  return typeof p === "number" ? p : undefined;
}

function desireJsonObject(value: Record<string, unknown> | string | null): Record<string, unknown> {
  if (!value) return {};
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function executeDesireBatchSweep(c: ApiContext): Promise<Record<string, unknown>> {
  const services = getApiServices();
  const url = new URL(c.req.url);
  // Default limit = one batch per invocation: the hosted function caps at
  // ~60s and one batch (media fetch + stitch + LLM) runs ~20–35s. Bulk drains
  // should go through the backfill script against a local lane server.
  const limit = boundedInteger(url.searchParams.get("limit"), DESIRE_BATCH_SIZE, 1, 120);
  const policies = await services.judge.listPolicies("judge");
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) {
    return { status: "refused_invalid_promoted_state", promotedCount: promoted.length, selectedCount: 0, processedCount: 0 };
  }
  const policy = promoted[0]!;
  const parsedConfig = parseJudgePolicyConfigJson(policy.configJson);
  const capMicros = "error" in parsedConfig ? Number.POSITIVE_INFINITY : parsedConfig.config.maxModelCostMicrosPerDay;

  // Pass 0 ($0): re-mirror rows whose desire_profile exists but whose mirror
  // keys were dropped by a re-judge attr rewrite — desire_profile is the
  // source of truth, attrs only a countable mirror.
  const remirrorRows = await services.client.sql<Array<{ id: string; desire_profile: Record<string, unknown> | string }>>`
    select id, desire_profile
    from listings
    where status = 'ACTIVE'
      and desire_profile is not null
      and attrs->>'dealShock' is null
    limit 200
  `;
  let remirroredCount = 0;
  for (const row of remirrorRows) {
    const profile = desireJsonObject(row.desire_profile as Record<string, unknown> | string) as unknown as Parameters<typeof desireMirrorAttrs>[0];
    const mirror = desireMirrorAttrs(profile);
    if (Object.keys(mirror).length === 0) continue;
    await services.client.sql`
      update listings
      set attrs = attrs || ${JSON.stringify(mirror)}::jsonb, updated_at = now()
      where id = ${row.id}
    `;
    remirroredCount += 1;
  }

  // Candidate selection — unscored non-curb-alert keepers, freshest first.
  const rows = await services.client.sql<DesireSweepRow[]>`
    select l.id, l.title, l.description, l.canonical_category, l.attrs,
      s.kind as source_kind,
      v.verdict, v.condition_grade
    from listings l
    inner join sources s on s.id = l.source_id
    inner join lateral (
      select verdict, condition_grade, structured_attributes_json from verdicts
      where listing_id = l.id order by created_at desc limit 1
    ) v on true
    where l.status = 'ACTIVE'
      and v.verdict = 'keeper'
      and l.desire_scored_at is null
      and coalesce(l.attrs->>'curbAlert', 'false') != 'true'
    order by l.created_at desc
    limit ${limit}
  `;

  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const costRepository = new SqlJudgeRepository(services.client);
  const verdictSpentMicros = await costRepository.modelCostMicrosSince(dayStart.toISOString());
  // Desire-sweep cost isn't verdict-metered (no verdict rows) — the within-
  // run accumulation below is the real guard; the verdict-metered spend is
  // the shared daily budget proxy.
  let runSpentMicros = 0;

  const repo = new SqlSupplyRepository(services.client);
  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  const batchReports: Array<Record<string, unknown>> = [];
  let costYield: Record<string, unknown> | undefined;
  const requirementVerifyTokens = { input: 0, output: 0, generationIds: [] as string[] };

  for (let offset = 0; offset < rows.length; offset += DESIRE_BATCH_SIZE) {
    if (verdictSpentMicros + runSpentMicros >= capMicros) {
      costYield = { reason: "daily_cost_breaker", spentMicros: verdictSpentMicros + runSpentMicros, dailyCapMicros: capMicros };
      break;
    }
    const slice = rows.slice(offset, offset + DESIRE_BATCH_SIZE);
    const media = await desireMediaForListings(repo, services.storage, slice.map((row) => row.id)).catch(() => new Map<string, { bytes: Uint8Array; tileCount: number }>());
    const items = slice.map((row) => {
      const attrs = desireJsonObject(row.attrs);
      return {
        listingId: row.id,
        title: row.title,
        description: row.description,
        sourceKind: row.source_kind ?? undefined,
        jevFacts: desireJevFacts({
          canonicalCategory: row.canonical_category,
          verdict: row.verdict,
          conditionGrade: row.condition_grade,
          attrs
        }),
        retailCaptureP: retailCaptureProbability(row),
        ...(media.has(row.id) ? { media: media.get(row.id)! } : {})
      };
    });

    try {
      const batch = await runDesireBatch(items);
      runSpentMicros += batch.usage.costMicros;
      for (const result of batch.items) {
        const item = items.find((entry) => entry.listingId === result.listingId)!;
        const profile = assembleDesireProfile(result.output, {
          title: item.title,
          description: item.description,
          sourceKind: item.sourceKind,
          tileCount: item.media?.tileCount ?? 1
        });
        // Stock-photo reconciliation: the Curator's flag is an uncalibrated
        // draft — Jev's measured photo_retail_capture confirms what it missed
        // (p ≥ confirm floor) or vetoes its false positives (p < veto floor,
        // the "dusty but real photo" elliptical case). The middle band keeps
        // the Curator's call — honest uncertainty, not a forced answer.
        if (item.retailCaptureP !== undefined) {
          const flagged = profile.qualityFlags.includes("stock_photo_only");
          if (flagged && item.retailCaptureP < RETAIL_CAPTURE_VETO_FLOOR) {
            profile.qualityFlags = profile.qualityFlags.filter((flag) => flag !== "stock_photo_only");
          } else if (!flagged && item.retailCaptureP >= RETAIL_CAPTURE_CONFIRM_FLOOR && profile.qualityFlags.length < 2) {
            profile.qualityFlags = [...profile.qualityFlags, "stock_photo_only"];
          }
        }
        const mirror = desireMirrorAttrs(profile);
        // Requirement-tag verification (feed plan 21 §5 item 6): emitted
        // requiresContext names are drafts — a per-tag Jev noul decides what
        // persists as attrs.requires {tag: probability}. Refused/dropped
        // names never reach matching.
        const draftRequirements = result.output.requiresContext ?? [];
        if (draftRequirements.length > 0) {
          try {
            const verification = await new JevJudgeModelPort().verifyRequirementTags({
              title: item.title,
              description: item.description,
              listingState: item.jevFacts,
              ...(item.media ? { modelImages: [{ bytes: item.media.bytes, mediaType: "image/jpeg" }] } : {}),
              tags: draftRequirements
            });
            requirementVerifyTokens.input += verification.inputTokens;
            requirementVerifyTokens.output += verification.outputTokens;
            requirementVerifyTokens.generationIds.push(...verification.generationIds);
            if (Object.keys(verification.requires).length > 0) (mirror as Record<string, unknown>)["requires"] = verification.requires;
          } catch (error) {
            errors.push({ listingId: result.listingId, error: `requirement verification: ${error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200)}` });
          }
        }
        try {
          await services.client.sql`
            update listings
            set desire_profile = ${JSON.stringify(profile)}::jsonb,
              desire_scored_at = now(),
              attrs = attrs || ${JSON.stringify(mirror)}::jsonb,
              updated_at = now()
            where id = ${result.listingId}
          `;
          results.push({
            listingId: result.listingId,
            dealShock: profile.dealShock,
            scrollStopper: profile.scrollStopper,
            craftTier: profile.craftTier,
            brand: profile.brand,
            brandSource: profile.brandSource,
            escalationFlags: profile.escalationFlags,
            qualityFlags: profile.qualityFlags,
            retailCaptureP: item.retailCaptureP
          });
        } catch (error) {
          errors.push({ listingId: result.listingId, error: `writeback: ${error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200)}` });
        }
      }
      for (const [listingId, error] of Object.entries(batch.errors)) {
        errors.push({ listingId, error: error.slice(0, 200) });
      }
      batchReports.push({
        size: slice.length,
        scored: batch.items.length,
        inputTokens: batch.usage.inputTokens,
        outputTokens: batch.usage.outputTokens,
        costMicros: batch.usage.costMicros,
        latencyMs: batch.usage.latencyMs,
        model: batch.usage.model,
        generationIds: batch.usage.generationIds
      });
    } catch (error) {
      for (const row of slice) {
        errors.push({ listingId: row.id, error: `batch: ${error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200)}` });
      }
    }
  }

  // Same sweep-end cost-truth pass as the verdict sweeps — the scan is
  // global (receipts, not desire rows), so running it here also covers any
  // verdicts still carrying un-reconciled estimates.
  const costReconcile = await costRepository.reconcileModelCosts().catch(() => undefined);
  return {
    status: costYield ? "yielded_under_cost_pressure" : errors.length > 0 && results.length === 0 ? "failed" : errors.length > 0 ? "completed_with_errors" : "completed",
    promotedPolicyVersionId: policy.id,
    selectedCount: rows.length,
    processedCount: results.length,
    remirroredCount,
    batches: batchReports,
    runCostMicros: runSpentMicros,
    requirementVerifyTokens,
    results,
    errors,
    ...(costYield ? { costYield } : {}),
    ...(costReconcile ? { costReconcile } : {})
  };
}

async function desireBatchSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeDesireBatchSweep(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, 200);
}

export const judgeRoutes = new Hono<{ Variables: Variables }>()
  .get("/policies", async (c) => {
    if (!hasScope(c, "judge:read")) return forbidden(c, "judge:read");
    const policies = await getApiServices().judge.listPolicies();
    return c.json({ policies, count: policies.length }, 200);
  })
  .get("/receipts/:listingId", async (c) => {
    if (!hasScope(c, "judge:read")) return forbidden(c, "judge:read");
    const result = await getApiServices().judge.latestReceiptForListing(c.req.param("listingId"));
    if (!result) return c.json({ type: "domain", code: "RECEIPT_NOT_FOUND", message: "No judge receipt exists for this listing." }, 404);
    return c.json({ verdict: result, receipt: result.receipt }, 200);
  })
  .post("/internal/shadow-sweep", shadowSweepHandler)
  .get("/internal/shadow-sweep", shadowSweepHandler)
  .post("/internal/needs-review-rescue", needsReviewRescueHandler)
  .get("/internal/needs-review-rescue", needsReviewRescueHandler)
  .post("/internal/unjudged-sweep", unjudgedSweepHandler)
  .get("/internal/unjudged-sweep", unjudgedSweepHandler)
  .post("/internal/world-drift-check", worldDriftHandler)
  .get("/internal/world-drift-check", worldDriftHandler)
  .post("/internal/regression-backcheck", regressionBackcheckHandler)
  .get("/internal/regression-backcheck", regressionBackcheckHandler)
  .post("/internal/live-replay", liveReplayHandler)
  .get("/internal/live-replay", liveReplayHandler)
  .post("/internal/desire-batch-sweep", desireBatchSweepHandler)
  .get("/internal/desire-batch-sweep", desireBatchSweepHandler)
  // Plan 22 — the audit queue. GET lists flags (default open, newest first);
  // POST /:id/resolve marks resolved|dismissed. A `resolved` resolve RE-JUDGES
  // with `recompute: true` — a plain judgeListing replays the cached verdict
  // ({replayed: true}) and the diff would always read no-change — then records
  // the diff vs the flag-time snapshot as calibration evidence.
  .get("/listing-flags", async (c) => {
    const audit = requireAuditTier(c);
    if (audit instanceof Response) return audit;
    const status = c.req.query("status") ?? "open";
    if (!["open", "resolved", "dismissed"].includes(status)) {
      return c.json({ type: "invalid_arguments", message: "status must be open | resolved | dismissed." }, 400);
    }
    const flags = await new SqlJudgeRepository(getApiServices().client).listListingFlags({ status });
    return c.json({ flags }, 200);
  })
  .post("/listing-flags/:id/resolve", async (c) => {
    const audit = requireAuditTier(c);
    if (audit instanceof Response) return audit;
    const input = await parseBody(c, resolveFlagSchema);
    if (input instanceof Response) return input;
    const services = getApiServices();
    const judge = new SqlJudgeRepository(services.client);
    const flag = await judge.getListingFlag(c.req.param("id"));
    if (!flag) return c.json({ type: "domain", message: "Flag not found." }, 404);
    if (flag.status !== "open") return c.json({ flag }, 200); // already resolved — idempotent
    const resolvedAt = new Date().toISOString();
    if (input.status === "dismissed") {
      const resolutionJson = { resolvedBy: audit.flaggerId, resolvedAt, ...(input.note ? { note: input.note } : {}) };
      await judge.resolveListingFlag(flag.id, { status: "dismissed", resolutionJson, resolvedAt });
      return c.json({ flag: await judge.getListingFlag(flag.id) }, 200);
    }
    const listing = await services.supply.getListing(flag.listing_id);
    if (!listing) return c.json({ type: "domain", message: "Flagged listing no longer exists." }, 404);
    const judged = await services.judge.judgeListing(listing, { recompute: true });
    // Mirror the judge-listing command: projection + reject-status write-back
    // so the listing row reflects the fresh verdict, not just the verdicts table.
    await services.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
    if (judged.verdict.verdict === "reject") {
      await services.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: resolvedAt });
    }
    const projRows = await services.client.sql<Array<{ catalog_projection: Record<string, unknown> | null }>>`
      select catalog_projection from listings where id = ${listing.id} limit 1
    `;
    const snapshot = typeof flag.snapshot_json === "string" ? JSON.parse(flag.snapshot_json) : flag.snapshot_json;
    const resolutionJson = diffFlagResolution({
      snapshot,
      newVerdict: { verdict: judged.verdict.verdict, confidence: judged.verdict.confidence, policyVersionId: judged.verdict.policyVersionId },
      newCatalogProjection: projRows[0]?.catalog_projection ?? null,
      resolvedBy: audit.flaggerId,
      ...(input.note ? { note: input.note } : {}),
      resolvedAt
    });
    await judge.resolveListingFlag(flag.id, { status: "resolved", resolutionJson, resolvedAt });
    return c.json({ flag: await judge.getListingFlag(flag.id), replayed: judged.replayed }, 200);
  })
  .post("/commands/judge-listing", async (c) => {
    if (!hasScope(c, "judge:write")) return forbidden(c, "judge:write");
    const input = await parseBody(c, judgeListingSchema);
    if (input instanceof Response) return input;
    const principal = c.get("principal");
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: principal.actorId,
      commandName: "judge.judgeListing",
      idempotencyKey,
      commandInput: input,
      eventType: "judge.listing_judged",
      eventPayload: (response) => ({
        listingId: input.listingId,
        verdictId: (response.verdict as { id: string }).id,
        verdict: (response.verdict as { verdict: string }).verdict,
        confidence: (response.verdict as { confidence: number }).confidence,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const listing = await tx.supply.getListing(input.listingId);
        if (!listing) throw new Error("Listing not found.");
        const judged = await tx.judge.judgeListing(listing, {
          ...(input.policyVersionId ? { policyVersionId: input.policyVersionId } : {}),
          ...(input.recompute ? { recompute: true } : {})
        });
        if (!input.policyVersionId) await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
        }
        return judged;
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });
