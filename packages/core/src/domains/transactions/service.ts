import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  ExchangeTurnAcceptSchema,
  ExchangeTurnCounterSchema,
  ExchangeTurnHandoffConfirmSchema,
  ExchangeTurnNeedsInputSchema,
  ExchangeTurnProposalSchema,
  ExchangeTurnTextSchema,
  HoardrDomainError,
  type Claim,
  type ExchangeTurn,
  type ExchangeTurnPayload,
  type Listing
} from "@hoardr/contracts";

export type ContactThread = {
  id: string;
  claimId: string;
  listingId: string;
  claimantUserId: string;
  ownerUserId?: string;
  status: "OPEN" | "HANDOFF_CONFIRMED" | "CLOSED";
  createdAt: string;
  updatedAt: string;
};

export type ClaimContext = {
  claim: Claim;
  listing: Listing;
};

export type ParticipantClaim = ClaimContext & {
  threadId?: string;
  role: "claimant" | "giver";
};

export const PickupDetailsTextSchema = z.string().min(1).max(1_000);
export const ExchangeReportReasonSchema = z.enum(["no_show", "item_gone", "item_not_as_described", "other"]);
export type ExchangeReportReason = z.infer<typeof ExchangeReportReasonSchema>;

export const ExchangeTurnPickupDetailsSchema = z.object({
  type: z.literal("pickup_details"),
  // Optional in the serialized union so the read path can redact the exact
  // value before acceptance without producing an invalid turn shape. Input is
  // enforced as required in postTurn below.
  pickupDetails: PickupDetailsTextSchema.optional()
});

export const ExchangeTurnReportSchema = z.object({
  type: z.literal("report"),
  reason: ExchangeReportReasonSchema,
  text: z.string().min(1).max(500).optional()
});

/**
 * Transactions-owned additive extension of the frozen Wave 1 contract union.
 * The contracts package is read-only in this wave; routes validate with this
 * schema while persistence stores the resulting typed payload in the
 * transactions-owned contact_messages.payload_json column.
 */
export const TransactionsExchangeTurnPayloadSchema = z.discriminatedUnion("type", [
  ExchangeTurnTextSchema,
  ExchangeTurnProposalSchema.extend({ pickupDetails: PickupDetailsTextSchema.optional() }),
  ExchangeTurnCounterSchema.extend({ pickupDetails: PickupDetailsTextSchema.optional() }),
  ExchangeTurnAcceptSchema.extend({ pickupDetails: PickupDetailsTextSchema.optional() }),
  ExchangeTurnHandoffConfirmSchema,
  ExchangeTurnNeedsInputSchema,
  ExchangeTurnPickupDetailsSchema,
  ExchangeTurnReportSchema
]);
export type TransactionsExchangeTurnPayload = z.infer<typeof TransactionsExchangeTurnPayloadSchema>;
export type TransactionsExchangeTurn = Omit<ExchangeTurn, "payload"> & { payload: TransactionsExchangeTurnPayload };

export type ExchangeProposalView = {
  turnId: string;
  actorId: string;
  type: "proposal" | "counter";
  priceCents: number;
  quantity: number;
  status: "open" | "accepted";
  pickupWindow?: { startsAt: string; endsAt: string };
  note?: string;
  acceptedTurnId?: string;
  acceptedByActorId?: string;
  acceptedAt?: string;
};

export type ExchangeView = ClaimContext & {
  thread: ContactThread;
  turns: TransactionsExchangeTurn[];
  role: "claimant" | "giver";
  participants: {
    claimantUserId: string;
    giverUserId?: string;
    requesterRole: "claimant" | "giver";
  };
  currentProposal: ExchangeProposalView | null;
  pickupDetails?: string;
  pickupDetailsRevealed: boolean;
  leaseExpiresAt?: string;
  handoffComplete: boolean;
  waitingForOtherHandoffConfirmation: boolean;
};

