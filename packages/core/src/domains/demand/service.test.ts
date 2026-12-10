import { describe, expect, it } from "vitest";
import type { Listing, Match, Want } from "@hoardr/contracts";
import { createDeterministicEmbeddingPort, createGatewayEmbeddingPort } from "../../read-models/demand-embeddings.js";
import { listingContentHash } from "../../read-models/match-search.js";
import { DemandService, type DemandRepository, type MatchWithContext, type TasteProfileRow } from "./service.js";
import { assessWorth, geoEligible, haversineMeters } from "./worth.js";

function want(overrides: Partial<Want> = {}): Want {
  const now = new Date().toISOString();
  return {
    id: "wnt_test",
    userId: "usr_test",
    query: "bookshelf",
    category: "furniture",
    status: "ACTIVE",
    strictnessTier: "picky",
    maxPriceCents: 0,
    mandateJson: { pickupWindows: [], autoCommitMaxPriceCents: 0, escalationChannel: "push", exclusions: [] },
    createdAt: now,
    updatedAt: now,
    ...overrides
  } as Want;
}

function listing(overrides: Partial<Listing> = {}): Listing {
  const now = new Date().toISOString();
  return {
    id: `lst_${Math.random().toString(36).slice(2)}`,
    clusterId: `clu_${Math.random().toString(36).slice(2)}`,
    sourceId: "src_craigslist",
    title: "Oak bookshelf",
    description: "Solid wood bookshelf in good condition",
    category: "furniture",
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: "ACTIVE",
    latitude: 37.7749,
    longitude: -122.4194,
    imageKeys: [],
    attributesJson: {},
    lastSeenAt: now,
    freshUntil: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    createdAt: now,
    updatedAt: now,
    ...overrides
  } as Listing;
}

function memoryRepository(seedListings: Listing[] = []) {
  const wants = new Map<string, Want>();
  const matches = new Map<string, Match>();
  const contexts = new Map<string, MatchWithContext>();
  const profiles = new Map<string, TasteProfileRow>();
  const listingStates = new Map<string, import("./service.js").UserListingStateRow>();
  const stateKey = (userId: string, listingId: string) => `${userId}:${listingId}`;
  const repository: DemandRepository = {
    async insertWant(value) { wants.set(value.id, value); },
    async findWant(id) { return wants.get(id); },
    async listWantsForUser(userId) { return [...wants.values()].filter((value) => value.userId === userId); },
    async listActiveWants() { return [...wants.values()].filter((value) => value.status === "ACTIVE"); },
    async listActiveListings() { return seedListings; },
    async insertMatchIgnore(match) {
      const key = `${match.wantId}:${match.listingId}`;
      if ([...matches.values()].some((value) => `${value.wantId}:${value.listingId}` === key)) return false;
      matches.set(match.id, match);
      const storedWant = wants.get(match.wantId);
      const storedListing = seedListings.find((value) => value.id === match.listingId);
      if (storedWant && storedListing) contexts.set(match.id, { match, want: storedWant, listing: storedListing });
      return true;
    },
    async findMatch(id) { return contexts.get(id); },
    async updateWantStatus(wantId, status, updatedAt) {
      const current = wants.get(wantId);
      if (current) wants.set(wantId, { ...current, status, updatedAt });
    },
    async updateMatchStatus(matchId, status, updatedAt, input = {}) {
      const current = matches.get(matchId);
      if (!current) return;
      const next = { ...current, status, updatedAt, ...(input.alertedAt ? { alertedAt: input.alertedAt } : {}) } as Match;
      matches.set(matchId, next);
      const context = contexts.get(matchId);
      if (context) contexts.set(matchId, { ...context, match: next });
    },
    async listMatchesForUser(userId, limit) {
      return [...contexts.values()].filter((context) => context.want.userId === userId).slice(0, limit);
    },
    async getTasteProfile(userId) { return profiles.get(userId); },
    async upsertTasteProfile(profile) { profiles.set(profile.userId, profile); },
    async insertWantBundle() { /* no-op — project tests use the sql path */ },
    async findWantBundle() { return undefined; },
    async listWantBundlesForUser() { return []; },
    async updateWantBundle() { undefined; },
    async listWantsForBundle() { return []; },
    async listMatchesForBundle() { return []; },
    async getUserListingState(userId, listingId) { return listingStates.get(stateKey(userId, listingId)); },
    async upsertUserListingState(row) { listingStates.set(stateKey(row.userId, row.listingId), { ...row }); },
    async listUserListingStatesForUser(userId, limit) {
      return [...listingStates.values()].filter((row) => row.userId === userId).slice(0, limit);
    }
  };
  return { repository, wants, matches, contexts, profiles, listingStates };
}


