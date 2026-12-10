import { createHash, randomUUID } from "node:crypto";
import { MandateSchema, SupplyDesireProfileSchema, type CreateProjectInput, type Listing, type Match, type ProjectConstraints, type UpdateProjectInput, type Want, type WantBundle } from "@hoardr/contracts";
import { desireEmbeddingText } from "../judge/desire-sweep.js";
import { createGatewayEmbeddingPort, embeddingTextForListing, embeddingTextForWant } from "../../read-models/demand-embeddings.js";
import {
  getListingEmbeddingState,
  insertMatchClusterDeduped,
  listingContentHash,
  readMatchMetadata,
  readWantMatchingMetadata,
  listingAttrsForListings,
  searchMatchCandidates,
  sweepStaleMatches,
  updateWantMatchingMetadata,
  upsertListingEmbedding,
  type MatchSearchCandidate,
  type MatchSearchWantInput
} from "../../read-models/match-search.js";
import {
  applyAgentEdit,
  applyFeedInteraction,
  applyFeedUndo,
  applyMatchOutcome,
  applyPileSignal,
  applyWantDeclared,
  countableTags,
  emptyTasteProfile,
  type AppliedFold,
  type FeedDependencyClass,
  type FeedInteractionKind,
  type FeedPassReason,
  type MatchOutcomeKind,
  type PassReason,
  type PileSignalInput,
  type TasteProfileDocument,
  type TasteSignal,
  type TasteTagWeight
} from "./taste-ledger.js";
import { sqlExecutorFromRepository, type SqlExecutor } from "../../read-models/sql-executor.js";
import { createSelfAndGiverFulfillmentPort, type FulfillmentPort, type FulfillmentRequest } from "../../ports/fulfillment.js";
import type { EmbeddingPort } from "./embedding.js";
import {
  assessWorth,
  geoEligible,
  haversineMeters,
  listingIsDigital,
  listingIsFirstParty,
  type WorthAssessment
} from "./worth.js";

export type WantKind = "physical" | "digital" | "any";

export type DeclareWantServiceInput = {
  query: string;
  category?: string | undefined;
  strictnessTier?: Want["strictnessTier"] | undefined;
  maxPriceCents?: number | undefined;
  minValueCents?: number | undefined;
  kind?: WantKind | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm?: number | undefined;
  mandateJson?: Record<string, unknown> | undefined;
  bundleId?: string | undefined;
};

export type DemandWantDetails = {
  minValueCents?: number;
  kind?: WantKind;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  embedding?: number[];
};

export type DemandMatchDetails = {
  clusterId?: string;
  dealMarginCents?: number;
  worthComponentsJson?: Record<string, unknown>;
  alertedAt?: string;
};

export type MatchWithContext = {
  match: Match;
  want: Want;
  listing: Listing;
};

export type TasteProfileRow = {
  userId: string;
  physicsJson: Record<string, unknown>;
  tagWeightsJson: Record<string, TasteTagWeight>;
  constitutionJson: Record<string, unknown>;
  signalsJson: TasteSignal[];
  updatedSignalCursor: string | null;
  updatedAt: string;
};

/**
 * One `user_listing_state` row — the feed's sensor record (plan 21 §3).
 * Milestones are cumulative; a derived state may exist but this row is the
 * source of truth. Scores never persist.
 */
export type UserListingStateRow = {
  userId: string;
  listingId: string;
  firstSeenAt: string;
  lastSeenAt: string;
  seenCount: number;
  seenMs: number;
  openedAt: string | null;
  savedAt: string | null;
  unsavedAt: string | null;
  passedAt: string | null;
  passReason: FeedPassReason | null;
  claimedAt: string | null;
  suppressedAt: string | null;
  suppressedReason: string | null;
  lastServedAt: string | null;
  lastServedPosition: number | null;
  lastServedLens: "fresh" | "for_you" | null;
  lastServedRanker: string | null;
  wildcardImpressions: number;
  wildcardTaps: number;
};

export type FeedSeenEvent = {
  listingId: string;
  /** viewport dwell for this impression (ms) */
  seenMs?: number | undefined;
  servedPosition?: number | undefined;
  lens?: "fresh" | "for_you" | undefined;
  ranker?: string | undefined;
  wildcard?: boolean | undefined;
  ts?: number | undefined;
};

export type DemandRepository = {
  insertWant(want: Want): Promise<void>;
  findWant(id: string): Promise<Want | undefined>;
  listWantsForUser(userId: string): Promise<Want[]>;
  listActiveWants(): Promise<Want[]>;
  listActiveListings(limit: number): Promise<Listing[]>;
  insertMatchIgnore(match: Match): Promise<boolean>;
  findMatch(id: string): Promise<MatchWithContext | undefined>;
  updateWantStatus(wantId: string, status: Want["status"], updatedAt: string): Promise<void>;
  updateMatchStatus(matchId: string, status: Match["status"], updatedAt: string, input?: { alertedAt?: string }): Promise<void>;
  listMatchesForUser(userId: string, limit: number): Promise<MatchWithContext[]>;
  getTasteProfile(userId: string): Promise<TasteProfileRow | undefined>;
  upsertTasteProfile(profile: TasteProfileRow): Promise<void>;
  insertWantBundle(bundle: WantBundle): Promise<void>;
  findWantBundle(id: string): Promise<WantBundle | undefined>;
  listWantBundlesForUser(userId: string): Promise<WantBundle[]>;
  updateWantBundle(id: string, patch: Partial<Omit<WantBundle, "id" | "userId" | "createdAt">>): Promise<void>;
  listWantsForBundle(bundleId: string): Promise<Want[]>;
  /** Match rows for wants inside one bundle, with listing context — the
   * project workspace's Picks surface. */
  listMatchesForBundle(bundleId: string, limit: number): Promise<MatchWithContext[]>;
  /** The feed sensor row for one user×listing — undefined until first seen. */
  getUserListingState(userId: string, listingId: string): Promise<UserListingStateRow | undefined>;
  /** Full-row upsert — the service merges milestones read-modify-write. */
  upsertUserListingState(row: UserListingStateRow): Promise<void>;
  /** Feed-side hydration (Slice 3): the user's recent state rows. */
  listUserListingStatesForUser(userId: string, limit: number): Promise<UserListingStateRow[]>;
};

export type DemandServiceOptions = {
  /** Pass null to force the deterministic keyword fallback (useful in tests). */
  embeddingPort?: EmbeddingPort | null | undefined;
  /** Pass null to disable fulfillment feasibility/effort scoring. */
  fulfillmentPort?: FulfillmentPort | null | undefined;
};

export type SearchJudgedSupplyInput = {
  query: string;
  category?: string | undefined;
  strictnessTier?: Want["strictnessTier"] | undefined;
  maxPriceCents?: number | undefined;
  minValueCents?: number | undefined;
  kind?: WantKind | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm?: number | undefined;
  limit?: number | undefined;
};