export type TransactionsRepository = {
  ensureThread(thread: ContactThread): Promise<ContactThread>;
  findThreadByClaimId(claimId: string): Promise<ContactThread | undefined>;
  findClaimContext(claimId: string): Promise<ClaimContext | undefined>;
  listParticipantClaims(userId: string, limit: number): Promise<Array<ClaimContext & { threadId?: string }>>;
  insertTurn(turn: ExchangeTurn): Promise<void>;
  listTurns(threadId: string): Promise<ExchangeTurn[]>;
  readPickupDetails?(claimId: string): Promise<{ text: string; updatedAt: string } | undefined>;
  upsertPickupDetails?(claimId: string, text: string, updatedAt: string): Promise<void>;
  updateClaimStatus(claimId: string, status: Claim["status"], updatedAt: string): Promise<void>;
  updateThreadStatus(threadId: string, status: ContactThread["status"], updatedAt: string): Promise<void>;
};

export type PostTurnEffects = {
  releaseReservingClaim?: (context: ClaimContext) => Promise<void>;
};

function nowIso(): string {
  return new Date().toISOString();
}

function participantRole(context: ClaimContext, userId: string): "claimant" | "giver" | undefined {
  if (context.claim.claimantUserId === userId) return "claimant";
  if (context.listing.ownerUserId === userId) return "giver";
  return undefined;
}

function terminalForReports(claim: Claim): boolean {
  return ["RELEASED", "FAILED", "DISPUTED"].includes(claim.status);
}

function assertCanPostTurn(claim: Claim, payload: TransactionsExchangeTurnPayload): void {
  if (payload.type === "report") {
    if (terminalForReports(claim)) {
      throw new HoardrDomainError("POLICY_BLOCKED", "This exchange is already closed.");
    }
    return;
  }
  if (["FULFILLED", "RELEASED", "FAILED", "DISPUTED"].includes(claim.status)) {
    throw new HoardrDomainError("POLICY_BLOCKED", "This exchange is already closed.");
  }
  if (claim.leaseExpiresAt && new Date(claim.leaseExpiresAt).getTime() <= Date.now()) {
    throw new HoardrDomainError("LEASE_EXPIRED", "This reservation expired before the exchange could continue.");
  }
}

function hasPickupDetails(payload: TransactionsExchangeTurnPayload): boolean {
  return typeof (payload as { pickupDetails?: unknown }).pickupDetails === "string";
}

function pickupDetailsValue(payload: TransactionsExchangeTurnPayload): string | undefined {
  const value = (payload as { pickupDetails?: unknown }).pickupDetails;
  return typeof value === "string" ? value : undefined;
}

function withoutPickupDetails(payload: TransactionsExchangeTurnPayload): TransactionsExchangeTurnPayload {
  if (!hasPickupDetails(payload)) return payload;
  const copy = { ...(payload as Record<string, unknown>) };
  delete copy.pickupDetails;
  return copy as TransactionsExchangeTurnPayload;
}

function hasAcceptedProposal(turns: TransactionsExchangeTurn[]): boolean {
  return turns.some((turn) => turn.payload.type === "accept");
}

function sanitizeTurn(turn: TransactionsExchangeTurn, revealPickupDetails: boolean): TransactionsExchangeTurn {
  return {
    ...turn,
    payload: revealPickupDetails ? turn.payload : withoutPickupDetails(turn.payload)
  };
}

function latestPickupDetails(turns: TransactionsExchangeTurn[]): string | undefined {
  let latest: string | undefined;
  for (const turn of turns) {
    const value = pickupDetailsValue(turn.payload);
    if (value) latest = value;
  }
  return latest;
}

function proposalView(turns: TransactionsExchangeTurn[]): ExchangeProposalView | null {
  let offerIndex = -1;
  for (const [index, turn] of turns.entries()) {
    if (turn.payload.type === "proposal" || turn.payload.type === "counter") offerIndex = index;
  }
  const offer = offerIndex >= 0 ? turns[offerIndex] : undefined;
  if (!offer || (offer.payload.type !== "proposal" && offer.payload.type !== "counter")) return null;
  const acceptance = turns.find((turn, index) => index > offerIndex && turn.payload.type === "accept");
  const payload = offer.payload;
  return {
    turnId: offer.id,
    actorId: offer.actorId,
    type: payload.type,
    priceCents: payload.priceCents,
    quantity: payload.quantity,
    status: acceptance ? "accepted" : "open",
    ...(payload.pickupWindow ? { pickupWindow: payload.pickupWindow } : {}),
    ...(payload.note ? { note: payload.note } : {}),
    ...(acceptance ? {
      acceptedTurnId: acceptance.id,
      acceptedByActorId: acceptance.actorId,
      acceptedAt: acceptance.createdAt
    } : {})
  };
}

