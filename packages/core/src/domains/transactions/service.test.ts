import { describe, expect, it } from "vitest";
import type { Claim, ExchangeTurn, Listing } from "@hoardr/contracts";
import {
  TransactionsService,
  type ClaimContext,
  type ContactThread,
  type TransactionsExchangeTurn,
  type TransactionsRepository
} from "./service";

const claimant = "user_claimant";
const giver = "user_giver";
const outsider = "user_outsider";

function listing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: "lst_test",
    clusterId: "clu_test",
    sourceId: "src_first_party",
    ownerUserId: giver,
    title: "Test bookshelf",
    description: "Solid shelf",
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 2,
    quantityRemaining: 1,
    status: "ACTIVE",
    imageKeys: [],
    attributesJson: {},
    lastSeenAt: new Date().toISOString(),
    freshUntil: new Date(Date.now() + 86_400_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides
  } as Listing;
}

function claim(overrides: Partial<Claim> = {}): Claim {
  return {
    id: "clm_test",
    listingId: "lst_test",
    claimantUserId: claimant,
    status: "RESERVED",
    quantity: 1,
    leaseExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides
  } as Claim;
}

class FakeTransactionsRepository implements TransactionsRepository {
  context: ClaimContext;
  thread?: ContactThread;
  turns: TransactionsExchangeTurn[] = [];

  constructor(context: ClaimContext = { claim: claim(), listing: listing() }) {
    this.context = context;
  }

  async ensureThread(thread: ContactThread): Promise<ContactThread> {
    this.thread ??= thread;
    return this.thread;
  }
  async findThreadByClaimId(): Promise<ContactThread | undefined> { return this.thread; }
  async findClaimContext(): Promise<ClaimContext | undefined> { return this.context; }
  async listParticipantClaims(userId: string): Promise<Array<ClaimContext & { threadId?: string }>> {
    return userId === claimant || userId === giver ? [{ ...this.context, ...(this.thread ? { threadId: this.thread.id } : {}) }] : [];
  }
  async insertTurn(turn: ExchangeTurn): Promise<void> { this.turns.push(turn as unknown as TransactionsExchangeTurn); }
  async listTurns(): Promise<ExchangeTurn[]> { return this.turns as unknown as ExchangeTurn[]; }
  async updateClaimStatus(_claimId: string, status: Claim["status"]): Promise<void> { this.context.claim.status = status; }
  async updateThreadStatus(_threadId: string, status: ContactThread["status"]): Promise<void> { if (this.thread) this.thread.status = status; }
}

function proposal(pickupDetails?: string) {
  return {
    type: "proposal" as const,
    priceCents: 0,
    quantity: 1,
    pickupWindow: {
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      endsAt: new Date(Date.now() + 7_200_000).toISOString()
    },
    ...(pickupDetails ? { pickupDetails } : {})
  };
}

function serviceFor(repository: FakeTransactionsRepository): TransactionsService {
  return new TransactionsService(repository);
}

describe("transactions pickup disclosure", () => {
  it("never serializes exact pickup details before acceptance, then reveals them to participants", async () => {
    const repository = new FakeTransactionsRepository();
    const service = serviceFor(repository);
    const proposed = await service.postTurn(giver, {
      claimId: "clm_test",
      payload: proposal("Corner of 18th and Valencia; text on arrival")
    });

    expect(proposed.pickupDetailsRevealed).toBe(false);
    expect(proposed.pickupDetails).toBeUndefined();
    expect(JSON.stringify(proposed.turns)).not.toContain("18th and Valencia");
    expect(JSON.stringify(proposed.turn)).not.toContain("18th and Valencia");

    const claimantView = await service.getExchange(claimant, "clm_test");
    expect(claimantView.pickupDetailsRevealed).toBe(false);
    expect(JSON.stringify(claimantView)).not.toContain("18th and Valencia");
    await expect(service.getExchange(outsider, "clm_test")).rejects.toMatchObject({ code: "POLICY_BLOCKED" });

    const accepted = await service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "accept", acceptedPriceCents: 0, quantity: 1 }
    });
    expect(accepted.pickupDetailsRevealed).toBe(true);
    expect(accepted.pickupDetails).toBe("Corner of 18th and Valencia; text on arrival");
    expect(accepted.currentProposal).toMatchObject({ status: "accepted", acceptedByActorId: claimant });
    expect(JSON.stringify(accepted.turns)).toContain("18th and Valencia");
  });

  it("rejects claimant-provided pickup details and supports giver updates without early disclosure", async () => {
    const repository = new FakeTransactionsRepository();
    const service = serviceFor(repository);
    await expect(service.postTurn(claimant, {
      claimId: "clm_test",
      payload: proposal("claimant must not provide exact details")
    })).rejects.toMatchObject({ code: "POLICY_BLOCKED" });

    const updated = await service.updatePickupDetails(giver, {
      claimId: "clm_test",
      pickupDetails: "Blue door near the corner"
    });
    expect(updated.turn.payload).toEqual({ type: "pickup_details" });
    expect(JSON.stringify(updated)).not.toContain("Blue door");
    expect(updated.pickupDetailsRevealed).toBe(false);
  });
});

describe("transactions reports", () => {
  it("releases inventory exactly once for an active no_show report and closes the exchange as DISPUTED", async () => {
    const repository = new FakeTransactionsRepository();
    const service = serviceFor(repository);
    const releases: string[] = [];
    const result = await service.postTurn(giver, {
      claimId: "clm_test",
      payload: { type: "report", reason: "no_show", text: "Claimant did not arrive" }
    }, {
      releaseReservingClaim: async (context) => {
        releases.push(context.claim.id);
        context.claim.status = "RELEASED";
      }
    });

    expect(releases).toEqual(["clm_test"]);
    expect(result.claim.status).toBe("DISPUTED");
    expect(result.thread.status).toBe("CLOSED");
    expect(result.turn.payload).toMatchObject({ type: "report", reason: "no_show" });
    await expect(service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "text", text: "late note" }
    })).rejects.toMatchObject({ code: "POLICY_BLOCKED" });
  });

  it("does not release inventory for item_not_as_described or other reports", async () => {
    const repository = new FakeTransactionsRepository();
    const service = serviceFor(repository);
    let releaseCalls = 0;
    const result = await service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "report", reason: "item_not_as_described" }
    }, {
      releaseReservingClaim: async () => { releaseCalls += 1; }
    });
    expect(releaseCalls).toBe(0);
    expect(result.claim.status).toBe("DISPUTED");
  });

  it("does not release inventory when a report is filed after fulfillment", async () => {
    const repository = new FakeTransactionsRepository({
      claim: claim({ status: "FULFILLED" }),
      listing: listing({ status: "CLAIMED", quantityRemaining: 0 })
    });
    const service = serviceFor(repository);
    let releaseCalls = 0;
    const result = await service.postTurn(giver, {
      claimId: "clm_test",
      payload: { type: "report", reason: "item_gone" }
    }, {
      releaseReservingClaim: async () => { releaseCalls += 1; }
    });
    expect(releaseCalls).toBe(0);
    expect(result.claim.status).toBe("DISPUTED");
  });

  it("rejects late normal turns after lease expiry but still allows a report", async () => {
    const repository = new FakeTransactionsRepository({
      claim: claim({ leaseExpiresAt: new Date(Date.now() - 1_000).toISOString() }),
      listing: listing()
    });
    const service = serviceFor(repository);
    await expect(service.postTurn(claimant, {
      claimId: "clm_test",
      payload: { type: "text", text: "too late" }
    })).rejects.toMatchObject({ code: "LEASE_EXPIRED" });

    let releaseCalls = 0;
    await service.postTurn(giver, {
      claimId: "clm_test",
      payload: { type: "report", reason: "no_show" }
    }, {
      releaseReservingClaim: async () => { releaseCalls += 1; }
    });
    expect(releaseCalls).toBe(1);
  });
});

describe("exchange read completeness", () => {
  it("returns participant roles, proposal state, lease expiry, and handoff state in one view", async () => {
    const repository = new FakeTransactionsRepository();
    const service = serviceFor(repository);
    await service.postTurn(giver, { claimId: "clm_test", payload: proposal() });
    const view = await service.getExchange(claimant, "clm_test");
    expect(view.participants).toEqual({ claimantUserId: claimant, giverUserId: giver, requesterRole: "claimant" });
    expect(view.currentProposal).toMatchObject({ type: "proposal", status: "open", actorId: giver });
    expect(view.leaseExpiresAt).toBe(view.claim.leaseExpiresAt);
    expect(view).toHaveProperty("handoffComplete");
    expect(view).toHaveProperty("waitingForOtherHandoffConfirmation");
  });
});
