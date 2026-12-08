import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const declareWantSchema = z.object({
  query: z.string().min(1).max(160),
  category: z.string().min(1).max(80).optional(),
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).default("picky"),
  maxPriceCents: z.number().int().nonnegative().max(1_000_000).default(0),
  minValueCents: z.number().int().nonnegative().max(10_000_000).default(0),
  kind: z.enum(["physical", "digital", "any"]).default("any"),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).optional(),
  mandateJson: z.record(z.string(), z.unknown()).default({})
});

const updateWantStatusSchema = z.object({ wantId: z.string().min(1), status: z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]) });
const passReasonSchema = z.enum(["not_my_style", "too_far_or_heavy", "bad_condition", "already_have", "other"]).optional();
const passMatchSchema = z.object({ matchId: z.string().min(1), reason: passReasonSchema });
const matchOutcomeSchema = z.object({ matchId: z.string().min(1), outcome: z.enum(["passed", "claimed", "dropped_stale"]), reason: passReasonSchema });
const flushTasteSignalsSchema = z.object({
  events: z.array(z.object({
    listingId: z.string().min(1).optional(),
    shownListingIds: z.array(z.string().min(1)).max(18).optional(),
    category: z.string().min(1).max(80).optional(),
    gem: z.boolean().optional(),
    ts: z.number().int().positive()
  })).max(120)
});
const searchQuerySchema = z.object({
  query: z.string().min(1).max(160),
  category: z.string().min(1).max(80).optional(),
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).default("picky"),
  maxPriceCents: z.coerce.number().int().nonnegative().max(1_000_000).optional(),
  minValueCents: z.coerce.number().int().nonnegative().max(10_000_000).optional(),
  kind: z.enum(["physical", "digital", "any"]).default("any"),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().positive().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20)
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

function demandUserId(c: ApiContext): string | undefined {
  const principal = c.get("principal");
  if (principal.actorType === "human") return principal.actorId;
  return principal.onBehalfOfUserId;
}

function publicWant<T extends Record<string, unknown>>(want: T): T {
  const copy = { ...want } as Record<string, unknown>;
  delete copy.embedding;
  return copy as T;
}

function validateGeoPair(input: { latitude?: number | undefined; longitude?: number | undefined }): string | undefined {
  if ((input.latitude === undefined) !== (input.longitude === undefined)) return "latitude and longitude must be provided together.";
  return undefined;
}

async function sweepStaleMatchesHandler(c: ApiContext) {
  if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
  if (c.get("principal").actorType !== "system") return c.json({ type: "untrusted_sender", message: "Stale-match sweeps require an internal system actor." }, 403);
  const minuteBucket = new Date().toISOString().slice(0, 16);
  const idempotencyKey = c.req.header("idempotency-key") ?? `stale-match-sweep-${minuteBucket}`;
  const result = await getApiServices().runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "demand.sweepStaleMatches",
    idempotencyKey,
    commandInput: {},
    eventType: "demand.stale_matches_swept",
    eventPayload: (response) => ({ sweptCount: response.sweptCount as number, occurredAt: new Date().toISOString() }),
    execute: async (tx) => ({ sweptCount: await tx.demand.sweepStaleMatches() })
  });
  return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
}


async function embedProbeHandler(c: ApiContext) {
  if (c.get("principal").actorType !== "system") return c.json({ type: "untrusted_sender", message: "Embedding probes require an internal system actor." }, 403);
  const { createGatewayEmbeddingPort } = await import("@hoardr/core");
  const port = createGatewayEmbeddingPort();
  const started = Date.now();
  const embedding = await port.embedText("probe: wooden chair");
  return c.json({
    model: port.model,
    hasEmbedding: Boolean(embedding),
    dimensions: embedding?.length ?? 0,
    latencyMs: Date.now() - started,
    hasGatewayKey: Boolean(process.env.AI_GATEWAY_API_KEY),
    hasOidcEnv: Boolean(process.env.VERCEL_OIDC_TOKEN)
  }, 200);
}