function presentExchange(input: {
  context: ClaimContext;
  thread: ContactThread;
  turns: TransactionsExchangeTurn[];
  role: "claimant" | "giver";
  userId: string;
  pickupDetailsOverride?: string;
}): ExchangeView {
  const { context, thread, role, userId } = input;
  const rawTurns = input.turns;
  const pickupDetailsRevealed = hasAcceptedProposal(rawTurns);
  const details = input.pickupDetailsOverride ?? latestPickupDetails(rawTurns);
  const turns = rawTurns.map((turn) => sanitizeTurn(turn, pickupDetailsRevealed));
  const confirmations = new Set(rawTurns.filter((turn) => turn.payload.type === "handoff_confirm").map((turn) => turn.actorId));
  return {
    claim: context.claim,
    listing: context.listing,
    thread,
    turns,
    role,
    participants: {
      claimantUserId: context.claim.claimantUserId,
      ...(context.listing.ownerUserId ? { giverUserId: context.listing.ownerUserId } : {}),
      requesterRole: role
    },
    currentProposal: proposalView(rawTurns),
    ...(pickupDetailsRevealed && details ? { pickupDetails: details } : {}),
    pickupDetailsRevealed,
    ...(context.claim.leaseExpiresAt ? { leaseExpiresAt: context.claim.leaseExpiresAt } : {}),
    handoffComplete: context.claim.status === "FULFILLED",
    waitingForOtherHandoffConfirmation: confirmations.has(userId) && context.claim.status !== "FULFILLED"
  };
}

function asTransactionsTurns(turns: ExchangeTurn[]): TransactionsExchangeTurn[] {
  return turns as unknown as TransactionsExchangeTurn[];
}

function isInventoryReleasingReport(payload: TransactionsExchangeTurnPayload, claim: Claim): boolean {
  return payload.type === "report"
    && ["no_show", "item_gone"].includes(payload.reason)
    && ["RESERVED", "CONTACTING"].includes(claim.status);
}

export class TransactionsService {
  constructor(private readonly repository: TransactionsRepository) { }

  private async contextForParticipant(claimId: string, userId: string): Promise<ClaimContext & { role: "claimant" | "giver" }> {
    const context = await this.repository.findClaimContext(claimId);
    const role = context ? participantRole(context, userId) : undefined;
    if (!context || !role) {
      throw new HoardrDomainError("POLICY_BLOCKED", "Exchange not found or you are not a participant.");
    }
    return { ...context, role };
  }

  private async ensureThread(context: ClaimContext): Promise<ContactThread> {
    const existing = await this.repository.findThreadByClaimId(context.claim.id);
    if (existing) return existing;
    const now = nowIso();
    return this.repository.ensureThread({
      id: `thr_${randomUUID()}`,
      claimId: context.claim.id,
      listingId: context.listing.id,
      claimantUserId: context.claim.claimantUserId,
      ...(context.listing.ownerUserId ? { ownerUserId: context.listing.ownerUserId } : {}),
      status: "OPEN",
      createdAt: now,
      updatedAt: now
    });
  }

  async createExchangeThread(claim: Claim, listing: Listing): Promise<ContactThread> {
    return this.ensureThread({ claim, listing });
  }

  async listParticipantClaims(userId: string, limit = 30): Promise<ParticipantClaim[]> {
    const rows = await this.repository.listParticipantClaims(userId, limit);
    return rows.flatMap((row) => {
      const role = participantRole(row, userId);
      return role ? [{ ...row, role }] : [];
    });
  }

  async getExchange(userId: string, claimId: string): Promise<ExchangeView> {
    const context = await this.contextForParticipant(claimId, userId);
    const thread = await this.ensureThread(context);
    const turns = asTransactionsTurns(await this.repository.listTurns(thread.id));
    const storedPickupDetails = await this.repository.readPickupDetails?.(context.claim.id);
    return presentExchange({
      context,
      thread,
      turns,
      role: context.role,
      userId,
      ...(storedPickupDetails ? { pickupDetailsOverride: storedPickupDetails.text } : {})
    });
  }

