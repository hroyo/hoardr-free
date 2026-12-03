import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { ExchangeTurnPayloadSchema } from "@hoardr/contracts";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const claimListingSchema = z.object({
  listingId: z.string().min(1),
  quantity: z.number().int().positive().default(1),
  expectedListingVersion: z.number().int().nonnegative().optional()
});

const postExchangeTurnSchema = z.object({
  claimId: z.string().min(1),
  payload: ExchangeTurnPayloadSchema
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

function humanActorId(c: ApiContext): string | undefined {
  const principal = c.get("principal");
  return principal.actorType === "human" ? principal.actorId : undefined;
}

function requireHuman(c: ApiContext, action: string): string | Response {
  const actorId = humanActorId(c);
  if (!actorId) return c.json({ type: "untrusted_sender", message: `${action} requires a human session.` }, 403);
  return actorId;
}

export const transactionsRoutes = new Hono<{ Variables: Variables }>()
  .get("/claims", async (c) => {
    if (!hasScope(c, "transactions:read")) return forbidden(c, "transactions:read");
    const userId = requireHuman(c, "Claim inspection");
    if (userId instanceof Response) return userId;
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 30) || 30));
    const claims = await getApiServices().transactions.listParticipantClaims(userId, limit);
    return c.json({ claims, count: claims.length }, 200);
  })
  .get("/claims/:claimId/exchange", async (c) => {
    if (!hasScope(c, "transactions:read")) return forbidden(c, "transactions:read");
    const userId = requireHuman(c, "Exchange inspection");
    if (userId instanceof Response) return userId;
    const exchange = await getApiServices().transactions.getExchange(userId, c.req.param("claimId"));
    return c.json({ exchange }, 200);
  })
  .post("/commands/post-exchange-turn", async (c) => {
    if (!hasScope(c, "transactions:write")) return forbidden(c, "transactions:write");
    const userId = requireHuman(c, "Posting exchange turns");
    if (userId instanceof Response) return userId;
    const input = await parseBody(c, postExchangeTurnSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "transactions.postExchangeTurn",
      idempotencyKey,
      commandInput: input,
      eventType: "transactions.exchange_turn_posted",
      eventPayload: (response) => ({
        claimId: input.claimId,
        threadId: (response.exchange as { thread: { id: string } }).thread.id,
        turnId: (response.turn as { id: string }).id,
        turnType: input.payload.type,
        actorId: userId,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const exchange = await tx.transactions.postTurn(userId, input);
        return { exchange, turn: exchange.turn };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/claim-listing", async (c) => {
    if (!hasScope(c, "transactions:write")) {
      return c.json({ type: "untrusted_sender", message: "Missing required scope: transactions:write" }, 403);
    }
    const principal = c.get("principal");
    if (principal.actorType !== "human") {
      return c.json({ type: "untrusted_sender", message: "Listing claims require a human session in the walking skeleton." }, 403);
    }
    const input = await parseBody(c, claimListingSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: principal.actorId,
      commandName: "transactions.claimListing",
      idempotencyKey,
      commandInput: input,
      eventType: "transactions.claim_reserved",
      eventPayload: (response) => ({
        claimId: (response.claim as { id: string }).id,
        threadId: (response.thread as { id: string }).id,
        listingId: input.listingId,
        claimantUserId: principal.actorId,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const claimResult = await tx.supply.claimListing({
          listingId: input.listingId,
          claimantUserId: principal.actorId,
          quantity: input.quantity,
          ...(input.expectedListingVersion !== undefined ? { expectedListingVersion: input.expectedListingVersion } : {})
        });
        const listing = await tx.supply.getListing(input.listingId);
        if (!listing) throw new Error("Claimed listing disappeared before exchange creation.");
        const thread = await tx.transactions.createExchangeThread(claimResult.claim, listing);
        return { ...claimResult, thread };
      }
    });
    return c.json({ status: "completed", ...(result.response as { claim: unknown; leaseExpiresAt: string; thread: unknown }), verifiedAt: new Date().toISOString() }, 200);
  });
