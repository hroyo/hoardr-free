import { describe, expect, it } from "vitest";
import type { IngestListingInput, Listing } from "@hoardr/contracts";
import { SupplyService, type ExternalListingCandidate, type ListingPhoto, type SupplyRepository } from "./service.js";
import { supplyAutomationConfigFromEnv } from "./config.js";
import { evaluateIngestCircuit } from "./circuit-breaker.js";
import { redactListingForPublic, redactPii } from "./pii.js";
import { fetchAndStoreExternalImages, type ImageProcessorResult } from "./external-images.js";
import { evaluateTier2Duplicate, hammingDistanceHex } from "./dedupe.js";
import { selectCraigslistDetailFetches } from "./craigslist-poll.js";

const config = supplyAutomationConfigFromEnv({} as NodeJS.ProcessEnv);

function iso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

function listing(overrides: Partial<Listing> = {}): Listing & { version: number } {
  const now = new Date().toISOString();
  return {
    id: "lst_test",
    clusterId: "clu_test",
    sourceId: "src_craigslist_sfbay_free",
    title: "Oak end table",
    description: "Solid oak",
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: "ACTIVE",
    neighborhood: "Capitola",
    latitude: 36.9741,
    longitude: -121.9533,
    imageKeys: [],
    attributesJson: { sourceKind: "craigslist", sourceUrl: "https://sfbay.craigslist.org/example.html", imagePhash: "ffffffffffffffff" },
    lastSeenAt: now,
    freshUntil: iso(24),
    createdAt: now,
    updatedAt: now,
    version: 1,
    ...overrides
  } as Listing & { version: number };
}

class MemorySupplyRepository implements SupplyRepository {
  readonly rows = new Map<string, Listing & { version: number }>();
  readonly photos: ListingPhoto[] = [];
  readonly existingClusterInserts: string[] = [];