  async postTurn(
    userId: string,
    input: { claimId: string; payload: TransactionsExchangeTurnPayload },
    effects: PostTurnEffects = {}
  ): Promise<ExchangeView & { turn: TransactionsExchangeTurn }> {
    const context = await this.contextForParticipant(input.claimId, userId);
    assertCanPostTurn(context.claim, input.payload);
    const thread = await this.ensureThread(context);
    const turns = asTransactionsTurns(await this.repository.listTurns(thread.id));

    if (input.payload.type === "pickup_details" && !pickupDetailsValue(input.payload)) {
      throw new HoardrDomainError("POLICY_BLOCKED", "Pickup details text is required.");
    }
    if (hasPickupDetails(input.payload) && context.role !== "giver") {
      throw new HoardrDomainError("POLICY_BLOCKED", "Only the giver can provide exact pickup details.");
    }

    if (input.payload.type === "accept") {
      const latestOffer = [...turns].reverse().find((turn) => turn.payload.type === "proposal" || turn.payload.type === "counter");
      if (!latestOffer) throw new HoardrDomainError("POLICY_BLOCKED", "There is no pickup proposal to accept.");
      if (latestOffer.actorId === userId) throw new HoardrDomainError("POLICY_BLOCKED", "The other participant must accept your proposal.");
    }

    if (input.payload.type === "handoff_confirm") {
      const alreadyConfirmed = turns.some((turn) => turn.payload.type === "handoff_confirm" && turn.actorId === userId);
      if (alreadyConfirmed) throw new HoardrDomainError("POLICY_BLOCKED", "You already confirmed this handoff.");
    }

    const releaseInventory = isInventoryReleasingReport(input.payload, context.claim);
    if (releaseInventory) {
      if (!effects.releaseReservingClaim) {
        throw new Error("transactions.postTurn report handling requires releaseReservingClaim in the API composition root.");
      }
      await effects.releaseReservingClaim(context);
    }

    const now = nowIso();
    const turn: TransactionsExchangeTurn = {
      id: `turn_${randomUUID()}`,
      threadId: thread.id,
      claimId: context.claim.id,
      actorId: userId,
      payload: input.payload,
      createdAt: now
    };
    await this.repository.insertTurn(turn as unknown as ExchangeTurn);
    const pickupDetails = pickupDetailsValue(input.payload);
    if (pickupDetails && this.repository.upsertPickupDetails) {
      await this.repository.upsertPickupDetails(context.claim.id, pickupDetails, now);
    }

    if (input.payload.type === "report") {
      await this.repository.updateClaimStatus(context.claim.id, "DISPUTED", now);
      await this.repository.updateThreadStatus(thread.id, "CLOSED", now);
    } else if (["proposal", "counter", "accept"].includes(input.payload.type) && context.claim.status === "RESERVED") {
      await this.repository.updateClaimStatus(context.claim.id, "CONTACTING", now);
    }

    if (input.payload.type === "handoff_confirm") {
      const confirmations = new Set(turns.filter((entry) => entry.payload.type === "handoff_confirm").map((entry) => entry.actorId));
      confirmations.add(userId);
      const ownerUserId = context.listing.ownerUserId;
      const required = new Set([context.claim.claimantUserId, ...(ownerUserId ? [ownerUserId] : [])]);
      const fulfilled = [...required].every((participant) => confirmations.has(participant));
      if (fulfilled) {
        await this.repository.updateClaimStatus(context.claim.id, "FULFILLED", now);
        await this.repository.updateThreadStatus(thread.id, "HANDOFF_CONFIRMED", now);
      }
    }

    const view = await this.getExchange(userId, context.claim.id);
    const responseTurn = view.turns.find((entry) => entry.id === turn.id) ?? sanitizeTurn(turn, view.pickupDetailsRevealed);
    return { ...view, turn: responseTurn };
  }

  async updatePickupDetails(userId: string, input: { claimId: string; pickupDetails: string }): Promise<ExchangeView & { turn: TransactionsExchangeTurn }> {
    return this.postTurn(userId, {
      claimId: input.claimId,
      payload: { type: "pickup_details", pickupDetails: input.pickupDetails }
    });
  }
}
