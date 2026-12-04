import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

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
