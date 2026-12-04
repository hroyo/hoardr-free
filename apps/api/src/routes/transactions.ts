import { createHash } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { HoardrDomainError } from "@hoardr/contracts";
import { PickupDetailsTextSchema, TransactionsExchangeTurnPayloadSchema } from "@hoardr/core";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const claimListingSchema = z.object({
  listingId: z.string().min(1),
  quantity: z.number().int().positive().default(1),
  matchId: z.string().min(1).optional(),
  expectedListingVersion: z.number().int().nonnegative().optional()
});

const cancelClaimSchema = z.object({ claimId: z.string().min(1) });

const postExchangeTurnSchema = z.object({
  claimId: z.string().min(1),
  payload: TransactionsExchangeTurnPayloadSchema
});

const updatePickupDetailsSchema = z.object({
  claimId: z.string().min(1),
  pickupDetails: PickupDetailsTextSchema
});

type ExpiredClaimCandidate = {
  id: string;
  listing_id: string;
  claimant_user_id: string;
  owner_user_id: string | null;
  listing_title: string;
  quantity: number;
  lease_expires_at: Date | string;
};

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

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function turnNotificationBody(payload: z.infer<typeof TransactionsExchangeTurnPayloadSchema>): string {
  if (payload.type === "text") return "New pickup note.";
  if (payload.type === "report") {
    const reason = payload.reason.replace(/_/g, " ");
    return `A ${reason} report was filed in pickup coordination.`;
  }
  if (payload.type === "pickup_details") return "Pickup details were updated.";
  return `New ${payload.type.replace("_", " ")} in pickup coordination.`;
}

async function listExpiredClaimCandidates(limit: number): Promise<ExpiredClaimCandidate[]> {
  return getApiServices().client.sql<ExpiredClaimCandidate[]>`
    select c.id, c.listing_id, c.claimant_user_id, c.quantity, c.lease_expires_at,
      l.owner_user_id, l.title as listing_title
    from claims c
    join listings l on l.id = c.listing_id
    where c.status in ('RESERVED', 'CONTACTING')
      and c.lease_expires_at is not null
      and c.lease_expires_at <= now()
    order by c.lease_expires_at asc, c.id asc
    limit ${limit}
  `;
}

