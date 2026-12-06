import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";
import {
  buildJudgeRegressionAlarmCommand,
  catalogProjectionFromVerdict,
  isJudgeShadowSampledListing,
  JudgeService,
  JudgeShadowCostYieldError,
  judgeShadowCostDecision,
  parseJudgePolicyConfigJson,
  runJudgeRegressionBackcheck,
  type JudgeRegressionBackcheckResult,
  type JudgePolicyRegressionRow
} from "@hoardr/core";
import { SqlJudgeRepository } from "../realtime/sql-judge-repository.js";
import type { PolicyVersion } from "@hoardr/contracts";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const judgeListingSchema = z.object({
  listingId: z.string().min(1),
  policyVersionId: z.string().min(1).optional()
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
        const shadowJudge = new JudgeService(new SqlJudgeRepository({ sql: sql as never }));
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
    userVisibleWrites: false
  };
}

async function shadowSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const result = await executeShadowSweep(c);
  return c.json({ ...result, verifiedAt: new Date().toISOString() }, 200);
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
  const shadow = await executeShadowSweep(c);
  if (backcheck.status === "passed") {
    return c.json({ status: "passed", ...regressionResponseShape(backcheck), shadow, verifiedAt: new Date().toISOString() }, 200);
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
  return c.json({
    status: "regression_detected",
    ...regressionResponseShape(backcheck),
    alarmEventId: alarm.event.id,
    alarmReplayed: alarm.replayed,
    shadow,
    verifiedAt: new Date().toISOString()
  }, 200);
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
  .post("/internal/regression-backcheck", regressionBackcheckHandler)
  .get("/internal/regression-backcheck", regressionBackcheckHandler)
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
        const judged = await tx.judge.judgeListing(listing, input.policyVersionId ? { policyVersionId: input.policyVersionId } : {});
        if (!input.policyVersionId) await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
        }
        return judged;
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });
