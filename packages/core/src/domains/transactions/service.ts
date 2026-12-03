import { randomUUID } from "node:crypto";
import { HoardrDomainError, type Claim, type ExchangeTurn, type ExchangeTurnPayload, type Listing } from "@hoardr/contracts";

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

export type ExchangeView = ClaimContext & {
  thread: ContactThread;
  turns: ExchangeTurn[];
  role: "claimant" | "giver";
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
  updateClaimStatus(claimId: string, status: Claim["status"], updatedAt: string): Promise<void>;
  updateThreadStatus(threadId: string, status: ContactThread["status"], updatedAt: string): Promise<void>;
};

function nowIso(): string {
  return new Date().toISOString();
}

function participantRole(context: ClaimContext, userId: string): "claimant" | "giver" | undefined {
  if (context.claim.claimantUserId === userId) return "claimant";
  if (context.listing.ownerUserId === userId) return "giver";
  return undefined;
}

function assertOpenForTurns(claim: Claim): void {
  if (["FULFILLED", "RELEASED", "FAILED", "DISPUTED"].includes(claim.status)) {
    throw new HoardrDomainError("POLICY_BLOCKED", "This exchange is already closed.");
  }
  if (claim.leaseExpiresAt && new Date(claim.leaseExpiresAt).getTime() <= Date.now()) {
    throw new HoardrDomainError("LEASE_EXPIRED", "This reservation expired before the exchange could continue.");
  }
}

export class TransactionsService {
  constructor(private readonly repository: TransactionsRepository) {}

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
    const turns = await this.repository.listTurns(thread.id);
    const confirmations = new Set(turns.filter((turn) => turn.payload.type === "handoff_confirm").map((turn) => turn.actorId));
    return {
      claim: context.claim,
      listing: context.listing,
      thread,
      turns,
      role: context.role,
      handoffComplete: context.claim.status === "FULFILLED",
      waitingForOtherHandoffConfirmation: confirmations.has(userId) && context.claim.status !== "FULFILLED"
    };
  }

  async postTurn(userId: string, input: { claimId: string; payload: ExchangeTurnPayload }): Promise<ExchangeView & { turn: ExchangeTurn }> {
    const context = await this.contextForParticipant(input.claimId, userId);
    assertOpenForTurns(context.claim);
    const thread = await this.ensureThread(context);
    const turns = await this.repository.listTurns(thread.id);

    if (input.payload.type === "accept") {
      const latestOffer = [...turns].reverse().find((turn) => turn.payload.type === "proposal" || turn.payload.type === "counter");
      if (!latestOffer) throw new HoardrDomainError("POLICY_BLOCKED", "There is no pickup proposal to accept.");
      if (latestOffer.actorId === userId) throw new HoardrDomainError("POLICY_BLOCKED", "The other participant must accept your proposal.");
    }

    if (input.payload.type === "handoff_confirm") {
      const alreadyConfirmed = turns.some((turn) => turn.payload.type === "handoff_confirm" && turn.actorId === userId);
      if (alreadyConfirmed) throw new HoardrDomainError("POLICY_BLOCKED", "You already confirmed this handoff.");
    }

    const now = nowIso();
    const turn: ExchangeTurn = {
      id: `turn_${randomUUID()}`,
      threadId: thread.id,
      claimId: context.claim.id,
      actorId: userId,
      payload: input.payload,
      createdAt: now
    };
    await this.repository.insertTurn(turn);

    if (["proposal", "counter", "accept"].includes(input.payload.type) && context.claim.status === "RESERVED") {
      await this.repository.updateClaimStatus(context.claim.id, "CONTACTING", now);
    }

    let fulfilled = false;
    if (input.payload.type === "handoff_confirm") {
      const confirmations = new Set(turns.filter((entry) => entry.payload.type === "handoff_confirm").map((entry) => entry.actorId));
      confirmations.add(userId);
      const ownerUserId = context.listing.ownerUserId;
      const required = new Set([context.claim.claimantUserId, ...(ownerUserId ? [ownerUserId] : [])]);
      fulfilled = [...required].every((participant) => confirmations.has(participant));
      if (fulfilled) {
        await this.repository.updateClaimStatus(context.claim.id, "FULFILLED", now);
        await this.repository.updateThreadStatus(thread.id, "HANDOFF_CONFIRMED", now);
      }
    }

    const view = await this.getExchange(userId, context.claim.id);
    return { ...view, turn };
  }
}