export type JudgedSupplySearchResult = {
  listingId: string;
  clusterId: string;
  sourceKind: string;
  firstParty: boolean;
  title: string;
  description: string;
  category: string | null;
  askPriceCents: number;
  neighborhood: string | null;
  distanceMeters: number | null;
  score: number;
  fitScore: number;
  dealMarginCents: number;
  worthExplanation: string;
  worthComponentsJson: Record<string, unknown>;
};

type RankedCandidate = {
  candidate: MatchSearchCandidate;
  assessment: WorthAssessment;
  /** baseScore + α·ledgerAffinity — ordering only; admission stays on assessment.score */
  rankScore: number;
};

/** Plan 18 §6 — ledger affinity coefficient for shadow ranking (rankScore = baseScore + α·affinity). */
const LEDGER_AFFINITY_ALPHA = 0.08;

/** Bounded [-1,1] mean net weight across a listing's enumerable tags. */
function ledgerAffinityFor(tags: string[], tagWeights: Record<string, TasteTagWeight>): number {
  if (tags.length === 0) return 0;
  let sum = 0;
  for (const tag of tags) {
    const weight = tagWeights[tag];
    if (!weight) continue;
    sum += Math.max(-10, Math.min(10, weight.pos - weight.neg)) / 10;
  }
  return Math.max(-1, Math.min(1, sum / tags.length));
}

const TERMINAL_MATCH_STATUSES = new Set<Match["status"]>(["PASSED", "EXPIRED", "DROPPED_STALE"]);
const ALLOWED_MATCH_TRANSITIONS: Record<Match["status"], ReadonlySet<Match["status"]>> = {
  CANDIDATE: new Set(["REVALIDATING", "ALERTED", "PASSED", "CLAIM_PENDING", "EXPIRED", "DROPPED_STALE"]),
  REVALIDATING: new Set(["CANDIDATE", "ALERTED", "PASSED", "CLAIM_PENDING", "EXPIRED", "DROPPED_STALE"]),
  ALERTED: new Set(["PASSED", "CLAIM_PENDING", "EXPIRED", "DROPPED_STALE"]),
  CLAIM_PENDING: new Set(["EXPIRED", "DROPPED_STALE"]),
  PASSED: new Set(),
  EXPIRED: new Set(),
  DROPPED_STALE: new Set()
};

function parseVector(value: number[] | string | null | undefined): number[] | undefined {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || value.length < 2) return undefined;
  const parsed = value.slice(1, -1).split(",").map((part) => Number.parseFloat(part)).filter((part) => Number.isFinite(part));
  return parsed.length > 0 ? parsed : undefined;
}

function compactUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** Map catalog `attrs` to FulfillmentPort listingPhysicals — enum-validated, unknowns dropped.
 * `stairs`, `disassembles`, `fragility`, `loadingAccess`, `handoffSetting`, `environmentExposure`,
 * `setupAndHiddenCost` and `takeAllRequired` are dormant open-vocabulary facets: no current
 * producer emits them. They are producer-pass-owned future vocabulary (TASTE_MATCH_ENGINE §8) —
 * the mapping stays wired so the channel activates the moment the producer lands. */
export function fulfillmentPhysicalsFromAttrs(attrs: Record<string, unknown>): FulfillmentRequest["listingPhysicals"] {
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    const value = attrs[key];
    return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : undefined;
  };
  const sizeClass = pick("sizeClass", ["hand_carry", "car_fit", "truck_required", "unknown"]);
  const weightClass = pick("weightClass", ["under_10kg_light", "10_25kg_medium", "25_60kg_heavy", "over_60kg_very_heavy", "unknown"]);
  const rawDimensions = attrs.dimensionsCm;
  const dimensionsCm = rawDimensions && typeof rawDimensions === "object" && !Array.isArray(rawDimensions)
    ? Object.fromEntries(Object.entries(rawDimensions as Record<string, unknown>).filter(([, value]) => typeof value === "number")) as { widthCm?: number; depthCm?: number; heightCm?: number }
    : undefined;
  const carryCrew = pick("carryCrew", ["one_person", "two_person", "crew_or_movers", "unknown"]);
  const stairs = pick("stairs", ["none", "up", "down", "up_and_down", "elevator_available", "unknown"]);
  const cleanability = pick("cleanability", ["hard_to_sanitize", "spot_or_steam_clean", "machine_washable", "wipe_or_dishwasher", "unknown"]);
  const renovationEffort = pick("renovationEffort", ["zero_work", "light_prep", "cosmetic_refresh", "functional_repair", "heavy_restoration_or_salvage", "unknown"]);
  const disassembles = pick("disassembles", ["already_disassembled", "yes_easy", "no_rigid", "unknown"]);
  const fragility = pick("fragility", ["rugged", "standard", "fragile_glass_ceramic", "unknown"]);
  const loadingAccess = pick("loadingAccess", ["driveway_or_garage", "loading_dock_or_elevator", "street_parking", "narrow_access", "unknown"]);
  const handoffSetting = pick("handoffSetting", ["curb_fcfs", "porch_held_contactless", "driveway_or_garage", "inside_home_entry", "public_meetup", "unknown"]);
  const environmentExposure = pick("environmentExposure", ["pet_smoke_free_stated", "unknown", "pets_present", "smoke_or_odor", "outdoor_or_damp_stored"]);
  return {
    ...(sizeClass ? { sizeClass } : {}),
    ...(weightClass ? { weightClass } : {}),
    ...(dimensionsCm && Object.keys(dimensionsCm).length > 0 ? { dimensionsCm } : {}),
    ...(carryCrew ? { carryCrew } : {}),
    ...(stairs ? { stairs } : {}),
    ...(cleanability ? { cleanability } : {}),
    ...(renovationEffort ? { renovationEffort } : {}),
    ...(disassembles ? { disassembles } : {}),
    ...(fragility ? { fragility } : {}),
    ...(loadingAccess ? { loadingAccess } : {}),
    ...(handoffSetting ? { handoffSetting } : {}),
    ...(environmentExposure ? { environmentExposure } : {}),
    ...(typeof attrs.takeAllRequired === "boolean" ? { takeAllRequired: attrs.takeAllRequired } : {})
  };
}

function listingTextInput(listing: {
  title: string;
  description?: string | undefined;
  category?: string | null | undefined;
  neighborhood?: string | null | undefined;
  catalogAttrs?: Record<string, unknown> | null | undefined;
  attributesJson?: Record<string, unknown> | undefined;
}) {
  return {
    title: listing.title,
    ...(listing.description !== undefined ? { description: listing.description } : {}),
    ...(listing.category != null ? { category: listing.category } : {}),
    ...(listing.neighborhood != null ? { neighborhood: listing.neighborhood } : {}),
    ...(listing.catalogAttrs !== undefined ? { catalogAttrs: listing.catalogAttrs } : {})
  };
}

