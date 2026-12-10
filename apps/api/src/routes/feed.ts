import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

/**
 * Feed browse interactions — plan 21 Slice 2. `seen` is the opportunity
 * denominator (no taste fold); `interact` writes the milestone + folds the
 * ledger and returns `appliedFolds` — the receipt the client renders verbatim;
 * `undo` reverses the last interaction's write exactly.
 */
const seenSchema = z.object({
  events: z.array(z.object({
    listingId: z.string().min(1),
    seenMs: z.number().int().nonnegative().max(600_000).optional(),
    servedPosition: z.number().int().nonnegative().max(10_000).optional(),
    lens: z.enum(["fresh", "for_you"]).optional(),
    ranker: z.string().min(1).max(80).optional(),
    wildcard: z.boolean().optional(),
    ts: z.number().int().positive().optional()
  })).max(200)
});

const interactSchema = z.object({
  kind: z.enum(["open", "steer_more", "save", "unsave", "pass", "claim"]),
  listingId: z.string().min(1),
  reason: z.enum(["not_my_style", "too_far_or_heavy", "bad_condition", "already_have", "lacks_context", "other"]).optional(),
  contextTag: z.string().min(1).max(60).regex(/^[a-z0-9_]+$/, "context tags are open snake_case").optional(),
  wildcard: z.boolean().optional()
});

const undoSchema = z.object({ listingId: z.string().min(1) });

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

function feedUserId(c: ApiContext): string | undefined {
  const principal = c.get("principal");
  if (principal.actorType === "human") return principal.actorId;
  return principal.onBehalfOfUserId;
}

export const feedRoutes = new Hono<{ Variables: Variables }>()
  .post("/commands/seen", async (c) => {
    if (!hasScope(c, "demand:write")) return c.json({ type: "untrusted_sender", message: "Missing required scope: demand:write" }, 403);
    const userId = feedUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Seen batches require a human session or delegated agent." }, 403);
    const input = await parseBody(c, seenSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key") ?? `feed-seen-${userId}-${input.events.map((e) => e.listingId).sort().join(",").slice(0, 180)}`;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "feed.recordSeen",
      idempotencyKey,
      commandInput: input,
      eventType: "feed.seen_recorded",
      eventPayload: () => ({ eventCount: input.events.length, occurredAt: new Date().toISOString() }),
      execute: async (tx) => ({ seen: await tx.demand.recordFeedSeen(userId, input.events) })
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/interact", async (c) => {
    if (!hasScope(c, "demand:write")) return c.json({ type: "untrusted_sender", message: "Missing required scope: demand:write" }, 403);
    const userId = feedUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Feed interactions require a human session or delegated agent." }, 403);
    const input = await parseBody(c, interactSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key") ?? `feed-${input.kind}-${userId}-${input.listingId}`;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "feed.recordInteraction",
      idempotencyKey,
      commandInput: input,
      eventType: `feed.${input.kind}`,
      eventPayload: (response) => ({
        listingId: input.listingId,
        ...(input.reason ? { reason: input.reason } : {}),
        foldCount: ((response as { interact?: { appliedFolds?: unknown[] } }).interact?.appliedFolds ?? []).length,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const interact = await tx.demand.recordFeedInteraction(userId, input);
        if (input.kind === "pass") {
          await tx.ledger.appendOutcomeEvent({
            eventType: "passed",
            subjectType: "listing",
            subjectId: input.listingId,
            traceId: c.get("traceId") ?? `trace_${randomUUID()}`,
            payload: { ...(input.reason ? { reason: input.reason } : {}), surface: "feed" }
          });
        }
        return { interact };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/undo", async (c) => {
    if (!hasScope(c, "demand:write")) return c.json({ type: "untrusted_sender", message: "Missing required scope: demand:write" }, 403);
    const userId = feedUserId(c);
    if (!userId) return c.json({ type: "untrusted_sender", message: "Feed undo requires a human session or delegated agent." }, 403);
    const input = await parseBody(c, undoSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key") ?? `feed-undo-${userId}-${input.listingId}-${randomUUID()}`;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "feed.undoInteraction",
      idempotencyKey,
      commandInput: input,
      eventType: "feed.interaction_undone",
      eventPayload: () => ({ listingId: input.listingId, occurredAt: new Date().toISOString() }),
      execute: async (tx) => ({ undo: await tx.demand.undoFeedInteraction(userId, input.listingId) })
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  });
