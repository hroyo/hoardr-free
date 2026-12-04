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
  mandateJson: z.record(z.string(), z.unknown()).default({})
});

const updateWantStatusSchema = z.object({ wantId: z.string().min(1), status: z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]) });
const passMatchSchema = z.object({ matchId: z.string().min(1) });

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

function humanActorId(c: ApiContext): string | undefined {
  const principal = c.get("principal");
  return principal.actorType === "human" ? principal.actorId : undefined;
}

export const demandRoutes = new Hono<{ Variables: Variables }>()
  .get("/wants", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = humanActorId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want inspection requires a human session." }, 403);
    const wants = await getApiServices().demand.listWantsForUser(userId);
    return c.json({ wants, count: wants.length }, 200);
  })
  .get("/matches", async (c) => {
    if (!hasScope(c, "demand:read")) return forbidden(c, "demand:read");
    const userId = humanActorId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match inspection requires a human session." }, 403);
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 30) || 30));
    const matches = await getApiServices().demand.listMatchesForUser(userId, limit);
    return c.json({ matches, count: matches.length }, 200);
  })
  .post("/commands/declare-want", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = humanActorId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want creation requires a human session." }, 403);
    const input = await parseBody(c, declareWantSchema);
    if (input instanceof Response) return input;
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
        return { want, matches };
      }
    });
    return c.json({ status: "completed", ...(result.response as { want: unknown; matches: unknown[] }), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/update-want-status", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = humanActorId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Want updates require a human session." }, 403);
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
  .post("/commands/pass-match", async (c) => {
    if (!hasScope(c, "demand:write")) return forbidden(c, "demand:write");
    const userId = humanActorId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Match updates require a human session." }, 403);
    const input = await parseBody(c, passMatchSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "demand.passMatch",
      idempotencyKey,
      commandInput: input,
      eventType: "demand.match_passed",
      eventPayload: () => ({ matchId: input.matchId, occurredAt: new Date().toISOString() }),
      execute: async (tx) => {
        const passed = await tx.demand.passMatch(userId, input.matchId);
        await tx.ledger.appendOutcomeEvent({ eventType: "passed", subjectType: "match", subjectId: input.matchId, traceId: c.get("traceId") ?? `trace_${randomUUID()}`, payload: { listingId: passed.listing.id } });
        return { match: passed.match };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });

