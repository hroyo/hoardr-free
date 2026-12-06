import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";
import { buildJudgeRegressionAlarmCommand, runJudgeRegressionBackcheck, type JudgeRegressionBackcheckResult, type JudgePolicyRegressionRow } from "@hoardr/core";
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
  if (backcheck.status === "passed") {
    return c.json({ status: "passed", ...regressionResponseShape(backcheck), verifiedAt: new Date().toISOString() }, 200);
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
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
        }
        return judged;
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });
