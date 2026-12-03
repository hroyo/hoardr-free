import { createHash, randomUUID } from "node:crypto";
import { HoardrDomainError, type Claim, type IngestListingInput, type Listing, type ListingSource } from "@hoardr/contracts";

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

export type ExternalSourceInput = Pick<ListingSource, "id" | "kind" | "externalKey" | "url">;
export type ExternalListingCandidate = IngestListingInput & { externalKey: string };

export type IngestExternalListingsInput = {
  source: ExternalSourceInput;
  listings: ExternalListingCandidate[];
  freshnessHours?: number | undefined;
};

export type IngestExternalListingsResult = {
  sourceId: string;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  listings: Listing[];
  newListings: Listing[];
};

export type SupplyRepository = {
  ensureFirstPartySource(): Promise<string>;
  ensureSource(input: ExternalSourceInput): Promise<string>;
  insertRawCapture(input: {
    id: string;
    sourceId: string;
    externalKey?: string | undefined;
    objectKey?: string | undefined;
    payloadHash?: string | undefined;
    capturedAt?: string | undefined;
  }): Promise<void>;
  insertListingWithCluster(input: {
    listing: Listing;
    clusterId: string;
    sourceId: string;
    version: number;
  }): Promise<void>;
  findListing(id: string): Promise<(Listing & { version: number }) | undefined>;
  findListingBySourceExternalKey(sourceId: string, externalKey: string): Promise<(Listing & { version: number }) | undefined>;
  updateExternalListing(input: {
    listingId: string;
    title: string;
    description: string;
    category?: string | undefined;
    neighborhood?: string | undefined;
    latitude?: number | undefined;
    longitude?: number | undefined;
    attributesJson: Record<string, unknown>;
    lastSeenAt: string;
    freshUntil: string;
  }): Promise<(Listing & { version: number }) | undefined>;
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

function hoursAfter(isoTime: string, hours: number): string {
  return new Date(new Date(isoTime).getTime() + hours * 60 * 60 * 1000).toISOString();
}

function stringAttribute(attributes: Record<string, unknown>, key: string): string | undefined {
  const value = attributes[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function rawCaptureId(sourceId: string, externalKey: string, objectKey: string | undefined, payloadHash: string | undefined): string {
  const digest = createHash("sha256").update([sourceId, externalKey, objectKey ?? "", payloadHash ?? ""].join(":")).digest("hex").slice(0, 32);
  return `raw_${digest}`;
}

export class SupplyService {
  constructor(private readonly repository: SupplyRepository) { }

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

  async ingestExternalListings(input: IngestExternalListingsInput): Promise<IngestExternalListingsResult> {
    const sourceId = await this.repository.ensureSource(input.source);
    const now = new Date().toISOString();
    const listings: Listing[] = [];
    const newListings: Listing[] = [];
    let updatedCount = 0;
    let skippedCount = 0;

    for (const candidate of input.listings) {
      const freshnessHours = input.freshnessHours ?? 48;
      const attributesJson = {
        ...candidate.attributesJson,
        externalKey: candidate.externalKey,
        sourceKind: input.source.kind,
        sourceUrl: candidate.url ?? input.source.url,
        ingestionMode: "external_thin_slice",
        verification: "unverified_external"
      };
      const objectKey = stringAttribute(attributesJson, "rawCaptureObjectKey");
      const payloadHash = stringAttribute(attributesJson, "rawCapturePayloadHash");
      if (objectKey || payloadHash) {
        await this.repository.insertRawCapture({
          id: rawCaptureId(sourceId, candidate.externalKey, objectKey, payloadHash),
          sourceId,
          externalKey: candidate.externalKey,
          ...(objectKey ? { objectKey } : {}),
          ...(payloadHash ? { payloadHash } : {}),
          capturedAt: stringAttribute(attributesJson, "rawCaptureCapturedAt") ?? candidate.observedAt
        });
      }

      const existing = await this.repository.findListingBySourceExternalKey(sourceId, candidate.externalKey);
      if (existing) {
        const updated = await this.repository.updateExternalListing({
          listingId: existing.id,
          title: candidate.title,
          description: candidate.description,
          ...(candidate.category ? { category: candidate.category } : {}),
          ...(candidate.neighborhood ? { neighborhood: candidate.neighborhood } : {}),
          ...(candidate.latitude !== undefined ? { latitude: candidate.latitude } : {}),
          ...(candidate.longitude !== undefined ? { longitude: candidate.longitude } : {}),
          attributesJson,
          lastSeenAt: candidate.observedAt,
          freshUntil: hoursAfter(candidate.observedAt, freshnessHours)
        });
        if (updated) {
          updatedCount += 1;
          listings.push(updated);
        } else {
          skippedCount += 1;
        }
        continue;
      }

      const quantity = candidate.quantity;
      const listingId = `lst_${randomUUID()}`;
      const clusterId = `clu_${randomUUID()}`;
      const listing: Listing = {
        id: listingId,
        clusterId,
        sourceId,
        title: candidate.title,
        description: candidate.description,
        ...(candidate.category ? { category: candidate.category } : {}),
        pricingMode: candidate.pricingMode,
        askPriceCents: candidate.askPriceCents,
        quantityTotal: quantity,
        quantityRemaining: quantity,
        status: "ACTIVE",
        ...(candidate.neighborhood ? { neighborhood: candidate.neighborhood } : {}),
        ...(candidate.latitude !== undefined ? { latitude: candidate.latitude } : {}),
        ...(candidate.longitude !== undefined ? { longitude: candidate.longitude } : {}),
        imageKeys: candidate.imageKeys,
        attributesJson,
        lastSeenAt: candidate.observedAt,
        freshUntil: hoursAfter(candidate.observedAt, freshnessHours),
        createdAt: now,
        updatedAt: now
      } as unknown as Listing;
      await this.repository.insertListingWithCluster({ listing, clusterId, sourceId, version: 1 });
      listings.push(listing);
      newListings.push(listing);
    }

    return {
      sourceId,
      insertedCount: newListings.length,
      updatedCount,
      skippedCount,
      listings,
      newListings
    };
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
    const sourceKind = listing.attributesJson.sourceKind;
    if (!listing.ownerUserId && typeof sourceKind === "string" && sourceKind !== "first_party") {
      throw new HoardrDomainError("POLICY_BLOCKED", "External listings must be claimed through their original source.");
    }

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
