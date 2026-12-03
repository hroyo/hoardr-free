import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { IngestListingInputSchema } from "@hoardr/contracts";
import type { IngestExternalListingsResult } from "@hoardr/core";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const createFirstPartyListingSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(4_000).default(""),
  category: z.string().min(1).max(80).optional(),
  quantity: z.number().int().positive().max(100).default(1),
  neighborhood: z.string().min(1).max(120).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageKeys: z.array(z.string().min(1)).max(8).default([]),
  attributesJson: z.record(z.string(), z.unknown()).default({}),
  freshnessHours: z.number().positive().max(24 * 14).default(72)
});

const ingestCandidateSchema = IngestListingInputSchema.extend({
  externalKey: z.string().min(1).max(240)
});

const ingestExternalListingsSchema = z.object({
  source: z.object({
    id: z.string().min(1).max(120),
    kind: z.enum(["first_party", "craigslist", "freecycle", "reddit", "agent_posted", "promoter_campaign", "other"]),
    externalKey: z.string().min(1).max(240).optional(),
    url: z.url().optional()
  }),
  freshnessHours: z.number().positive().max(24 * 14).default(48),
  listings: z.array(ingestCandidateSchema).min(1).max(50)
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

export const supplyRoutes = new Hono<{ Variables: Variables }>()
  .get("/listings", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const query = c.req.query("query") ?? undefined;
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));
    const listings = await getApiServices().supply.searchListings({ ...(query ? { query } : {}), limit });
    return c.json({ listings, count: listings.length }, 200);
  })
  .get("/listings/:id", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const listing = await getApiServices().supply.getListing(c.req.param("id"));
    if (!listing) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    return c.json({ listing }, 200);
  })
  .post("/commands/ingest-external-listings", async (c) => {
    if (!hasScope(c, "supply:ingest")) return forbidden(c, "supply:ingest");
    const input = await parseBody(c, ingestExternalListingsSchema);
    if (input instanceof Response) return input;
    const principal = c.get("principal");
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: principal.actorId,
      commandName: "supply.ingestExternalListings",
      idempotencyKey,
      commandInput: input,
      eventType: "supply.external_listings_ingested",
      eventPayload: (response) => {
        const ingestion = (response as { ingestion: IngestExternalListingsResult }).ingestion;
        return {
          sourceId: ingestion.sourceId,
          insertedCount: ingestion.insertedCount,
          updatedCount: ingestion.updatedCount,
          skippedCount: ingestion.skippedCount,
          matchCount: (response as { matchCount: number }).matchCount,
          listingIds: ingestion.newListings.map((listing) => listing.id),
          occurredAt: new Date().toISOString()
        };
      },
      execute: async (tx) => {
        const ingestion = await tx.supply.ingestExternalListings(input);
        let matchCount = 0;
        for (const listing of ingestion.newListings) {
          const matches = await tx.demand.matchListingAgainstWants(listing);
          matchCount += matches.length;
        }
        return { ingestion, matchCount };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/create-first-party-listing", async (c) => {
    if (!hasScope(c, "supply:write")) return forbidden(c, "supply:write");
    const ownerUserId = humanActorId(c);
    if (!ownerUserId) return c.json({ type: "untrusted_sender", message: "First-party listing creation requires a human session." }, 403);
    const input = await parseBody(c, createFirstPartyListingSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: ownerUserId,
      commandName: "supply.createFirstPartyListing",
      idempotencyKey,
      commandInput: input,
      eventType: "supply.listing_created",
      eventPayload: (response) => ({
        listingId: (response.listing as { id: string }).id,
        ownerUserId,
        matchCount: response.matchCount,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const listing = await tx.supply.createFirstPartyListing(ownerUserId, input);
        const matches = await tx.demand.matchListingAgainstWants(listing);
        return { listing, matchCount: matches.length };
      }
    });
    return c.json({ status: "completed", ...(result.response as { listing: unknown }), verifiedAt: new Date().toISOString() }, 200);
  });