export const demandRoutes = new Hono<{ Variables: Variables }>()
  .get("/wants", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want inspection requires a human session or delegated agent." }, 403);
    const wants = await getApiServices().demand.listWantsForUser(userId);
    return c.json({ wants, count: wants.length }, 200);
  })
  .get("/matches", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match inspection requires a human session or delegated agent." }, 403);
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 30) || 30));
    const matches = await getApiServices().demand.listMatchesForUser(userId, limit);
    return c.json({ matches, count: matches.length }, 200);
  })
  .post("/commands/declare-want", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want creation requires a human session or delegated agent." }, 403);
    const input = await parseBody(c, declareWantSchema);
    if (input instanceof Response) return input;
    const geoError = validateGeoPair(input);
    if (geoError) return c.json({ type: "invalid_arguments", message: geoError }, 400);
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.declareWant",
      idempotencyKey,
      commandInput: input,
      eventType: "demand.want_declared",
      eventPayload: (response) => ({
        wantId: (response.want as { id: string }).id,
        userId,
        matchCount: (response.matches as unknown[]).length,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const want = await tx.demand.declareWant(userId, input);
        const matches = await tx.demand.matchWantAgainstActiveListings(want);
        for (const match of matches.slice(0, 10)) {
          await tx.demand.markMatchAlerted(match.id);
          await tx.ledger.notify({
            userId,
            type: "demand.match_alerted",
            title: "New match found",
            body: match.worthExplanation,
            dataJson: { matchId: match.id, listingId: match.listingId, wantId: want.id }
          });
        }
        return { want: publicWant(want as unknown as Record<string, unknown>), matches };
      }
    });
    return c.json({ status: "completed", ...(result.response as { want: unknown; matches: unknown[] }), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/update-want-status", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want updates require a human session or delegated agent." }, 403);
    const input = await parseBody(c, updateWantStatusSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.updateWantStatus",
      idempotencyKey,
      commandInput: input,
      eventType: "demand.want_status_updated",
      eventPayload: () => ({ wantId: input.wantId, status: input.status, occurredAt: new Date().toISOString() }),
      execute: async (tx) => ({ want: await tx.demand.updateWantStatus(userId, input.wantId, input.status) })
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .get("/matches/:matchId/explanation", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match explanation requires a human session or delegated agent." }, 403);
    const matches = await getApiServices().demand.listMatchesForUser(userId, 100);
    const context = matches.find((row) => row.match.id === c.req.param("matchId"));
    if (!context) return c.json({ type: "not_found", message: "Match not found." }, 404);
    const details = context.match as typeof context.match & { worthComponentsJson?: Record<string, unknown>; dealMarginCents?: number; clusterId?: string };
    return c.json({
      matchId: context.match.id,
      status: context.match.status,
      score: context.match.score,
      worthExplanation: context.match.worthExplanation,
      worthComponentsJson: details.worthComponentsJson ?? {},
      dealMarginCents: details.dealMarginCents ?? 0,
      clusterId: details.clusterId ?? null,
      listing: context.listing,
      want: publicWant(context.want as unknown as Record<string, unknown>)
    }, 200);
  })
  .get("/search-judged-supply", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Judged supply search requires a human session or delegated agent." }, 403);
    const parsed = searchQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams.entries()));
    if (!parsed.success) return invalid(parsed.error);
    const geoError = validateGeoPair(parsed.data);
    if (geoError) return c.json({ type: "invalid_arguments", message: geoError }, 400);
    const results = await getApiServices().demand.searchJudgedSupply(userId, parsed.data);
    return c.json({ results, count: results.length }, 200);
  })
  .get("/internal/embed-probe", embedProbeHandler)
  .post("/commands/sweep-stale-matches", sweepStaleMatchesHandler)
  .get("/commands/sweep-stale-matches", sweepStaleMatchesHandler)
  .post("/commands/flush-taste-signals", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Taste signal flush requires a human session or delegated agent." }, 403);
    const input = await parseBody(c, flushTasteSignalsSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.flushTasteSignals",
      idempotencyKey,
      commandInput: input,
      eventType: "demand.taste_signals_flushed",
      eventPayload: (response) => ({ eventCount: input.events.length, accepted: (response as { accepted: number }).accepted, occurredAt: new Date().toISOString() }),
      execute: async (tx) => ({ flush: await tx.demand.flushTasteSignals(userId, input.events) })
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/record-match-outcome", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match outcome updates require a human session or delegated agent." }, 403);
    const input = await parseBody(c, matchOutcomeSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.recordMatchOutcome",
      idempotencyKey,
      commandInput: input,
      eventType: `demand.match_${input.outcome}`,
      eventPayload: () => ({ matchId: input.matchId, outcome: input.outcome, ...(input.reason ? { reason: input.reason } : {}), occurredAt: new Date().toISOString() }),
      execute: async (tx) => {
        const updated = await tx.demand.recordMatchOutcome(userId, input.matchId, input.outcome, input.reason);
        if (input.outcome === "passed") {
          await tx.ledger.appendOutcomeEvent({
            eventType: "passed",
            subjectType: "match",
            subjectId: input.matchId,
            traceId: c.get("traceId") ?? `trace_${randomUUID()}`,
            payload: { listingId: updated.listing.id, ...(input.reason ? { reason: input.reason } : {}) }
          });
        }
        return { match: updated.match };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/pass-match", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = demandUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match updates require a human session or delegated agent." }, 403);
    const input = await parseBody(c, passMatchSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.passMatch",
      idempotencyKey,
      commandInput: input,
      eventType: "demand.match_passed",
      eventPayload: () => ({ matchId: input.matchId, ...(input.reason ? { reason: input.reason } : {}), occurredAt: new Date().toISOString() }),
      execute: async (tx) => {
        const passed = await tx.demand.passMatch(userId, input.matchId, input.reason);
        await tx.ledger.appendOutcomeEvent({
          eventType: "passed",
          subjectType: "match",
          subjectId: input.matchId,
          traceId: c.get("traceId") ?? `trace_${randomUUID()}`,
          payload: { listingId: passed.listing.id, ...(input.reason ? { reason: input.reason } : {}) }
        });
        return { match: passed.match };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });

