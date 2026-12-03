import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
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

export const transactionsRoutes = new Hono<{ Variables: Variables }>()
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
        listingId: input.listingId,
        claimantUserId: principal.actorId,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => tx.supply.claimListing({
        listingId: input.listingId,
        claimantUserId: principal.actorId,
        quantity: input.quantity,
        ...(input.expectedListingVersion !== undefined ? { expectedListingVersion: input.expectedListingVersion } : {})
      })
    });
    return c.json({ status: "completed", ...(result.response as { claim: unknown; leaseExpiresAt: string }), verifiedAt: new Date().toISOString() }, 200);
  });