async function sweepExpiredClaims(c: ApiContext) {
  if (c.get("credentialKind") !== "internal_worker") {
    return c.json({ type: "untrusted_sender", message: "Lease sweeps require an internal worker credential." }, 403);
  }
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit") ?? 100) || 100));
  const scannedAt = new Date().toISOString();
  const candidates = await listExpiredClaimCandidates(limit);
  const candidateClaimIds = candidates.map((candidate) => candidate.id);
  const scanFingerprint = createHash("sha256").update(candidateClaimIds.join(",")).digest("hex").slice(0, 16);
  const idempotencyKey = c.req.header("idempotency-key") ?? `lease-sweep-${scannedAt.slice(0, 16)}-${scanFingerprint}`;
  const result = await getApiServices().runDomainCommand({
    callerScope: "internal_worker",
    commandName: "transactions.sweepExpiredClaims",
    idempotencyKey,
    commandInput: { limit, scannedAt, candidateClaimIds },
    eventType: "transactions.expired_claims_released",
    eventPayload: (response) => ({
      releasedCount: response.releasedCount,
      releasedClaimIds: (response.releasedClaims as Array<{ claimId: string }>).map((claim) => claim.claimId),
      occurredAt: new Date().toISOString()
    }),
    execute: async (tx) => {
      const releasedClaims: Array<{
        claimId: string;
        listingId: string;
        claimantUserId: string;
        ownerUserId?: string;
        quantity: number;
        leaseExpiresAt: string;
        listingStatus: string;
        quantityRemaining: number;
      }> = [];

      for (const candidate of candidates) {
        try {
          const released = await tx.supply.cancelClaim(candidate.claimant_user_id, candidate.id);
          const recipients = new Set([candidate.claimant_user_id, ...(candidate.owner_user_id ? [candidate.owner_user_id] : [])]);
          for (const userId of recipients) {
            await tx.ledger.notify({
              userId,
              type: "transactions.lease_expired",
              title: "Reservation expired",
              body: userId === candidate.claimant_user_id
                ? `Your reservation for ${candidate.listing_title} expired, and the item is available again.`
                : `The reservation for ${candidate.listing_title} expired, and your item is available again.`,
              dataJson: {
                claimId: candidate.id,
                listingId: candidate.listing_id,
                leaseExpiresAt: iso(candidate.lease_expires_at),
                restoredQuantity: candidate.quantity
              }
            });
          }
          releasedClaims.push({
            claimId: candidate.id,
            listingId: candidate.listing_id,
            claimantUserId: candidate.claimant_user_id,
            ...(candidate.owner_user_id ? { ownerUserId: candidate.owner_user_id } : {}),
            quantity: candidate.quantity,
            leaseExpiresAt: iso(candidate.lease_expires_at),
            listingStatus: released.listing.status,
            quantityRemaining: released.listing.quantityRemaining
          });
        } catch (error) {
          if (error instanceof HoardrDomainError && error.code === "POLICY_BLOCKED") continue;
          throw error;
        }
      }

      return {
        scannedCount: candidates.length,
        releasedCount: releasedClaims.length,
        releasedClaims
      };
    }
  });
  return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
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
        const exchange = await tx.transactions.postTurn(userId, input, {
          releaseReservingClaim: async (context) => {
            await tx.supply.cancelClaim(context.claim.claimantUserId, context.claim.id);
          }
        });
        const recipientUserId = userId === exchange.claim.claimantUserId ? exchange.listing.ownerUserId : exchange.claim.claimantUserId;
        if (recipientUserId) {
          await tx.ledger.notify({
            userId: recipientUserId,
            type: input.payload.type === "report" ? "transactions.exchange_reported" : "transactions.exchange_turn_posted",
            title: input.payload.type === "report" ? "Exchange report filed" : "Pickup exchange updated",
            body: turnNotificationBody(input.payload),
            dataJson: {
              claimId: input.claimId,
              threadId: exchange.thread.id,
              turnId: exchange.turn.id,
              turnType: input.payload.type,
              ...(input.payload.type === "report" ? { reportReason: input.payload.reason } : {})
            }
          });
        }
        return { exchange, turn: exchange.turn };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/update-pickup-details", async (c) => {
    if (!hasScope(c, "transactions:write")) return forbidden(c, "transactions:write");
    const userId = requireHuman(c, "Updating pickup details");
    if (userId instanceof Response) return userId;
    const input = await parseBody(c, updatePickupDetailsSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "transactions.updatePickupDetails",
      idempotencyKey,
      commandInput: input,
      eventType: "transactions.pickup_details_updated",
      eventPayload: (response) => ({
        claimId: input.claimId,
        threadId: (response.exchange as { thread: { id: string } }).thread.id,
        turnId: (response.turn as { id: string }).id,
        actorId: userId,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const exchange = await tx.transactions.updatePickupDetails(userId, input);
        const recipientUserId = userId === exchange.claim.claimantUserId ? exchange.listing.ownerUserId : exchange.claim.claimantUserId;
        if (recipientUserId) {
          await tx.ledger.notify({
            userId: recipientUserId,
            type: "transactions.pickup_details_updated",
            title: "Pickup details updated",
            body: "Pickup coordination details were updated.",
            dataJson: { claimId: input.claimId, threadId: exchange.thread.id, turnId: exchange.turn.id }
          });
        }
        return { exchange, turn: exchange.turn };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/cancel-claim", async (c) => {
    if (!hasScope(c, "transactions:write")) return forbidden(c, "transactions:write");
    const userId = requireHuman(c, "Canceling claims");
    if (userId instanceof Response) return userId;
    const input = await parseBody(c, cancelClaimSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: userId,
      commandName: "transactions.cancelClaim",
      idempotencyKey,
      commandInput: input,
      eventType: "transactions.claim_released",
      eventPayload: (response) => ({ claimId: input.claimId, listingId: (response.listing as { id: string }).id, actorId: userId, occurredAt: new Date().toISOString() }),
      execute: async (tx) => {
        const released = await tx.supply.cancelClaim(userId, input.claimId);
        if (released.listing.ownerUserId) {
          await tx.ledger.notify({
            userId: released.listing.ownerUserId,
            type: "transactions.claim_released",
            title: "Reservation canceled",
            body: `${released.listing.title} is available again.`,
            dataJson: { claimId: input.claimId, listingId: released.listing.id }
          });
        }
        return released;
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .get("/commands/sweep-expired-claims", async (c) => sweepExpiredClaims(c))
  .post("/commands/sweep-expired-claims", async (c) => sweepExpiredClaims(c))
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
        if (input.matchId) await tx.demand.markMatchClaimPending(input.matchId);
        if (listing.ownerUserId) {
          await tx.ledger.notify({
            userId: listing.ownerUserId,
            type: "transactions.claim_reserved",
            title: "Your free item was reserved",
            body: `${listing.title} was reserved. Coordinate pickup in Hoardr.`,
            dataJson: { claimId: claimResult.claim.id, listingId: listing.id }
          });
        }
        await tx.ledger.notify({
          userId: principal.actorId,
          type: "transactions.claim_reserved",
          title: "Reservation confirmed",
          body: `${listing.title} is reserved for pickup coordination.`,
          dataJson: { claimId: claimResult.claim.id, listingId: listing.id }
        });
        return { ...claimResult, thread };
      }
    });
    return c.json({ status: "completed", ...(result.response as { claim: unknown; leaseExpiresAt: string; thread: unknown }), verifiedAt: new Date().toISOString() }, 200);
  });