describe("listing embedding content hashes", () => {
  it("is stable across attribute key ordering so unchanged listings are not re-embedded", () => {
    const left = listingContentHash({ title: "Oak bookshelf", description: "Solid", category: "furniture", attributesJson: { width: 30, color: "oak" } });
    const right = listingContentHash({ title: "Oak bookshelf", description: "Solid", category: "furniture", attributesJson: { color: "oak", width: 30 } });
    expect(left).toBe(right);
  });
});

describe("demand worth explanations", () => {
  it("emits fit, distance, value, deal margin, and a one-sentence explanation", () => {
    const result = assessWorth({
      want: { ...want(), minValueCents: 12_000, latitude: 37.7749, longitude: -122.4194, radiusKm: 10 },
      listing: { ...listing(), fairValueLowCents: 10_000, fairValueHighCents: 14_000 },
      semanticSimilarity: 0.91,
      distanceMeters: 2_253
    });
    expect(result).toBeTruthy();
    expect(result?.explanation).toBe("Matches your “bookshelf” want (0.92 fit), 1.4 mi away, ~$120 comp value, free.");
    expect(result?.components).toMatchObject({
      scoringMode: "semantic",
      semanticSimilarity: 0.91,
      distanceMeters: 2_253,
      compValueCents: 12_000,
      dealMarginCents: 12_000,
      strictnessThreshold: 0.55
    });
  });

  it("differentiates high-value free gems from low-value free items via log-scaled valueScore", () => {
    const cheap = assessWorth({
      want: want({ query: "chair" }),
      listing: { ...listing({ title: "Plastic chair", description: "Basic chair" }), fairValueLowCents: 800, fairValueHighCents: 1_200 },
      semanticSimilarity: 0.8
    });
    const gem = assessWorth({
      want: want({ query: "chair" }),
      listing: { ...listing({ title: "Walnut chair", description: "Solid walnut chair" }), fairValueLowCents: 45_000, fairValueHighCents: 55_000 },
      semanticSimilarity: 0.8
    });
    expect(cheap).toBeTruthy();
    expect(gem).toBeTruthy();
    expect(gem!.valueScore).toBeGreaterThan(cheap!.valueScore);
    expect(gem!.score).toBeGreaterThan(cheap!.score);
  });

  it("blends exact lexical matches upward without penalizing pure semantic synonyms", () => {
    const synonym = assessWorth({
      want: want({ query: "couch" }),
      listing: listing({ title: "Mid-century sofa", description: "Clean velvet three-seater" }),
      semanticSimilarity: 0.82
    });
    const exact = assessWorth({
      want: want({ query: "Eames chair" }),
      listing: listing({ title: "Eames chair", description: "Authentic lounge chair" }),
      semanticSimilarity: 0.82
    });
    expect(synonym?.fitScore).toBe(0.82);
    expect(exact?.fitScore).toBeGreaterThan(0.82);
  });

  it("suppresses listings below the want minimum intrinsic value", () => {
    const result = assessWorth({
      want: { ...want(), minValueCents: 15_000 },
      listing: { ...listing(), fairValueLowCents: 10_000, fairValueHighCents: 12_000 },
      semanticSimilarity: 0.95
    });
    expect(result).toBeUndefined();
  });

  it("lets versioned policy strictness gate a marginal match", () => {
    const result = assessWorth({
      want: { ...want({ query: "very rare object" }), strictnessTier: "chill" },
      listing: { ...listing(), title: "ordinary object", description: "object" },
      policyThreshold: 0.99
    });
    expect(result).toBeUndefined();
  });
});

