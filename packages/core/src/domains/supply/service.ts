import { createHash, randomUUID } from "node:crypto";
import { HoardrDomainError, type CatalogProjection, type Claim, type IngestListingInput, type Listing, type ListingSource } from "@hoardr/contracts";
import { freshnessHoursForSource, supplyAutomationConfigFromEnv, type SupplyAutomationConfig } from "./config.js";
import { chooseBestTier2Duplicate, dedupeFactsFromIngestCandidate, dedupeFactsFromListing } from "./dedupe.js";
import { createHttpListingRevalidator, type ListingRevalidator } from "./revalidation.js";

export * from "./config.js";
export * from "./circuit-breaker.js";
export * from "./dedupe.js";
export * from "./external-images.js";
export * from "./pii.js";
export * from "./revalidation.js";
export * from "./craigslist-poll.js";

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


export type ListingPhotoVariant = {
  key: string;
  width: number;
  height: number;
  bytes: number;
  contentType: string;
};

export type ListingPhoto = {
  id: string;
  listingId?: string;
  ownerUserId?: string;
  position: number;
  status: "processing" | "ready" | "failed";
  width: number;
  height: number;
  thumbhash: string;
  dominantHex: string;
  phash: string;
  dhash: string;
  variants: Record<string, ListingPhotoVariant>;
  sourceHash: string;
  createdAt: string;
  updatedAt: string;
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
  insertListingPhoto(photo: ListingPhoto): Promise<void>;
  findListingPhoto(id: string): Promise<ListingPhoto | undefined>;
  attachListingPhoto(input: { photoId: string; listingId: string; ownerUserId?: string | undefined; position: number }): Promise<ListingPhoto | undefined>;
  listPhotosForListings(listingIds: string[]): Promise<ListingPhoto[]>;
  updateListingImageKeys(listingId: string, imageKeys: string[]): Promise<void>;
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
  insertListingInExistingCluster?(input: {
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
  updateListingStatus(listingId: string, status: Listing["status"], input?: { verifiedAt?: string; takedownRequestedAt?: string }): Promise<(Listing & { version: number }) | undefined>;
  updateCatalogProjection?(listingId: string, projection: CatalogProjection | undefined): Promise<void>;
  findExpiredClaim?(beforeIso: string): Promise<Claim | undefined>;
  releaseClaimAtomic(input: {
    claimId: string;
    actorUserId?: string | undefined;
    requireExpiredLease?: boolean;
    releasedAt: string;
  }): Promise<{ claim: Claim; listing: Listing & { version: number } }>;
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
  private readonly config: SupplyAutomationConfig;
  private readonly revalidator: ListingRevalidator;

  constructor(private readonly repository: SupplyRepository, options: { config?: SupplyAutomationConfig; revalidator?: ListingRevalidator } = {}) {
    this.config = options.config ?? supplyAutomationConfigFromEnv();
    this.revalidator = options.revalidator ?? createHttpListingRevalidator();
  }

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
      freshUntil: hoursFromNow(input.freshnessHours ?? this.config.firstPartyFreshnessHours),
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
      const freshnessHours = input.freshnessHours ?? freshnessHoursForSource(this.config, input.source.kind);
      const attributesJson: Record<string, unknown> = {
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
      const duplicate = await this.findTier2Duplicate(candidate);
      const canAttachToCluster = Boolean(duplicate && this.repository.insertListingInExistingCluster);
      const clusterId = duplicate && canAttachToCluster ? duplicate.clusterId : `clu_${randomUUID()}`;
      if (duplicate) {
        attributesJson.dedupe = {
          tier: 2,
          version: this.config.dedupe.version,
          duplicateOfListingId: duplicate.id,
          canonicalClusterId: duplicate.clusterId,
          score: duplicate.decision.score,
          reasons: duplicate.decision.reasons,
          titleSimilarity: duplicate.decision.titleSimilarity,
          ...(duplicate.decision.phashHamming !== undefined ? { phashHamming: duplicate.decision.phashHamming } : {}),
          ...(duplicate.decision.dhashHamming !== undefined ? { dhashHamming: duplicate.decision.dhashHamming } : {}),
          clusterAttachDeferred: !canAttachToCluster
        };
      }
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
      if (duplicate && canAttachToCluster && this.repository.insertListingInExistingCluster) {
        await this.repository.insertListingInExistingCluster({ listing, clusterId, sourceId, version: 1 });
      } else {
        await this.repository.insertListingWithCluster({ listing, clusterId, sourceId, version: 1 });
      }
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

  private async findTier2Duplicate(candidate: ExternalListingCandidate) {
    const scanLimit = this.config.dedupe.scanLimit;
    const existingListings = await this.repository.searchListings({ limit: scanLimit });
    if (existingListings.length === 0) return undefined;
    const photos = await this.repository.listPhotosForListings(existingListings.map((listing) => listing.id));
    const primaryPhotoByListing = new Map<string, { phash?: string; dhash?: string }>();
    for (const photo of photos.sort((left, right) => left.position - right.position)) {
      if (photo.listingId && !primaryPhotoByListing.has(photo.listingId)) primaryPhotoByListing.set(photo.listingId, photo);
    }
    return chooseBestTier2Duplicate(
      dedupeFactsFromIngestCandidate(candidate),
      existingListings.map((listing) => ({
        id: listing.id,
        clusterId: listing.clusterId,
        facts: dedupeFactsFromListing(listing, primaryPhotoByListing.get(listing.id))
      })),
      this.config.dedupe
    );
  }

  async getListing(id: string): Promise<(Listing & { version: number }) | undefined> {
    return this.repository.findListing(id);
  }

  async searchListings(input: { query?: string; limit?: number }): Promise<Listing[]> {
    return this.repository.searchListings({ ...(input.query ? { query: input.query } : {}), limit: input.limit ?? 20 });
  }

  async insertListingPhoto(photo: ListingPhoto): Promise<ListingPhoto> {
    await this.repository.insertListingPhoto(photo);
    return photo;
  }

  async findListingPhoto(id: string): Promise<ListingPhoto | undefined> {
    return this.repository.findListingPhoto(id);
  }

  async attachListingPhotos(input: { photoIds: string[]; listingId: string; ownerUserId?: string | undefined }): Promise<ListingPhoto[]> {
    const attached: ListingPhoto[] = [];
    const imageKeys: string[] = [];
    for (const [position, photoId] of input.photoIds.entries()) {
      const photo = await this.repository.attachListingPhoto({ photoId, listingId: input.listingId, ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}), position });
      if (!photo) throw new HoardrDomainError("POLICY_BLOCKED", `Photo ${photoId} is not available for this listing.`);
      attached.push(photo);
      if (photo.variants.full) imageKeys.push(photo.variants.full.key);
    }
    if (imageKeys.length > 0) await this.repository.updateListingImageKeys(input.listingId, imageKeys);
    return attached;
  }

  async listPhotosForListings(listingIds: string[]): Promise<ListingPhoto[]> {
    if (listingIds.length === 0) return [];
    return this.repository.listPhotosForListings(listingIds);
  }

  async writeCatalogProjection(listingId: string, projection: CatalogProjection | undefined): Promise<void> {
    if (!this.repository.updateCatalogProjection) throw new HoardrDomainError("POLICY_BLOCKED", "Catalog projections are not supported by this supply repository.");
    await this.repository.updateCatalogProjection(listingId, projection);
  }

  async setListingStatus(listingId: string, status: Listing["status"], input: { verifiedAt?: string; takedownRequestedAt?: string } = {}): Promise<Listing> {
    const listing = await this.repository.updateListingStatus(listingId, status, input);
    if (!listing) throw new HoardrDomainError("LISTING_GONE", "Listing not found or no longer mutable.");
    return listing;
  }

  async requestTakedown(listingId: string): Promise<Listing> {
    return this.setListingStatus(listingId, "GONE", { takedownRequestedAt: new Date().toISOString() });
  }

  async revalidateListing(listingId: string, input: { stillAvailable?: boolean; freshnessHours?: number } = {}): Promise<Listing> {
    const now = new Date().toISOString();
    const existing = await this.repository.findListing(listingId);
    if (!existing) throw new HoardrDomainError("LISTING_GONE", "Listing not found or no longer mutable.");
    const sourceKind = typeof existing.attributesJson.sourceKind === "string" ? existing.attributesJson.sourceKind : undefined;
    if (existing.ownerUserId || sourceKind === "first_party") return existing;

    let stillAvailable = input.stillAvailable;
    if (stillAvailable === undefined) {
      const result = await this.revalidator(existing);
      if (result.outcome === "unknown") return existing;
      stillAvailable = result.outcome === "live";
    }
    if (!stillAvailable) return this.setListingStatus(listingId, "GONE", { verifiedAt: now });

    const freshnessHours = input.freshnessHours ?? freshnessHoursForSource(this.config, (sourceKind ?? "other") as ListingSource["kind"]);
    const freshUntil = hoursFromNow(freshnessHours);
    const updated = await this.repository.updateExternalListing({
      listingId,
      title: existing.title,
      description: existing.description,
      ...(existing.category ? { category: existing.category } : {}),
      ...(existing.neighborhood ? { neighborhood: existing.neighborhood } : {}),
      ...(existing.latitude !== undefined ? { latitude: existing.latitude } : {}),
      ...(existing.longitude !== undefined ? { longitude: existing.longitude } : {}),
      attributesJson: { ...existing.attributesJson, revalidatedAt: now },
      lastSeenAt: now,
      freshUntil
    });
    if (!updated) throw new HoardrDomainError("LISTING_GONE", "Listing is no longer mutable for revalidation.");
    return this.setListingStatus(listingId, "ACTIVE", { verifiedAt: now });
  }

  async markListingStaleIfExpired(listingId: string, nowIso = new Date().toISOString()): Promise<Listing | undefined> {
    const listing = await this.repository.findListing(listingId);
    if (!listing || listing.status !== "ACTIVE") return undefined;
    if (new Date(listing.freshUntil).getTime() > new Date(nowIso).getTime()) return undefined;
    return this.setListingStatus(listingId, "STALE", listing.verifiedAt ? { verifiedAt: listing.verifiedAt } : {});
  }


  async cancelClaim(userId: string, claimId: string): Promise<{ claim: Claim; listing: Listing }> {
    return this.repository.releaseClaimAtomic({ claimId, actorUserId: userId, releasedAt: new Date().toISOString() });
  }

  async releaseExpiredClaims(limit = 100): Promise<number> {
    const cutoff = new Date().toISOString();
    let released = 0;
    for (let index = 0; index < limit; index += 1) {
      const candidate = await this.repository.findExpiredClaim?.(cutoff);
      if (!candidate) break;
      await this.repository.releaseClaimAtomic({ claimId: candidate.id, requireExpiredLease: true, releasedAt: cutoff });
      released += 1;
    }
    return released;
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
