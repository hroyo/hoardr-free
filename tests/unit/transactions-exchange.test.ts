import { describe, expect, it } from "vitest";
import type { Claim, ExchangeTurn, Listing } from "@hoardr/contracts";
import { TransactionsService, type ClaimContext, type ContactThread, type TransactionsRepository } from "../../packages/core/src/domains/transactions/service";

const claimant = "user_claimant";
const giver = "user_giver";
const outsider = "user_outsider";

function listing(): Listing {
  return {
    id: "lst_test",
    clusterId: "clu_test",
    sourceId: "src_first_party",
    ownerUserId: giver,
    title: "Test bookshelf",
    description: "Solid shelf",
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 1,
    quantityRemaining: 0,
    status: "CLAIMED",
    imageKeys: [],
    attributesJson: {},
    lastSeenAt: new Date().toISOString(),
    freshUntil: new Date(Date.now() + 86400000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  } as Listing;
}

function claim(): Claim {
  return {
    id: "clm_test",
    listingId: "lst_test",
    claimantUserId: claimant,
    status: "RESERVED",
    quantity: 1,
    leaseExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  } as Claim;
}

class FakeTransactionsRepository implements TransactionsRepository {
  context: ClaimContext = { claim: claim(), listing: listing() };
  thread?: ContactThread;
  turns: ExchangeTurn[] = [];

  async ensureThread(thread: ContactThread): Promise<ContactThread> {
    this.thread ??= thread;
    return this.thread;
  }
  async findThreadByClaimId(): Promise<ContactThread | undefined> { return this.thread; }
  async findClaimContext(): Promise<ClaimContext | undefined> { return this.context; }
  async listParticipantClaims(userId: string): Promise<Array<ClaimContext & { threadId?: string }>> {
    return userId === claimant || userId === giver ? [{ ...this.context, ...(this.thread ? { threadId: this.thread.id } : {}) }] : [];
  }
  async insertTurn(turn: ExchangeTurn): Promise<void> { this.turns.push(turn); }
  async listTurns(): Promise<ExchangeTurn[]> { return this.turns; }
  async updateClaimStatus(_claimId: string, status: Claim["status"]): Promise<void> { this.context.claim.status = status; }
  async updateThreadStatus(_threadId: string, status: ContactThread["status"]): Promise<void> { if (this.thread) this.thread.status = status; }
}

function proposal() {
  return {
    type: "proposal" as const,
    priceCents: 0,
    quantity: 1,
    pickupWindow: {
      startsAt: new Date(Date.now() + 3600000).toISOString(),
      endsAt: new Date(Date.now() + 7200000).toISOString()
    }
  };
}

describe("transactions exchange service", () => {
  it("creates a participant-only thread and moves proposals into CONTACTING", async () => {
    const repository = new FakeTransactionsRepository();
    const service = new TransactionsService(repository);
    const view = await service.postTurn(claimant, { claimId: "clm_test", payload: proposal() });
    expect(view.thread.claimId).toBe("clm_test");
    expect(view.turn.payload.type).toBe("proposal");
    expect(view.claim.status).toBe("CONTACTING");
    await expect(service.getExchange(outsider, "clm_test")).rejects.toMatchObject({ code: "POLICY_BLOCKED" });
  });

  it("requires the other participant to accept a pickup proposal", async () => {
    const repository = new FakeTransactionsRepository();
    const service = new TransactionsService(repository);
    await service.postTurn(claimant, { claimId: "clm_test", payload: proposal() });
    await expect(service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "accept", acceptedPriceCents: 0, quantity: 1 }
    })).rejects.toMatchObject({ code: "POLICY_BLOCKED" });
    const accepted = await service.postTurn(giver, {
      claimId: "clm_test",
      payload: { type: "accept", acceptedPriceCents: 0, quantity: 1 }
    });
    expect(accepted.turn.payload.type).toBe("accept");
  });

  it("fulfills handoff only after both participants confirm", async () => {
    const repository = new FakeTransactionsRepository();
    const service = new TransactionsService(repository);
    const first = await service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "handoff_confirm", confirmedAt: new Date().toISOString() }
    });
    expect(first.claim.status).not.toBe("FULFILLED");
    expect(first.waitingForOtherHandoffConfirmation).toBe(true);
    const second = await service.postTurn(giver, {
      claimId: "clm_test",
      payload: { type: "handoff_confirm", confirmedAt: new Date().toISOString() }
    });
    expect(second.claim.status).toBe("FULFILLED");
    expect(second.thread.status).toBe("HANDOFF_CONFIRMED");
    expect(second.handoffComplete).toBe(true);
  });
});