/** Desire-first embeddable content (SERENDIPITY v2 §5): a valid
 * desire_profile replaces the raw ad text — the vector should encode the
 * Curator's object read, not Craigslist boilerplate. The hash keys on the
 * desire text itself, so a re-scored profile re-embeds, and both writers
 * (write-path ensure + read-path ensure) stay consistent — the hash is the
 * arbitration, not the writer. */
function desireEmbedContent(desireProfile: Record<string, unknown> | string | null): { text: string; hash: string } | undefined {
  if (!desireProfile) return undefined;
  let raw: unknown = desireProfile;
  if (typeof desireProfile === "string") {
    try { raw = JSON.parse(desireProfile); } catch { return undefined; }
  }
  const parsed = SupplyDesireProfileSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const text = desireEmbeddingText(parsed.data);
  if (!text) return undefined;
  return { text, hash: createHash("sha256").update(text).digest("hex") };
}

export class DemandService {
  private readonly embeddingPort: EmbeddingPort | undefined;
  private readonly fulfillmentPort: FulfillmentPort | undefined;

  constructor(
    private readonly repository: DemandRepository,
    options: DemandServiceOptions = {}
  ) {
    this.embeddingPort = options.embeddingPort === null
      ? undefined
      : options.embeddingPort ?? createGatewayEmbeddingPort();
    this.fulfillmentPort = options.fulfillmentPort === null
      ? undefined
      : options.fulfillmentPort ?? createSelfAndGiverFulfillmentPort();
  }

  private sql(): SqlExecutor | undefined {
    return sqlExecutorFromRepository(this.repository);
  }

  private async embedText(text: string): Promise<number[] | undefined> {
    if (!this.embeddingPort) return undefined;
    try {
      const embedding = await this.embeddingPort.embedText(text);
      return embedding && embedding.length > 0 ? embedding : undefined;
    } catch {
      return undefined;
    }
  }

  async declareWant(userId: string, input: DeclareWantServiceInput): Promise<Want> {
    const now = new Date().toISOString();
    const mandateJson = MandateSchema.parse(input.mandateJson ?? {});
    const embedding = await this.embedText(embeddingTextForWant(input));
    const details = compactUndefined({
      minValueCents: input.minValueCents ?? 0,
      kind: input.kind ?? "any",
      latitude: input.latitude,
      longitude: input.longitude,
      radiusKm: input.radiusKm ?? 25,
      embedding
    });
    const want: Want = {
      id: `wnt_${randomUUID()}`,
      userId,
      query: input.query.trim(),
      ...(input.category?.trim() ? { category: input.category.trim() } : {}),
      status: "ACTIVE",
      strictnessTier: input.strictnessTier ?? "picky",
      maxPriceCents: input.maxPriceCents ?? 0,
      mandateJson,
      createdAt: now,
      updatedAt: now,
      ...(input.bundleId ? { bundleId: input.bundleId } : {}),
      ...details
    } as unknown as Want;
    await this.repository.insertWant(want);
    await this.foldWantDeclared(want, now).catch(() => { });
    const sql = this.sql();
    if (sql) {
      await updateWantMatchingMetadata(sql, {
        wantId: want.id,
        kind: input.kind ?? "any",
        minValueCents: input.minValueCents ?? 0,
        ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
        ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
        radiusKm: input.radiusKm ?? 25,
        ...(embedding ? { embedding } : {}),
        updatedAt: now
      });
    }
    return want;
  }

  private async hydrateWant(want: Want): Promise<Want & DemandWantDetails> {
    const existing = want as Want & DemandWantDetails;
    const sql = this.sql();
    if (!sql) return existing;
    let metadata;
    try {
      metadata = await readWantMatchingMetadata(sql, want.id);
    } catch {
      return existing;
    }
    if (!metadata) return existing;
    let embedding = existing.embedding ?? parseVector(metadata.embedding);
    if (!embedding) {
      embedding = await this.embedText(embeddingTextForWant(want));
      if (embedding) {
        await updateWantMatchingMetadata(sql, {
          wantId: want.id,
          kind: metadata.kind,
          minValueCents: metadata.minValueCents,
          ...(metadata.latitude !== null ? { latitude: metadata.latitude } : {}),
          ...(metadata.longitude !== null ? { longitude: metadata.longitude } : {}),
          radiusKm: metadata.radiusKm ?? 25,
          embedding,
          updatedAt: new Date().toISOString()
        });
      }
    }
    return compactUndefined({
      ...want,
      kind: metadata.kind,
      minValueCents: metadata.minValueCents,
      latitude: metadata.latitude ?? undefined,
      longitude: metadata.longitude ?? undefined,
      radiusKm: metadata.radiusKm ?? 25,
      embedding
    }) as Want & DemandWantDetails;
  }

  private async hydrateWants(wants: Want[]): Promise<Want[]> {
    return Promise.all(wants.map(async (want) => {
      const sql = this.sql();
      if (!sql) return want;
      try {
        const metadata = await readWantMatchingMetadata(sql, want.id);
        if (!metadata) return want;
        return compactUndefined({
          ...want,
          kind: metadata.kind,
          minValueCents: metadata.minValueCents,
          latitude: metadata.latitude ?? undefined,
          longitude: metadata.longitude ?? undefined,
          radiusKm: metadata.radiusKm ?? undefined
        }) as Want;
      } catch {
        return want;
      }
    }));
  }

  async listWantsForUser(userId: string): Promise<Want[]> {
    return this.hydrateWants(await this.repository.listWantsForUser(userId));
  }

  private async hydrateMatchContext(context: MatchWithContext): Promise<MatchWithContext> {
    const sql = this.sql();
    if (!sql) return context;
    try {
      const metadata = await readMatchMetadata(sql, context.match.id);
      if (!metadata) return context;
      const match = {
        ...context.match,
        ...(metadata.clusterId ? { clusterId: metadata.clusterId } : {}),
        dealMarginCents: metadata.dealMarginCents,
        worthComponentsJson: metadata.worthComponentsJson,
        ...(metadata.alertedAt ? { alertedAt: metadata.alertedAt } : {})
      } as Match;
      return { ...context, match };
    } catch {
      return context;
    }
  }

  async listMatchesForUser(userId: string, limit = 30): Promise<MatchWithContext[]> {
    const contexts = await this.repository.listMatchesForUser(userId, limit);
    return Promise.all(contexts.map((context) => this.hydrateMatchContext(context)));
  }

  async updateWantStatus(userId: string, wantId: string, status: Want["status"]): Promise<Want> {
    const want = await this.repository.findWant(wantId);
    if (!want || want.userId !== userId) throw new Error("Want not found.");
    const updatedAt = new Date().toISOString();
    await this.repository.updateWantStatus(wantId, status, updatedAt);
    return { ...want, status, updatedAt };
  }

