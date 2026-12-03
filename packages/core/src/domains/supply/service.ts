import { randomUUID } from "node:crypto";
import { HoardrDomainError, type Claim, type Listing } from "@hoardr/contracts";

export type CreateFirstPartyListingInput = {
  title: string;
  description?: string;
  category?: string | undefined;
  quantity?: number;
  neighborhood?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  imageKeys?: string[] | undefined;
  attributesJson?: Record<string, unknown> | undefined;
  freshnessHours?: number | undefined;
};

export type SupplyRepository = {
  ensureFirstPartySource(): Promise<string>;
  insertListingWithCluster(input: {
    listing: Listing;
    clusterId: string;
    sourceId: string;
    version: number;
  }): Promise<void>;
  findListing(id: string): Promise<(Listing & { version: number }) | undefined>;
  searchListings(input: { query?: string; limit: number }): Promise<Listing[]>;
  claimListingAtomic(input: {
    claim: Claim;
    listingId: string;
    quantity: number;
    expectedListingVersion?: number | undefined;
  }): Promise<{ claim: Claim; listing: Listing & { version: number } }>;
};

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

export class SupplyService {
  constructor(private readonly repository: SupplyRepository) {}

  async createFirstPartyListing(ownerUserId: string, input: CreateFirstPartyListingInput): Promise<Listing> {
    const now = new Date().toISOString();
    const quantity = input.quantity ?? 1;
    const listingId = `lst_${randomUUID()}`;
    const clusterId = `clu_${randomUUID()}`;
    const sourceId = await this.repository.ensureFirstPartySource();
    const listing: Listing = {
      id: listingId,
      clusterId,
      sourceId,
      ownerUserId,
      title: input.title,
      description: input.description ?? "",
      ...(input.category ? { category: input.category } : {}),
      pricingMode: "free",
      askPriceCents: 0,
      quantityTotal: quantity,
      quantityRemaining: quantity,
      status: "ACTIVE",
      ...(input.neighborhood ? { neighborhood: input.neighborhood } : {}),
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      imageKeys: input.imageKeys ?? [],
      attributesJson: input.attributesJson ?? {},
      lastSeenAt: now,
      freshUntil: hoursFromNow(input.freshnessHours ?? 72),
      verifiedAt: now,
      createdAt: now,
      updatedAt: now
    } as Listing;
    await this.repository.insertListingWithCluster({ listing, clusterId, sourceId, version: 1 });
    return listing;
  }

  async getListing(id: string): Promise<(Listing & { version: number }) | undefined> {
    return this.repository.findListing(id);
  }

  async searchListings(input: { query?: string; limit?: number }): Promise<Listing[]> {
    return this.repository.searchListings({ ...(input.query ? { query: input.query } : {}), limit: input.limit ?? 20 });
  }

  async claimListing(input: {
    listingId: string;
    claimantUserId: string;
    quantity?: number | undefined;
    expectedListingVersion?: number | undefined;
  }): Promise<{ claim: Claim; leaseExpiresAt: string }> {
    const listing = await this.repository.findListing(input.listingId);
    if (!listing || ["GONE", "EXPIRED", "REJECTED", "PREFILTERED_OUT"].includes(listing.status)) {
      throw new HoardrDomainError("LISTING_GONE", "This listing is no longer available.");
    }
    if (listing.status !== "ACTIVE") throw new HoardrDomainError("ALREADY_CLAIMED", "This listing has already been claimed.");
    if (new Date(listing.freshUntil).getTime() <= Date.now()) throw new HoardrDomainError("LISTING_STALE", "This listing is stale and needs revalidation.");
    if (listing.ownerUserId === input.claimantUserId) throw new HoardrDomainError("POLICY_BLOCKED", "You cannot claim your own listing.");

    const now = new Date().toISOString();
    const leaseExpiresAt = hoursFromNow(24);
    const claim: Claim = {
      id: `clm_${randomUUID()}`,
      listingId: input.listingId,
      claimantUserId: input.claimantUserId,
      status: "RESERVED",
      quantity: input.quantity ?? 1,
      leaseExpiresAt,
      approvedAt: now,
      createdAt: now,
      updatedAt: now
    } as Claim;
    const result = await this.repository.claimListingAtomic({
      claim,
      listingId: input.listingId,
      quantity: input.quantity ?? 1,
      ...(input.expectedListingVersion !== undefined ? { expectedListingVersion: input.expectedListingVersion } : {})
    });
    return { claim: result.claim, leaseExpiresAt };
  }
}