  async ensureFirstPartySource(): Promise<string> { return "src_first_party"; }
  async ensureSource(input: { id: string }): Promise<string> { return input.id; }
  async insertListingPhoto(photo: ListingPhoto): Promise<void> { this.photos.push(photo); }
  async findListingPhoto(id: string): Promise<ListingPhoto | undefined> { return this.photos.find((photo) => photo.id === id); }
  async attachListingPhoto(input: { photoId: string; listingId: string; position: number }): Promise<ListingPhoto | undefined> {
    const photo = this.photos.find((candidate) => candidate.id === input.photoId);
    if (!photo) return undefined;
    photo.listingId = input.listingId;
    photo.position = input.position;
    return photo;
  }
  async listPhotosForListings(): Promise<ListingPhoto[]> { return this.photos; }
  async updateListingImageKeys(): Promise<void> { }
  async updateCatalogProjection(): Promise<void> { }
  async insertRawCapture(): Promise<void> { }
  async insertListingWithCluster(input: { listing: Listing; clusterId: string; version: number }): Promise<void> {
    this.rows.set(input.listing.id, { ...input.listing, clusterId: input.clusterId as Listing["clusterId"], version: input.version });
  }
  async insertListingInExistingCluster(input: { listing: Listing; clusterId: string; version: number }): Promise<void> {
    this.existingClusterInserts.push(input.clusterId);
    this.rows.set(input.listing.id, { ...input.listing, clusterId: input.clusterId as Listing["clusterId"], version: input.version });
    // Repost attach re-asserts the item exists: ACTIVE siblings inherit the new
    // observation's freshness window. STALE/terminal members stay untouched —
    // post-level liveness is the revalidation sweep's job, not association's.
    for (const row of this.rows.values()) {
      if (row.clusterId === input.clusterId && row.id !== input.listing.id && row.status === "ACTIVE") {
        if (row.lastSeenAt < input.listing.lastSeenAt) row.lastSeenAt = input.listing.lastSeenAt;
        if (row.freshUntil < input.listing.freshUntil) row.freshUntil = input.listing.freshUntil;
      }
    }
  }
  async findListing(id: string): Promise<(Listing & { version: number }) | undefined> { return this.rows.get(id); }
  async findListingBySourceExternalKey(sourceId: string, externalKey: string): Promise<(Listing & { version: number }) | undefined> {
    return [...this.rows.values()].find((row) => row.sourceId === sourceId && row.attributesJson.externalKey === externalKey);
  }
  async updateExternalListing(input: { listingId: string; freshUntil: string; lastSeenAt: string; attributesJson: Record<string, unknown> }): Promise<(Listing & { version: number }) | undefined> {
    const existing = this.rows.get(input.listingId);
    if (!existing) return undefined;
    const updated = { ...existing, ...input, attributesJson: input.attributesJson, version: existing.version + 1 };
    this.rows.set(input.listingId, updated);
    return updated;
  }
  async searchListings(input: { limit: number }): Promise<Listing[]> {
    return [...this.rows.values()].filter((row) => row.status === "ACTIVE").slice(0, input.limit);
  }
  async updateListingStatus(listingId: string, status: Listing["status"], input: { verifiedAt?: string; takedownRequestedAt?: string } = {}): Promise<(Listing & { version: number }) | undefined> {
    const existing = this.rows.get(listingId);
    if (!existing) return undefined;
    const updated: Listing & { version: number; takedownRequestedAt?: string } = {
      ...existing,
      status,
      ...(input.verifiedAt ? { verifiedAt: input.verifiedAt } : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString()
    };
    if (input.takedownRequestedAt) updated.takedownRequestedAt = input.takedownRequestedAt;
    this.rows.set(listingId, updated);
    return updated;
  }
  async releaseClaimAtomic(): Promise<never> { throw new Error("not used"); }
  async claimListingAtomic(): Promise<never> { throw new Error("not used"); }
}

function candidate(externalKey: string, overrides: Partial<ExternalListingCandidate> = {}): ExternalListingCandidate {
  return {
    idempotencyKey: `test-${externalKey}` as IngestListingInput["idempotencyKey"],
    sourceId: "src_craigslist_sfbay_free",
    externalKey,
    url: `https://sfbay.craigslist.org/${externalKey}.html` as IngestListingInput["url"],
    title: "Oak end table",
    description: "Solid oak",
    category: "furniture",
    pricingMode: "free",
    askPriceCents: 0,
    quantity: 1,
    neighborhood: "Capitola",
    latitude: 36.9741,
    longitude: -121.9533,
    imageKeys: [],
    attributesJson: { imagePhash: "ffffffffffffffff", imageDhash: "ffffffffffffffff" },
    observedAt: new Date().toISOString(),
    ...overrides
  };
}

function ingestInput(listings: ExternalListingCandidate[]) {
  return {
    source: { id: "src_craigslist_sfbay_free", kind: "craigslist" as const, externalKey: "sfbay-free", url: "https://sfbay.craigslist.org/search/zip" },
    listings
  };
}

describe("supply freshness, revalidation, and takedown", () => {
  it("stamps source-specific freshness at ingest time", async () => {
    const repository = new MemorySupplyRepository();
    const service = new SupplyService(repository, { config });
    const result = await service.ingestExternalListings(ingestInput([candidate("fresh-1")]));
    const observedAt = new Date(result.newListings[0]!.lastSeenAt).getTime();
    const freshUntil = new Date(result.newListings[0]!.freshUntil).getTime();
    expect(Math.round((freshUntil - observedAt) / (60 * 60 * 1000))).toBe(48);
  });

  it("transitions only expired active listings to stale", async () => {
    const repository = new MemorySupplyRepository();
    const expired = listing({ id: "lst_expired" as Listing["id"], freshUntil: iso(-1) });
    const fresh = listing({ id: "lst_fresh" as Listing["id"], freshUntil: iso(4) });
    repository.rows.set(expired.id, expired);
    repository.rows.set(fresh.id, fresh);
    const service = new SupplyService(repository, { config });
    expect((await service.markListingStaleIfExpired(expired.id))?.status).toBe("STALE");
    expect(await service.markListingStaleIfExpired(fresh.id)).toBeUndefined();
  });

  it("revalidates a live external listing by stamping verifiedAt and extending freshness", async () => {
    const repository = new MemorySupplyRepository();
    const stale = listing({ freshUntil: iso(-1), status: "STALE" });
    repository.rows.set(stale.id, stale);
    const service = new SupplyService(repository, {
      config,
      revalidator: async () => ({ outcome: "live", checkedAt: new Date().toISOString(), httpStatus: 200 })
    });
    const revalidated = await service.revalidateListing(stale.id);
    expect(revalidated.status).toBe("ACTIVE");
    expect(revalidated.verifiedAt).toBeTruthy();
    expect(new Date(revalidated.freshUntil).getTime()).toBeGreaterThan(Date.now() + 40 * 60 * 60 * 1000);
    expect(repository.rows.get(stale.id)?.attributesJson.revalidatedAt).toBeTruthy();
  });

  it("marks a missing external listing GONE and exempts first-party listings", async () => {
    const repository = new MemorySupplyRepository();
    const external = listing({ id: "lst_external" as Listing["id"] });
    const firstParty = listing({ id: "lst_first_party" as Listing["id"], ownerUserId: "usr_owner" as Listing["ownerUserId"], attributesJson: { sourceKind: "first_party" } });
    repository.rows.set(external.id, external);
    repository.rows.set(firstParty.id, firstParty);
    const service = new SupplyService(repository, {
      config,
      revalidator: async () => ({ outcome: "gone", checkedAt: new Date().toISOString(), httpStatus: 404, reason: "not found" })
    });
    expect((await service.revalidateListing(external.id)).status).toBe("GONE");
    expect((await service.revalidateListing(firstParty.id)).status).toBe("ACTIVE");
  });

  it("requestTakedown immediately removes the listing from active inventory and stamps audit time", async () => {
    const repository = new MemorySupplyRepository();
    const row = listing();
    repository.rows.set(row.id, row);
    const service = new SupplyService(repository, { config });
    const takenDown = await service.requestTakedown(row.id);
    expect(takenDown.status).toBe("GONE");
    expect((takenDown as unknown as { takedownRequestedAt?: string }).takedownRequestedAt).toBeTruthy();
  });
});

describe("tier-2 deterministic dedupe", () => {
  it("computes hash distance and collapses near-duplicates into the canonical cluster", async () => {
    expect(hammingDistanceHex("ffffffffffffffff", "fffffffffffffffe")).toBe(1);
    const decision = evaluateTier2Duplicate(
      { title: "Oak end table", observedAt: new Date().toISOString(), phash: "ffffffffffffffff", latitude: 36.9741, longitude: -121.9533 },
      { title: "free oak end table", observedAt: new Date().toISOString(), phash: "fffffffffffffffe", latitude: 36.9742, longitude: -121.9532 },
      config.dedupe
    );
    expect(decision.duplicate).toBe(true);

    const repository = new MemorySupplyRepository();
    const service = new SupplyService(repository, { config });
    const first = await service.ingestExternalListings(ingestInput([candidate("dup-1")]));
    const second = await service.ingestExternalListings(ingestInput([candidate("dup-2", { attributesJson: { imagePhash: "fffffffffffffffe", imageDhash: "fffffffffffffffe" } })]));
    expect(second.insertedCount).toBe(1);
    expect(second.newListings[0]?.clusterId).toBe(first.newListings[0]?.clusterId);
    expect(repository.existingClusterInserts).toEqual([first.newListings[0]?.clusterId]);
    expect(second.newListings[0]?.attributesJson.dedupe).toMatchObject({ tier: 2, duplicateOfListingId: first.newListings[0]?.id });
  });

  it("a repost attaching to a cluster re-asserts the item: ACTIVE siblings inherit the fresh window, STALE members are left to the revalidation sweep", async () => {
    const repository = new MemorySupplyRepository();
    // An ACTIVE member whose window lapsed, and a STALE sibling — both in clu_test.
    const lapsedActive = listing({ id: "lst_lapsed" as Listing["id"], freshUntil: iso(-2), lastSeenAt: iso(-50) });
    const staleMember = listing({ id: "lst_stale_member" as Listing["id"], status: "STALE", freshUntil: iso(-30), lastSeenAt: iso(-80) });
    repository.rows.set(lapsedActive.id, lapsedActive);
    repository.rows.set(staleMember.id, staleMember);
    const service = new SupplyService(repository, { config });

    const result = await service.ingestExternalListings(ingestInput([candidate("repost-1")]));
    expect(result.newListings[0]?.clusterId).toBe("clu_test");

    const refreshed = repository.rows.get(lapsedActive.id)!;
    expect(refreshed.freshUntil).toBe(result.newListings[0]!.freshUntil);
    expect(new Date(refreshed.freshUntil).getTime()).toBeGreaterThan(Date.now());
    expect(refreshed.lastSeenAt).toBe(result.newListings[0]!.lastSeenAt);

    const untouched = repository.rows.get(staleMember.id)!;
    expect(untouched.status).toBe("STALE");
    expect(untouched.freshUntil).toBe(staleMember.freshUntil);
  });

  it("does not collapse distant listings with weak title similarity", () => {
    const decision = evaluateTier2Duplicate(
      { title: "Oak end table", observedAt: new Date().toISOString(), latitude: 37.8, longitude: -122.4 },
      { title: "Baby stroller", observedAt: new Date().toISOString(), latitude: 37.8, longitude: -122.4 },
      config.dedupe
    );
    expect(decision.duplicate).toBe(false);
  });
});

describe("ingest circuit breaker", () => {
  it("halts a runaway source once the hourly budget is exceeded and stays open", () => {
    const first = evaluateIngestCircuit({ state: undefined, nowIso: "2026-01-01T00:00:00.000Z", batchSize: 90, maxIngestsPerHour: 100 });
    expect(first.action).toBe("allow");
    const second = evaluateIngestCircuit({ state: first.state, nowIso: "2026-01-01T00:20:00.000Z", batchSize: 20, maxIngestsPerHour: 100 });
    expect(second.action).toBe("trip");
    const third = evaluateIngestCircuit({ state: second.state, nowIso: "2026-01-01T02:00:00.000Z", batchSize: 1, maxIngestsPerHour: 100 });
    expect(third.action).toBe("reject_open");
  });
});

describe("PII hygiene", () => {
  it("redacts standard and common obfuscated contact details without mutating the original object", () => {
    const text = "Call (415) 555-0199 or +44 20 7946 0958 or email seller [at] example dot com. Backup: person@example.org";
    const redacted = redactPii(text);
    expect(redacted).not.toContain("415");
    expect(redacted).not.toContain("+44 20 7946 0958");
    expect(redacted).not.toContain("person@example.org");
    expect(redacted).not.toContain("seller [at] example dot com");
    expect(redacted).toContain("[redacted phone]");
    expect(redacted).toContain("[redacted email]");

    const row = listing({ description: text });
    const publicRow = redactListingForPublic(row);
    expect(publicRow.description).toBe(redacted);
    expect(row.description).toBe(text);
  });
});

describe("external image pipeline", () => {
  it("stores fetchable photos and never throws when another photo fails", async () => {
    const stored: string[] = [];
    const processed: ImageProcessorResult = {
      width: 2,
      height: 2,
      thumbhash: "thumb",
      dominantHex: "#000000",
      phash: "ffffffffffffffff",
      dhash: "ffffffffffffffff",
      variants: [{ variant: "full", bytes: new Uint8Array([1]), width: 2, height: 2, contentType: "image/webp" }]
    };
    const result = await fetchAndStoreExternalImages({
      sourceKind: "craigslist",
      sourceId: "src_test",
      imageUrls: ["https://images.craigslist.org/good.jpg", "https://images.craigslist.org/bad.jpg", "https://evil.example.test/disallowed.jpg"],
      config,
      processImage: async () => processed,
      fetchImpl: async (url) => url.includes("good")
        ? new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } })
        : new Response("broken", { status: 500 }),
      storage: {
        putObject: async (input) => { stored.push(input.key); return { key: input.key, etag: "etag" }; },
        getObject: async () => undefined,
        createSignedReadUrl: async (key) => key,
        deleteObject: async () => { }
      }
    });
    expect(result.photos).toHaveLength(1);
    expect(result.errors).toHaveLength(2);
    expect(stored).toHaveLength(1);
  });
});

describe("cron poll diffing", () => {
  it("fetches detail pages only for unseen or changed summaries", () => {
    const summaries = [
      { externalKey: "one", title: "Oak table", url: "https://example.test/one" },
      { externalKey: "two", title: "Floor lamp", url: "https://example.test/two" },
      { externalKey: "three", title: "New chair", url: "https://example.test/three" }
    ];
    const first = selectCraigslistDetailFetches(summaries, []);
    const hashOne = first.summaryHashes.get("one")!;
    const second = selectCraigslistDetailFetches(summaries, [
      { externalKey: "one", summaryHash: hashOne },
      { externalKey: "two", summaryHash: "changed-or-missing" }
    ]);
    expect(second.unchanged.map((summary) => summary.externalKey)).toEqual(["one"]);
    expect(second.fetchDetails.map((summary) => summary.externalKey)).toEqual(["two", "three"]);
  });
});