  private async transitionMatch(matchId: string, status: Match["status"], input: { alertedAt?: string } = {}): Promise<void> {
    const context = await this.repository.findMatch(matchId);
    if (!context) throw new Error("Match not found.");
    if (context.match.status !== status) {
      if (TERMINAL_MATCH_STATUSES.has(context.match.status) || !ALLOWED_MATCH_TRANSITIONS[context.match.status].has(status)) {
        throw new Error(`Invalid match status transition ${context.match.status} → ${status}.`);
      }
    }
    await this.repository.updateMatchStatus(matchId, status, new Date().toISOString(), input);
  }

  async passMatch(userId: string, matchId: string, reason?: PassReason): Promise<MatchWithContext> {
    const context = await this.repository.findMatch(matchId);
    if (!context || context.want.userId !== userId) throw new Error("Match not found.");
    const alreadyPassed = context.match.status === "PASSED";
    await this.transitionMatch(matchId, "PASSED");
    if (!alreadyPassed) await this.foldMatchOutcome(userId, matchId, "passed", reason, context.listing);
    return { ...context, match: { ...context.match, status: "PASSED", updatedAt: new Date().toISOString() } };
  }

  async recordMatchOutcome(userId: string, matchId: string, outcome: "passed" | "claimed" | "dropped_stale", reason?: PassReason): Promise<MatchWithContext> {
    const context = await this.repository.findMatch(matchId);
    if (!context || context.want.userId !== userId) throw new Error("Match not found.");
    if (outcome === "passed") return this.passMatch(userId, matchId, reason);
    if (outcome === "claimed") await this.transitionMatch(matchId, "CLAIM_PENDING");
    else await this.transitionMatch(matchId, "DROPPED_STALE");
    const status = outcome === "claimed" ? "CLAIM_PENDING" : "DROPPED_STALE";
    await this.foldMatchOutcome(userId, matchId, outcome, reason, context.listing);
    return { ...context, match: { ...context.match, status, updatedAt: new Date().toISOString() } };
  }

  /**
   * Pile flush — folds the device's anonymous taste log into the Countable
   * Taste Ledger once, idempotently (events at/before updatedSignalCursor
   * are skipped). Tags resolve from the listing's catalog `attrs` (SQL read
   * model) or attributesJson.attrs on the in-memory path.
   */
  async flushTasteSignals(userId: string, events: PileSignalInput[]): Promise<{ accepted: number; skipped: number; tagCount: number }> {
    const document = await this.tasteProfileDocument(userId);
    const sorted = [...events].sort((left, right) => left.ts - right.ts);
    const listingIds = [...new Set(sorted.map((event) => event.listingId).filter((id): id is string => Boolean(id)))];
    const listings = await this.repository.listActiveListings(500);
    const listingsById = new Map(listings.map((listing) => [listing.id as string, listing]));
    const sql = this.sql();
    const attrsMap = sql ? await listingAttrsForListings(sql, listingIds) : new Map<string, Record<string, unknown>>();
    let accepted = 0;
    let skipped = 0;
    for (const event of sorted) {
      const listing = event.listingId ? listingsById.get(event.listingId) : undefined;
      const attrs = event.listingId
        ? (attrsMap.get(event.listingId) ?? (listing?.attributesJson?.["attrs"] as Record<string, unknown> | undefined))
        : undefined;
      const tags = countableTags(attrs);
      if (applyPileSignal(document, event, tags)) accepted += 1;
      else skipped += 1;
    }
    await this.persistTasteProfile(userId, document);
    return { accepted, skipped, tagCount: Object.keys(document.tagWeightsJson).length };
  }

  /* ------------------------------------------------------------------ */
  /* Feed browse interactions — plan 21 Slice 2.                          */
  /* ------------------------------------------------------------------ */

  private emptyListingState(userId: string, listingId: string, at: string): UserListingStateRow {
    return {
      userId, listingId, firstSeenAt: at, lastSeenAt: at, seenCount: 0, seenMs: 0,
      openedAt: null, savedAt: null, unsavedAt: null, passedAt: null, passReason: null,
      claimedAt: null, suppressedAt: null, suppressedReason: null,
      lastServedAt: null, lastServedPosition: null, lastServedLens: null, lastServedRanker: null,
      wildcardImpressions: 0, wildcardTaps: 0
    };
  }

  /**
   * Batch viewability writes — the opportunity denominator, never a taste
   * fold. served* context arrives from the client (it knows position/lens).
   */
  async recordFeedSeen(userId: string, events: FeedSeenEvent[]): Promise<{ recorded: number }> {
    for (const event of events) {
      const at = event.ts ? new Date(event.ts).toISOString() : new Date().toISOString();
      const row = (await this.repository.getUserListingState(userId, event.listingId)) ?? this.emptyListingState(userId, event.listingId, at);
      if (row.firstSeenAt > at) row.firstSeenAt = at;
      if (row.lastSeenAt < at) row.lastSeenAt = at;
      row.seenCount += 1;
      row.seenMs += event.seenMs ?? 0;
      row.lastServedAt = at;
      if (event.servedPosition !== undefined) row.lastServedPosition = event.servedPosition;
      if (event.lens !== undefined) row.lastServedLens = event.lens;
      if (event.ranker !== undefined) row.lastServedRanker = event.ranker;
      if (event.wildcard) row.wildcardImpressions += 1;
      await this.repository.upsertUserListingState(row);
    }
    return { recorded: events.length };
  }

  /**
   * One browse gesture → milestone write + taste-ledger fold. Dedupe on the
   * milestone: the first pass/save/open/claim folds; repeats record nothing
   * (a repeated pass is the same lesson). `steer_more` folds every tap.
   * Returns `appliedFolds` — the server's fold record, rendered verbatim.
   */
  async recordFeedInteraction(userId: string, input: {
    kind: FeedInteractionKind;
    listingId: string;
    reason?: FeedPassReason | undefined;
    /** the item-named context chip tapped ("fireplace") for lacks_context */
    contextTag?: string | undefined;
    wildcard?: boolean | undefined;
  }): Promise<{ appliedFolds: AppliedFold[] }> {
    const at = new Date().toISOString();
    const row = (await this.repository.getUserListingState(userId, input.listingId)) ?? this.emptyListingState(userId, input.listingId, at);
    const milestone = { open: "openedAt", save: "savedAt", unsave: "unsavedAt", pass: "passedAt", claim: "claimedAt" } as const;
    const key = input.kind === "steer_more" ? undefined : milestone[input.kind];
    const alreadyRecorded = key !== undefined && row[key] !== null;

    let folds: AppliedFold[] = [];
    if (!alreadyRecorded) {
      if (key !== undefined) {
        if (input.kind === "open" || input.kind === "save" || input.kind === "unsave" || input.kind === "pass" || input.kind === "claim") {
          (row as Record<string, unknown>)[key] = at;
          if (input.kind === "pass" && input.reason) row.passReason = input.reason;
        }
      }
      if (input.wildcard && input.kind === "open") row.wildcardTaps += 1;

      const sql = this.sql();
      const listing = sql ? undefined : (await this.repository.listActiveListings(500)).find((l) => l.id === input.listingId);
      const attrsMap = sql ? await listingAttrsForListings(sql, [input.listingId]) : new Map<string, Record<string, unknown>>();
      const attrs = attrsMap.get(input.listingId) ?? (listing?.attributesJson?.["attrs"] as Record<string, unknown> | undefined);
      const tags = countableTags(attrs);

      // dependencyClass comes from the verdict's namespace; requires comes
      // from attrs.requires — the Curator-emitted, Jev-verified {tag: prob}
      // map (feed plan 21 §5 item 6). Only verified tags ≥ 0.5 fuel `owns`.
      let dependencyClass: FeedDependencyClass | undefined;
      let contextTags: string[] | undefined;
      const requiresMap = attrs?.["requires"] as Record<string, number> | undefined;
      if (requiresMap && input.kind === "claim") contextTags = Object.keys(requiresMap).filter((tag) => (requiresMap[tag] ?? 0) >= 0.5);
      if (input.kind === "claim" && sql) {
        dependencyClass = (await this.latestDependency(sql, input.listingId))?.dependencyClass;
      }
      if (input.kind === "pass" && input.reason === "lacks_context" && input.contextTag) {
        contextTags = [input.contextTag];
      }

      const document = await this.tasteProfileDocument(userId);
      folds = applyFeedInteraction(document, {
        kind: input.kind,
        listingId: input.listingId,
        tags,
        reason: input.reason,
        contextTags,
        dependencyClass,
        satEligible: claimSatEligible(attrs, dependencyClass),
        at
      });
      if (folds.length > 0 || input.kind === "unsave" || input.kind === "pass") {
        await this.persistTasteProfile(userId, document);
      }
    }
    await this.repository.upsertUserListingState(row);
    return { appliedFolds: folds };
  }

  /**
   * The strip's undo — reverses the listing's most recent un-undone feed
   * interaction and clears the milestone it wrote. Empty receipt when nothing
   * applied (the honest "already forgot").
   */
  async undoFeedInteraction(userId: string, listingId: string): Promise<{ appliedFolds: AppliedFold[] }> {
    const at = new Date().toISOString();
    const document = await this.tasteProfileDocument(userId);
    const target = [...document.signalsJson].reverse().find(
      (s) => s.kind === "feed_interaction" && s.listingId === listingId && s.feed && !s.feed.undone
    );
    if (!target?.feed) return { appliedFolds: [] };
    const folds = applyFeedUndo(document, { listingId, at });
    await this.persistTasteProfile(userId, document);
    const row = await this.repository.getUserListingState(userId, listingId);
    if (row) {
      if (target.feed.kind === "open") row.openedAt = null;
      else if (target.feed.kind === "save") row.savedAt = null;
      else if (target.feed.kind === "unsave") row.unsavedAt = null;
      else if (target.feed.kind === "pass") { row.passedAt = null; row.passReason = null; }
      else if (target.feed.kind === "claim") row.claimedAt = null;
      await this.repository.upsertUserListingState(row);
    }
    return { appliedFolds: folds };
  }

  private async latestDependency(sql: SqlExecutor, listingId: string): Promise<{ dependencyClass?: FeedDependencyClass | undefined } | undefined> {
    const rows = await sql<{ dep: { dependencyClass?: FeedDependencyClass } | string | null }>`
      select structured_attributes_json->'dependency' as dep
      from verdicts where listing_id = ${listingId}
      order by created_at desc limit 1
    `;
    const raw = rows[0]?.dep;
    if (!raw) return undefined;
    const dep = typeof raw === "string" ? JSON.parse(raw) as { dependencyClass?: FeedDependencyClass } : raw;
    return { dependencyClass: dep.dependencyClass };
  }

  private async tasteProfileDocument(userId: string): Promise<TasteProfileDocument> {
    const row = await this.repository.getTasteProfile(userId);
    if (!row) return emptyTasteProfile();
    return {
      physicsJson: row.physicsJson ?? {},
      tagWeightsJson: row.tagWeightsJson ?? {},
      constitutionJson: row.constitutionJson ?? {},
      signalsJson: (row.signalsJson ?? []) as TasteSignal[],
      updatedSignalCursor: row.updatedSignalCursor ?? null
    };
  }

  private async persistTasteProfile(userId: string, document: TasteProfileDocument): Promise<void> {
    await this.repository.upsertTasteProfile({
      userId,
      physicsJson: document.physicsJson,
      tagWeightsJson: document.tagWeightsJson,
      constitutionJson: document.constitutionJson,
      signalsJson: document.signalsJson,
      updatedSignalCursor: document.updatedSignalCursor,
      updatedAt: new Date().toISOString()
    });
  }

  private async tagsForListing(listing: Listing): Promise<string[]> {
    const sql = this.sql();
    if (sql) {
      const attrs = await listingAttrsForListings(sql, [listing.id as string]);
      return countableTags(attrs.get(listing.id as string));
    }
    return countableTags(listing.attributesJson?.["attrs"] as Record<string, unknown> | undefined);
  }

  private async foldMatchOutcome(userId: string, matchId: string, outcome: MatchOutcomeKind, reason: PassReason | undefined, listing: Listing): Promise<void> {
    try {
      const document = await this.tasteProfileDocument(userId);
      const tags = await this.tagsForListing(listing);
      if (applyMatchOutcome(document, { matchId, outcome, reason, listingId: listing.id as string, tags, at: new Date().toISOString() })) {
        await this.persistTasteProfile(userId, document);
      }
    } catch {
      // Taste folding is strictly additive; outcomes never fail on it.
    }
  }

  private async foldWantDeclared(want: Want, at: string): Promise<void> {
    const document = await this.tasteProfileDocument(want.userId);
    applyWantDeclared(document, { ...(want.category ? { category: want.category } : {}), at });
    await this.persistTasteProfile(want.userId, document);
  }

  /** Agent/tool-readable view of the taste ledger — undefined until the profile exists. */
  async getTasteProfile(userId: string): Promise<TasteProfileDocument | undefined> {
    const row = await this.repository.getTasteProfile(userId);
    if (!row) return undefined;
    return this.tasteProfileDocument(userId);
  }

  /**
   * Explicit taste/physics corrections from the agent surface ("I only have a
   * Honda Fit", "no IKEA flatpack") — shallow-merged with `null` deletes and
   * an auditable signal, never buried in chat history.
   */
  async updateTasteProfile(userId: string, input: {
    physics?: Record<string, unknown> | undefined;
    constitution?: Record<string, unknown> | undefined;
    note?: string | undefined;
  }): Promise<TasteProfileDocument> {
    const document = await this.tasteProfileDocument(userId);
    applyAgentEdit(document, { ...input, at: new Date().toISOString() });
    await this.persistTasteProfile(userId, document);
    return document;
  }

  async markMatchClaimPending(matchId: string): Promise<void> {
    await this.transitionMatch(matchId, "CLAIM_PENDING");
  }

  async markMatchAlerted(matchId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.transitionMatch(matchId, "ALERTED", { alertedAt: now });
  }

  private toSearchWant(want: Want & DemandWantDetails): MatchSearchWantInput {
    return {
      id: want.id,
      userId: want.userId,
      query: want.query,
      ...(want.category ? { category: want.category } : {}),
      ...(want.kind ? { kind: want.kind } : {}),
      maxPriceCents: want.maxPriceCents,
      ...(want.minValueCents !== undefined ? { minValueCents: want.minValueCents } : {}),
      ...(want.latitude !== undefined ? { latitude: want.latitude } : {}),
      ...(want.longitude !== undefined ? { longitude: want.longitude } : {}),
      ...(want.radiusKm !== undefined ? { radiusKm: want.radiusKm } : {}),
      ...(want.embedding ? { embedding: want.embedding } : {})
    };
  }

  private async userLedgerFor(want: Want): Promise<{ physics: FulfillmentRequest["userPhysics"]; tagWeights: Record<string, TasteTagWeight> }> {
    const profile = await this.repository.getTasteProfile(want.userId).catch(() => undefined);
    const declared = (profile?.physicsJson ?? {}) as Record<string, unknown>;
    const override = (want.mandateJson as Record<string, unknown> | undefined)?.["physics"] as Record<string, unknown> | undefined;
    const merged = { ...declared, ...override };
    const pick = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
      const value = merged[key];
      return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : undefined;
    };
    const vehicle = pick("vehicle", ["walk", "bike", "compact_car", "suv", "truck"]);
    const carryCrew = pick("carryCrew", ["solo", "partner", "helpers"]);
    const stairsTolerance = pick("stairsTolerance", ["none", "few_flights", "any"]);
    const minCleanability = pick("minCleanability", ["wipe_or_dishwasher", "machine_washable", "spot_or_steam_clean", "any"]);
    const maxRenovationEffort = pick("maxRenovationEffort", ["zero_work", "light_prep", "cosmetic_refresh", "functional_repair", "any"]);
    const allowInsideHomeEntry = typeof merged.allowInsideHomeEntry === "boolean" ? merged.allowInsideHomeEntry : undefined;
    return {
      physics: {
        ...(vehicle ? { vehicle } : {}),
        ...(carryCrew ? { carryCrew } : {}),
        ...(stairsTolerance ? { stairsTolerance } : {}),
        ...(minCleanability ? { minCleanability } : {}),
        ...(maxRenovationEffort ? { maxRenovationEffort } : {}),
        ...(allowInsideHomeEntry !== undefined ? { allowInsideHomeEntry } : {})
      },
      tagWeights: profile?.tagWeightsJson ?? {}
    };
  }

  private async rankCandidates(want: Want & DemandWantDetails, candidates: MatchSearchCandidate[]): Promise<RankedCandidate[]> {
    const port = this.fulfillmentPort;
    const hasFacets = candidates.some((candidate) => candidate.catalogAttrs);
    const { physics: userPhysics, tagWeights } = hasFacets
      ? await this.userLedgerFor(want)
      : { physics: {}, tagWeights: {} };
    const ranked: RankedCandidate[] = [];
    for (const candidate of candidates) {
      let fulfillment;
      if (port && candidate.catalogAttrs) {
        const plan = port.estimateBestPlan({
          listingPhysicals: fulfillmentPhysicalsFromAttrs(candidate.catalogAttrs),
          origin: {
            ...(candidate.latitude !== null ? { lat: candidate.latitude } : {}),
            ...(candidate.longitude !== null ? { lng: candidate.longitude } : {}),
            ...(candidate.neighborhood !== null ? { neighborhood: candidate.neighborhood } : {})
          },
          distanceMeters: candidate.distanceMeters,
          userPhysics
        });
        if (!plan.feasible) continue;
        fulfillment = { feasible: plan.feasible, blockers: plan.blockers, userEffortScore: plan.userEffortScore, totalFeeCents: plan.totalFeeCents, summary: plan.summary };
      }
      const assessment = assessWorth({
        want: {
          query: want.query,
          ...(want.category ? { category: want.category } : {}),
          strictnessTier: want.strictnessTier,
          maxPriceCents: want.maxPriceCents,
          ...(want.minValueCents !== undefined ? { minValueCents: want.minValueCents } : {}),
          ...(want.kind ? { kind: want.kind } : {}),
          ...(want.latitude !== undefined ? { latitude: want.latitude } : {}),
          ...(want.longitude !== undefined ? { longitude: want.longitude } : {}),
          ...(want.radiusKm !== undefined ? { radiusKm: want.radiusKm } : {}),
          mandateJson: want.mandateJson
        },
        listing: {
          title: candidate.title,
          description: candidate.description,
          ...(candidate.category ? { category: candidate.category } : {}),
          ...(candidate.neighborhood ? { neighborhood: candidate.neighborhood } : {}),
          askPriceCents: candidate.askPriceCents,
          attributesJson: candidate.attributesJson,
          ...(candidate.latitude !== null ? { latitude: candidate.latitude } : {}),
          ...(candidate.longitude !== null ? { longitude: candidate.longitude } : {}),
          sourceKind: candidate.sourceKind,
        },
        semanticSimilarity: candidate.semanticSimilarity,
        distanceMeters: candidate.distanceMeters,
        policyThreshold: candidate.policyThreshold,
        ...(fulfillment ? { fulfillment } : {})
      });
      if (assessment) {
        const affinity = ledgerAffinityFor(countableTags(candidate.catalogAttrs), tagWeights);
        const rankScore = Math.round(Math.max(0, Math.min(1, assessment.score + LEDGER_AFFINITY_ALPHA * affinity)) * 1000) / 1000;
        if (affinity !== 0) {
          assessment.components.ledgerAffinity = affinity;
          assessment.components.rankScore = rankScore;
        }
        ranked.push({ candidate, assessment, rankScore });
      }
    }
    return ranked.sort((left, right) =>
      right.rankScore - left.rankScore
      || (right.assessment.fitScore === left.assessment.fitScore ? Number(right.assessment.firstParty) - Number(left.assessment.firstParty) : 0)
      || right.candidate.createdAt.localeCompare(left.candidate.createdAt)
    );
  }

  private async ensureCandidateEmbeddings(sql: SqlExecutor, candidates: MatchSearchCandidate[]): Promise<boolean> {
    if (!this.embeddingPort) return false;
    let changed = false;
    for (const candidate of candidates.slice(0, 25)) {
      const desireContent = desireEmbedContent(candidate.desireProfile);
      const contentHash = desireContent?.hash ?? listingContentHash(candidate);
      if (candidate.embeddingContentHash === contentHash) continue;
      const embedding = await this.embedText(desireContent?.text ?? embeddingTextForListing(listingTextInput(candidate)));
      if (!embedding) continue;
      await upsertListingEmbedding(sql, {
        listingId: candidate.listingId,
        contentHash,
        embedding,
        model: this.embeddingPort.model,
        updatedAt: new Date().toISOString()
      });
      changed = true;
    }
    return changed;
  }

  private async ensureListingEmbedding(sql: SqlExecutor, listing: Listing): Promise<void> {
    if (!this.embeddingPort) return;
    const catalogAttrs = (await listingAttrsForListings(sql, [listing.id as string]).catch(() => new Map())).get(listing.id as string) ?? null;
    const profileRow = await sql<{ desire_profile: Record<string, unknown> | string | null }>`
      select desire_profile from listings where id = ${listing.id} limit 1
    `.then((rows) => rows[0]).catch(() => undefined);
    const desireContent = desireEmbedContent(profileRow?.desire_profile ?? null);
    const contentHash = desireContent?.hash ?? listingContentHash({ ...listing, catalogAttrs });
    try {
      const existing = await getListingEmbeddingState(sql, listing.id);
      if (existing?.contentHash === contentHash && existing.model === this.embeddingPort.model) return;
      const embedding = await this.embedText(desireContent?.text ?? embeddingTextForListing({ ...listingTextInput(listing), catalogAttrs }));
      if (!embedding) return;
      await upsertListingEmbedding(sql, {
        listingId: listing.id,
        contentHash,
        embedding,
        model: this.embeddingPort.model,
        updatedAt: new Date().toISOString()
      });
    } catch {
      // Embeddings are strictly additive; matching continues with keywords.
    }
  }

  private async insertScoredMatches(want: Want, ranked: RankedCandidate[]): Promise<Match[]> {
    const created: Match[] = [];
    const sql = this.sql();
    const seenClusters = new Set<string>();
    for (const { candidate, assessment } of ranked) {
      if (seenClusters.has(candidate.clusterId)) continue;
      seenClusters.add(candidate.clusterId);
      const now = new Date().toISOString();
      const match: Match = {
        id: `mtc_${randomUUID()}`,
        wantId: want.id,
        listingId: candidate.listingId,
        status: "CANDIDATE",
        score: assessment.score,
        worthExplanation: assessment.explanation,
        ...(assessment.distanceMeters !== null ? { distanceMeters: assessment.distanceMeters } : {}),
        createdAt: now,
        updatedAt: now,
        clusterId: candidate.clusterId,
        dealMarginCents: assessment.dealMarginCents,
        worthComponentsJson: assessment.components
      } as unknown as Match;
      const inserted = sql
        ? await insertMatchClusterDeduped(sql, {
          id: match.id,
          wantId: want.id,
          listingId: candidate.listingId,
          clusterId: candidate.clusterId,
          score: assessment.score,
          dealMarginCents: assessment.dealMarginCents,
          worthExplanation: assessment.explanation,
          worthComponentsJson: assessment.components,
          distanceMeters: assessment.distanceMeters,
          createdAt: now
        })
        : await this.repository.insertMatchIgnore(match);
      if (inserted) created.push(match);
    }
    return created;
  }

  // In-memory ranking path — the implementation for memory-backed repositories
  // (evals, unit tests) where there is no SQL to push the candidate search into.
  // Not superseded code: it is the same rankCandidates/assessWorth semantics,
  // executed against already-fetched rows.
  private async inMemoryRankedCandidates(want: Want & DemandWantDetails, listings: Listing[]): Promise<RankedCandidate[]> {
    const candidates: MatchSearchCandidate[] = [];
    for (const listing of listings) {
      if (!geoEligible(want, listing)) continue;
      if (want.kind === "digital" && !listingIsDigital(listing)) continue;
      if (want.kind === "physical" && listingIsDigital(listing)) continue;
      const distanceMeters = want.latitude !== undefined && want.longitude !== undefined && listing.latitude !== undefined && listing.longitude !== undefined
        ? haversineMeters(want.latitude, want.longitude, listing.latitude, listing.longitude)
        : null;
      candidates.push({
        listingId: listing.id,
        clusterId: listing.clusterId,
        sourceId: listing.sourceId,
        sourceKind: listing.sourceId === "src_first_party" ? "first_party" : "scraped",
        ownerUserId: listing.ownerUserId ?? null,
        title: listing.title,
        description: listing.description,
        category: listing.category ?? null,
        askPriceCents: listing.askPriceCents,
        neighborhood: listing.neighborhood ?? null,
        latitude: listing.latitude ?? null,
        longitude: listing.longitude ?? null,
        attributesJson: listing.attributesJson,
        catalogAttrs: (listing.attributesJson?.["attrs"] as Record<string, unknown> | undefined) ?? null,
        digital: listingIsDigital(listing),
        firstParty: listingIsFirstParty(listing),
        verdictConfidence: 1,
        distanceMeters,
        semanticSimilarity: null,
        policyThreshold: null,
        embeddingContentHash: null,
        desireProfile: null,
        createdAt: listing.createdAt
      });
    }
    return this.rankCandidates(want, candidates);
  }

  async matchWantAgainstActiveListings(inputWant: Want): Promise<Match[]> {
    const want = await this.hydrateWant(inputWant);
    const sql = this.sql();
    if (sql) {
      let candidates = await searchMatchCandidates(sql, this.toSearchWant(want), 75);
      const embeddingsChanged = await this.ensureCandidateEmbeddings(sql, candidates);
      if (embeddingsChanged && want.embedding) {
        candidates = await searchMatchCandidates(sql, this.toSearchWant(want), 75);
      }
      return this.insertScoredMatches(want, await this.rankCandidates(want, candidates));
    }

    const listings = await this.repository.listActiveListings(100);
    return this.insertScoredMatches(want, await this.inMemoryRankedCandidates(want, listings));
  }

  async matchListingAgainstWants(listing: Listing): Promise<Match[]> {
    const wants = await this.repository.listActiveWants();
    const sql = this.sql();
    if (sql) await this.ensureListingEmbedding(sql, listing);
    const created: Match[] = [];
    for (const storedWant of wants) {
      const want = await this.hydrateWant(storedWant);
      let ranked: RankedCandidate[];
      if (sql) {
        const candidates = await searchMatchCandidates(sql, this.toSearchWant(want), 75);
        ranked = await this.rankCandidates(want, candidates.filter((candidate) => candidate.listingId === listing.id));
      } else {
        ranked = await this.inMemoryRankedCandidates(want, [listing]);
      }
      created.push(...await this.insertScoredMatches(want, ranked));
    }
    return created;
  }

  async searchJudgedSupply(userId: string, input: SearchJudgedSupplyInput): Promise<JudgedSupplySearchResult[]> {
    const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 20)));
    const now = new Date().toISOString();
    const embedding = await this.embedText(embeddingTextForWant(input));
    const want = {
      id: `wnt_search_${randomUUID()}`,
      userId,
      query: input.query,
      ...(input.category ? { category: input.category } : {}),
      status: "ACTIVE",
      strictnessTier: input.strictnessTier ?? "picky",
      maxPriceCents: input.maxPriceCents ?? 1_000_000,
      mandateJson: MandateSchema.parse({}),
      createdAt: now,
      updatedAt: now,
      minValueCents: input.minValueCents ?? 0,
      kind: input.kind ?? "any",
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      radiusKm: input.radiusKm ?? 25,
      ...(embedding ? { embedding } : {})
    } as Want & DemandWantDetails;

    const sql = this.sql();
    const ranked = sql
      ? await this.rankCandidates(want, await searchMatchCandidates(sql, this.toSearchWant(want), Math.min(100, Math.max(50, limit))))
      : await this.inMemoryRankedCandidates(want, await this.repository.listActiveListings(100));
    return ranked.slice(0, limit).map(({ candidate, assessment }) => ({
      listingId: candidate.listingId,
      clusterId: candidate.clusterId,
      sourceKind: candidate.sourceKind,
      firstParty: candidate.firstParty,
      title: candidate.title,
      description: candidate.description,
      category: candidate.category,
      askPriceCents: candidate.askPriceCents,
      neighborhood: candidate.neighborhood,
      distanceMeters: assessment.distanceMeters,
      score: assessment.score,
      fitScore: assessment.fitScore,
      dealMarginCents: assessment.dealMarginCents,
      worthExplanation: assessment.explanation,
      worthComponentsJson: assessment.components
    }));
  }

  async sweepStaleMatches(): Promise<number> {
    const sql = this.sql();
    if (!sql) return 0;
    return sweepStaleMatches(sql, new Date().toISOString());
  }

  // ---- Projects (want bundles) — plan 19 ----

  /** Creates the bundle plus its initial checklist wants. Each item becomes
   * a real ACTIVE want inheriting the project's geo, radius, strictness tier,
   * and exclusions — the standard match pipeline picks them up with no
   * project-specific matching machinery. */
  async createProject(userId: string, input: CreateProjectInput): Promise<{ project: WantBundle; wants: Want[] }> {
    const now = new Date().toISOString();
    const project: WantBundle = {
      id: `bdl_${randomUUID()}`,
      userId,
      title: input.title.trim(),
      goalPrompt: input.goalPrompt ?? "",
      status: "ACTIVE",
      ...(input.areaLabel?.trim() ? { areaLabel: input.areaLabel.trim() } : {}),
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      radiusKm: input.radiusKm ?? 15,
      strictnessTier: input.strictnessTier ?? "picky",
      constraintsJson: input.constraintsJson ?? { exclusions: [] },
      ...(input.threadId ? { threadId: input.threadId } : {}),
      createdAt: now,
      updatedAt: now
    } as WantBundle;
    await this.repository.insertWantBundle(project);
    const exclusions = (project.constraintsJson as ProjectConstraints).exclusions ?? [];
    const wants: Want[] = [];
    for (const item of input.items.slice(0, 24)) {
      const want = await this.declareWant(userId, {
        query: item.query,
        ...(item.category ? { category: item.category } : {}),
        strictnessTier: project.strictnessTier,
        ...(project.latitude !== undefined ? { latitude: project.latitude } : {}),
        ...(project.longitude !== undefined ? { longitude: project.longitude } : {}),
        radiusKm: project.radiusKm,
        mandateJson: { exclusions },
        bundleId: project.id
      });
      wants.push(want);
    }
    return { project, wants };
  }

  async listProjectsForUser(userId: string): Promise<WantBundle[]> {
    return this.repository.listWantBundlesForUser(userId);
  }

  async getProject(userId: string, projectId: string): Promise<WantBundle | undefined> {
    const project = await this.repository.findWantBundle(projectId);
    return project && project.userId === userId ? project : undefined;
  }

  async listProjectWants(userId: string, projectId: string): Promise<Want[] | undefined> {
    const project = await this.getProject(userId, projectId);
    if (!project) return undefined;
    return this.repository.listWantsForBundle(projectId);
  }

  async listProjectMatches(userId: string, projectId: string, limit = 60): Promise<MatchWithContext[] | undefined> {
    const project = await this.getProject(userId, projectId);
    if (!project) return undefined;
    return this.repository.listMatchesForBundle(projectId, limit);
  }

  async updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<WantBundle | undefined> {
    const project = await this.getProject(userId, projectId);
    if (!project) return undefined;
    const patch: Partial<Omit<WantBundle, "id" | "userId" | "createdAt">> = { updatedAt: new Date().toISOString() };
    if (input.title !== undefined) patch.title = input.title.trim();
    if (input.status !== undefined) patch.status = input.status;
    if (input.areaLabel !== undefined) patch.areaLabel = input.areaLabel;
    if (input.latitude !== undefined) patch.latitude = input.latitude;
    if (input.longitude !== undefined) patch.longitude = input.longitude;
    if (input.radiusKm !== undefined) patch.radiusKm = input.radiusKm;
    if (input.strictnessTier !== undefined) patch.strictnessTier = input.strictnessTier;
    if (input.constraintsJson !== undefined) patch.constraintsJson = input.constraintsJson;
    await this.repository.updateWantBundle(projectId, patch);
    // Pause/resume/archive propagate to child wants so the match engine stops
    // or resumes working them as one unit. COMPLETED/ARCHIVED withdraw nothing
    // — filled stays filled, active items pause rather than vanish.
    if (input.propagateToWants && (input.status === "PAUSED" || input.status === "ACTIVE" || input.status === "COMPLETED" || input.status === "ARCHIVED")) {
      const childWants = await this.repository.listWantsForBundle(projectId);
      for (const want of childWants) {
        if (input.status === "PAUSED" && want.status === "ACTIVE") {
          await this.updateWantStatus(userId, want.id, "PAUSED");
        } else if (input.status === "ACTIVE" && want.status === "PAUSED") {
          await this.updateWantStatus(userId, want.id, "ACTIVE");
        }
      }
    }
    return this.repository.findWantBundle(projectId);
  }
}

/**
 * Claim → `sat` gating (audit §3.9): saturation is not one rule. Consumables
 * (`supplyModality: "consumable"`, `consumable_for` dependencies) never
 * saturate — refills regenerate demand; pluralizable shapes (pair/set/lot/
 * pile) don't saturate on one claim — people often need several. Category
 * semantics beyond shape need real data; for now only clear non-saturating
 * signals opt out.
 */
function claimSatEligible(attrs: Record<string, unknown> | undefined, dependencyClass: FeedDependencyClass | undefined): boolean {
  if (dependencyClass === "consumable_for") return false;
  if (attrs?.["supplyModality"] === "consumable") return false;
  const shape = attrs?.["quantityShape"];
  if (shape === "pair" || shape === "set" || shape === "lot" || shape === "pile") return false;
  return true;
}