describe("demand geo eligibility", () => {
  it("includes in-radius physical listings and excludes out-of-radius physical listings", () => {
    const origin = { latitude: 37.7749, longitude: -122.4194, radiusKm: 2 };
    const near = listing({ latitude: 37.7755, longitude: -122.4185 });
    const far = listing({ latitude: 37.8044, longitude: -122.2711 });
    expect(haversineMeters(37.7749, -122.4194, 37.7755, -122.4185)).toBeLessThan(2_000);
    expect(geoEligible(origin, near)).toBe(true);
    expect(geoEligible(origin, far)).toBe(false);
  });

  it("does not geo-restrict wants without a location or digital listings", () => {
    const far = listing({ latitude: 40.7128, longitude: -74.006 });
    expect(geoEligible({}, far)).toBe(true);
    expect(geoEligible({ latitude: 37.7749, longitude: -122.4194, radiusKm: 1 }, listing({ ...far, attributesJson: { kind: "digital" } }))).toBe(true);
  });
});

describe("DemandService deterministic fallback and dedupe", () => {
  it("keeps working with keyword_fallback when embeddings are unavailable", async () => {
    const item = listing();
    const { repository, matches } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    expect((declared as Want & { embedding?: number[] }).embedding).toBeUndefined();
    const created = await service.matchWantAgainstActiveListings(declared);
    expect(created).toHaveLength(1);
    expect(created[0]?.worthExplanation).toContain("fit");
    expect((created[0] as Match & { worthComponentsJson: Record<string, unknown> }).worthComponentsJson).toMatchObject({
      scoringMode: "keyword_fallback",
      semanticSimilarity: null
    });
    expect(matches.size).toBe(1);
  });

  it("gateway failure is a graceful no-embedding result, never a thrown error", async () => {
    const port = createGatewayEmbeddingPort({ DEMAND_EMBEDDING_MODEL: "bogus/definitely-not-a-real-model" });
    await expect(port.embedText("bookshelf")).resolves.toBeUndefined();
  });

  it("generates deterministic want embeddings when a port is available", async () => {
    const { repository } = memoryRepository([]);
    const service = new DemandService(repository, { embeddingPort: createDeterministicEmbeddingPort() });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    expect((declared as Want & { embedding?: number[] }).embedding).toHaveLength(1536);
  });

  it("creates at most one fallback match per want per cluster and prefers first_party on a tie", async () => {
    const clusterId = "clu_duplicate";
    const scraped = listing({ id: "lst_scraped" as Listing["id"], clusterId: clusterId as Listing["clusterId"], sourceId: "src_craigslist" });
    const firstParty = listing({ id: "lst_first_party" as Listing["id"], clusterId: clusterId as Listing["clusterId"], sourceId: "src_first_party" });
    const { repository, matches } = memoryRepository([scraped, firstParty]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const created = await service.matchWantAgainstActiveListings(declared);
    expect(created).toHaveLength(1);
    expect(created[0]?.listingId).toBe("lst_first_party");
    expect(matches.size).toBe(1);
  });

  it("ranks first_party ahead of scraped when fit is tied across clusters", async () => {
    const scraped = listing({ id: "lst_scraped" as Listing["id"], sourceId: "src_craigslist" });
    const firstParty = listing({ id: "lst_first_party" as Listing["id"], sourceId: "src_first_party" });
    const { repository } = memoryRepository([scraped, firstParty]);
    const service = new DemandService(repository, { embeddingPort: null });
    const results = await service.searchJudgedSupply("usr_test", { query: "bookshelf", category: "furniture", limit: 2 });
    expect(results.map((result) => result.listingId)).toEqual(["lst_first_party", "lst_scraped"]);
  });

  it("enforces lifecycle transitions through ALERTED and CLAIM_PENDING", async () => {
    const item = listing();
    const { repository, matches } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const [created] = await service.matchWantAgainstActiveListings(declared);
    expect(created).toBeTruthy();
    await service.markMatchAlerted(created!.id);
    expect(matches.get(created!.id)?.status).toBe("ALERTED");
    await service.markMatchClaimPending(created!.id);
    expect(matches.get(created!.id)?.status).toBe("CLAIM_PENDING");
    await expect(service.passMatch("usr_test", created!.id)).rejects.toThrow("Invalid match status transition");
  });
});

describe("taste ledger writes", () => {
  it("folds pile taps into tag weights idempotently via the cursor", async () => {
    const item = listing({ attributesJson: { attrs: { itemType: "furniture.storage", material: "solid_wood", eraStyle: "mid_century" } } });
    const { repository, profiles } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const first = await service.flushTasteSignals("usr_test", [{ listingId: item.id as string, ts: 1000 }]);
    expect(first.accepted).toBe(1);
    const profile = profiles.get("usr_test")!;
    expect(profile.tagWeightsJson["era_style:mid_century"]?.pos).toBe(1);
    expect(profile.tagWeightsJson["material:solid_wood"]?.pos).toBe(1);
    const replay = await service.flushTasteSignals("usr_test", [{ listingId: item.id as string, ts: 1000 }]);
    expect(replay.skipped).toBe(1);
    expect(profiles.get("usr_test")!.tagWeightsJson["era_style:mid_century"]?.pos).toBe(1);
  });

  it("threads reason through passMatch into the ledger — style hits style tags only", async () => {
    const item = listing({ attributesJson: { attrs: { itemType: "furniture.storage", eraStyle: "mid_century" } } });
    const { repository, profiles } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf" });
    const [created] = await service.matchWantAgainstActiveListings(declared);
    expect(created).toBeTruthy();
    await service.passMatch("usr_test", created!.id, "not_my_style");
    const profile = profiles.get("usr_test")!;
    expect(profile.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3);
    expect(profile.tagWeightsJson["canonical_category:furniture"]?.neg ?? 0).toBe(0);
  });

  it("seeds want-declared affinity on the taxonomy tag", async () => {
    const { repository, profiles } = memoryRepository([]);
    const service = new DemandService(repository, { embeddingPort: null });
    await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    expect(profiles.get("usr_test")?.tagWeightsJson["canonical_category:furniture"]?.pos).toBe(2);
  });
});

describe("fulfillment facet scoring", () => {
  const truckListing = (overrides: Partial<Listing> = {}) => listing({
    attributesJson: { attrs: { sizeClass: "truck_required" } },
    ...overrides
  });

  it("filters listings whose catalog facets violate declared user physics", async () => {
    const { repository, profiles, matches } = memoryRepository([truckListing()]);
    await repository.upsertTasteProfile({
      userId: "usr_test",
      physicsJson: { vehicle: "walk" },
      tagWeightsJson: {},
      constitutionJson: {},
      signalsJson: [],
      updatedSignalCursor: null,
      updatedAt: new Date().toISOString()
    });
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const created = await service.matchWantAgainstActiveListings(declared);
    expect(created).toHaveLength(0);
    expect(matches.size).toBe(0);
    expect(profiles.size).toBe(1);
  });

  it("admits feasible listings and records fulfillment audit fields in worth components", async () => {
    const easy = listing({ attributesJson: { attrs: { sizeClass: "hand_carry", stairs: "none" } } });
    const { repository } = memoryRepository([easy]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const created = await service.matchWantAgainstActiveListings(declared);
    expect(created).toHaveLength(1);
    expect((created[0] as Match & { worthComponentsJson: Record<string, unknown> }).worthComponentsJson).toMatchObject({
      fulfillmentFeasible: true,
      fulfillmentEffort: expect.any(Number)
    });
  });

  it("effort penalty lowers score vs an identical listing without facets", async () => {
    const bare = listing({ attributesJson: {} });
    const { repository: r1 } = memoryRepository([bare]);
    const s1 = new DemandService(r1, { embeddingPort: null });
    const w1 = await s1.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const m1 = await s1.matchWantAgainstActiveListings(w1);

    const hard = listing({ attributesJson: { attrs: { sizeClass: "truck_required", carryCrew: "two_person", stairs: "up" } } });
    const { repository: r2, profiles } = memoryRepository([hard]);
    await r2.upsertTasteProfile({
      userId: "usr_test",
      physicsJson: { vehicle: "truck", carryCrew: "partner", stairsTolerance: "any" },
      tagWeightsJson: {},
      constitutionJson: {},
      signalsJson: [],
      updatedSignalCursor: null,
      updatedAt: new Date().toISOString()
    });
    const s2 = new DemandService(r2, { embeddingPort: null });
    const w2 = await s2.declareWant("usr_test", { query: "bookshelf", category: "furniture" });
    const m2 = await s2.matchWantAgainstActiveListings(w2);
    expect(m1).toHaveLength(1);
    expect(m2).toHaveLength(1);
    expect(m2[0]!.score).toBeLessThan(m1[0]!.score);
    expect(profiles.size).toBe(1);
  });
});

describe("ledger-affinity shadow ranking", () => {
  it("positive tag affinity lifts rankScore without changing admission score", async () => {
    const midCentury = listing({ title: "Mid century cabinet", attributesJson: { attrs: { itemType: "cabinet", eraStyle: "mid_century", material: "solid_wood", sizeClass: "car_fit" } } });
    const plain = listing({ title: "Storage cabinet", attributesJson: { attrs: { itemType: "cabinet", material: "solid_wood", sizeClass: "car_fit" } } });
    const { repository } = memoryRepository([midCentury, plain]);
    await repository.upsertTasteProfile({
      userId: "usr_test",
      physicsJson: {},
      tagWeightsJson: {
        "era_style:mid_century": { pos: 8, neg: 0, lastSeenAt: "2026-01-01T00:00:00.000Z", exemplarListingIds: [] }
      },
      constitutionJson: {},
      signalsJson: [],
      updatedSignalCursor: null,
      updatedAt: new Date().toISOString()
    });
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "cabinet", category: "furniture" });
    const created = await service.matchWantAgainstActiveListings(declared);
    // Both admitted — affinity is a reorder term, never an admission lever.
    expect(created).toHaveLength(2);
    const scores = created.map((match) => match.score);
    expect(scores[0]).toBeGreaterThanOrEqual(scores[1]!);
    const boosted = created.find((match) => (match as Match & { worthComponentsJson: Record<string, unknown> }).worthComponentsJson["ledgerAffinity"] !== undefined);
    expect(boosted).toBeDefined();
    const components = (boosted as Match & { worthComponentsJson: Record<string, unknown> }).worthComponentsJson;
    expect(components["ledgerAffinity"]).toBeGreaterThan(0);
    expect((components["rankScore"] as number)).toBeGreaterThan(boosted!.score);
    // admission truth stays on base score
    expect(boosted!.score).toBeLessThanOrEqual(1);
  });

  it("no profile / no tags → no affinity fields recorded", async () => {
    const item = listing({ title: "Storage cabinet", attributesJson: { attrs: { itemType: "cabinet", sizeClass: "car_fit" } } });
    const { repository } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const declared = await service.declareWant("usr_test", { query: "cabinet", category: "furniture" });
    const created = await service.matchWantAgainstActiveListings(declared);
    expect(created).toHaveLength(1);
    const components = (created[0] as Match & { worthComponentsJson: Record<string, unknown> }).worthComponentsJson;
    expect(components["ledgerAffinity"]).toBeUndefined();
  });
});

describe("feed interactions (plan 21 Slice 2)", () => {
  const ATTRS = { attrs: { itemType: "furniture.storage", material: "solid_wood", eraStyle: "mid_century" } };

  it("seen batches accumulate exposure milestones without folding taste", async () => {
    const item = listing({ attributesJson: ATTRS });
    const { repository, listingStates } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    await service.recordFeedSeen("usr_test", [
      { listingId: item.id, seenMs: 800, servedPosition: 3, lens: "fresh", ranker: "feed-v0" },
      { listingId: item.id, seenMs: 400 }
    ]);
    const row = listingStates.get(`usr_test:${item.id}`);
    expect(row?.seenCount).toBe(2);
    expect(row?.seenMs).toBe(1200);
    expect(row?.lastServedPosition).toBe(3);
    const profile = await service.getTasteProfile("usr_test");
    expect((profile?.signalsJson ?? []).filter((s) => s.kind === "feed_interaction")).toHaveLength(0);
  });

  it("interactions fold once per milestone and return appliedFolds receipts", async () => {
    const item = listing({ attributesJson: ATTRS });
    const { repository, listingStates } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const first = await service.recordFeedInteraction("usr_test", { kind: "open", listingId: item.id });
    expect(first.appliedFolds.length).toBeGreaterThan(0);
    expect(listingStates.get(`usr_test:${item.id}`)?.openedAt).not.toBeNull();
    // repeated open on the same milestone folds nothing — receipts stay honest
    const second = await service.recordFeedInteraction("usr_test", { kind: "open", listingId: item.id });
    expect(second.appliedFolds).toEqual([]);
    const profile = await service.getTasteProfile("usr_test");
    expect(profile?.tagWeightsJson["era_style:mid_century"]?.pos).toBe(2);
  });

  it("lacks_context writes declared facts via the contextTag chip — never style tags", async () => {
    const item = listing({ attributesJson: ATTRS });
    const { repository, listingStates } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const { appliedFolds } = await service.recordFeedInteraction("usr_test", {
      kind: "pass", listingId: item.id, reason: "lacks_context", contextTag: "fireplace"
    });
    expect(appliedFolds[0]?.key).toBe("physics.lacks:fireplace");
    const profile = await service.getTasteProfile("usr_test");
    expect(profile?.physicsJson.lacks).toMatchObject({ fireplace: expect.any(String) });
    expect(profile?.tagWeightsJson["era_style:mid_century"]).toBeUndefined();
    expect(listingStates.get(`usr_test:${item.id}`)?.passReason).toBe("lacks_context");
  });

  it("a silent pass records the milestone but folds nothing", async () => {
    const item = listing({ attributesJson: ATTRS });
    const { repository, listingStates } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    const { appliedFolds } = await service.recordFeedInteraction("usr_test", { kind: "pass", listingId: item.id });
    expect(appliedFolds).toEqual([]);
    expect(listingStates.get(`usr_test:${item.id}`)?.passedAt).not.toBeNull();
    const profile = await service.getTasteProfile("usr_test");
    expect(profile?.tagWeightsJson["era_style:mid_century"]).toBeUndefined();
  });

  it("undo reverses the last interaction's write and clears its milestone", async () => {
    const item = listing({ attributesJson: ATTRS });
    const { repository, listingStates } = memoryRepository([item]);
    const service = new DemandService(repository, { embeddingPort: null });
    await service.recordFeedInteraction("usr_test", { kind: "pass", listingId: item.id, reason: "not_my_style" });
    const profileBefore = await service.getTasteProfile("usr_test");
    expect(profileBefore?.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3);
    const { appliedFolds } = await service.undoFeedInteraction("usr_test", item.id);
    expect(appliedFolds.length).toBeGreaterThan(0);
    const profile = await service.getTasteProfile("usr_test");
    expect(profile?.tagWeightsJson["era_style:mid_century"]?.neg).toBe(0);
    expect(listingStates.get(`usr_test:${item.id}`)?.passedAt).toBeNull();
    // second undo is an honest no-op
    expect((await service.undoFeedInteraction("usr_test", item.id)).appliedFolds).toEqual([]);
  });
});
