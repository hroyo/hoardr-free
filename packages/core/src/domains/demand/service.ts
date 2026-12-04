import { randomUUID } from "node:crypto";
import { MandateSchema, type Listing, type Match, type Want } from "@hoardr/contracts";
import { createGatewayEmbeddingPort, embeddingTextForListing, embeddingTextForWant } from "../../read-models/demand-embeddings.js";
import {
  getListingEmbeddingState,
  insertMatchClusterDeduped,
  listingContentHash,
  readMatchMetadata,
  readWantMatchingMetadata,
  searchMatchCandidates,
  sweepStaleMatches,
  updateWantMatchingMetadata,
  upsertListingEmbedding,
  type MatchSearchCandidate,
  type MatchSearchWantInput
} from "../../read-models/match-search.js";
import { sqlExecutorFromRepository, type SqlExecutor } from "../../read-models/sql-executor.js";
import type { EmbeddingPort } from "./embedding.js";
import {
  assessWorth,
  geoEligible,
  haversineMeters,
  keywordFit,
  listingIsDigital,
  listingIsFirstParty,
  strictnessThresholdFor,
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
};

export type DemandServiceOptions = {
  /** Pass null to force the deterministic keyword fallback (useful in tests). */
  embeddingPort?: EmbeddingPort | null | undefined;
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
};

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

function listingTextInput(listing: {
  title: string;
  description?: string | undefined;
  category?: string | null | undefined;
  neighborhood?: string | null | undefined;
}) {
  return {
    title: listing.title,
    ...(listing.description !== undefined ? { description: listing.description } : {}),
    ...(listing.category != null ? { category: listing.category } : {}),
    ...(listing.neighborhood != null ? { neighborhood: listing.neighborhood } : {})
  };
}

/**
 * Legacy deterministic scorer retained as the thin-slice compatibility
 * fallback. New matching uses assessWorth so semantic, distance, value, and
 * strictness components are explicit and explainable.
 */
export function scoreWantAgainstListing(want: Want, listing: Listing): { score: number; explanation: string } | undefined {
  if (listing.status !== "ACTIVE" || listing.quantityRemaining <= 0) return undefined;
  if (listing.ownerUserId && listing.ownerUserId === want.userId) return undefined;
  if (listing.askPriceCents > want.maxPriceCents) return undefined;
  if (want.category && listing.category && want.category.toLowerCase() !== listing.category.toLowerCase()) return undefined;

  const keyword = keywordFit(want, listing);
  if (!keyword.exactPhrase && keyword.matchedTerms.length === 0) return undefined;
  const score = keyword.score;
  const strictnessFloor = strictnessThresholdFor(want.strictnessTier);
  if (score < strictnessFloor) return undefined;

  const why = keyword.exactPhrase
    ? `exactly matches your “${want.query}” want`
    : `matches ${keyword.matchedTerms.join(", ")} from your “${want.query}” want`;
  const price = listing.askPriceCents === 0 ? "it is free" : `it is within your $${(want.maxPriceCents / 100).toFixed(0)} cap`;
  const place = listing.neighborhood ? ` in ${listing.neighborhood}` : "";
  return {
    score,
    explanation: `Worth a look because it ${why}, ${price}${place}.`
  };
}

export class DemandService {
  private readonly embeddingPort: EmbeddingPort | undefined;

  constructor(
    private readonly repository: DemandRepository,
    options: DemandServiceOptions = {}
  ) {
    this.embeddingPort = options.embeddingPort === null
      ? undefined
      : options.embeddingPort ?? createGatewayEmbeddingPort();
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
      ...details
    } as unknown as Want;
    await this.repository.insertWant(want);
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

  async passMatch(userId: string, matchId: string): Promise<MatchWithContext> {
    const context = await this.repository.findMatch(matchId);
    if (!context || context.want.userId !== userId) throw new Error("Match not found.");
    await this.transitionMatch(matchId, "PASSED");
    return { ...context, match: { ...context.match, status: "PASSED", updatedAt: new Date().toISOString() } };
  }

  async recordMatchOutcome(userId: string, matchId: string, outcome: "passed" | "claimed" | "dropped_stale"): Promise<MatchWithContext> {
    const context = await this.repository.findMatch(matchId);
    if (!context || context.want.userId !== userId) throw new Error("Match not found.");
    if (outcome === "passed") return this.passMatch(userId, matchId);
    if (outcome === "claimed") await this.transitionMatch(matchId, "CLAIM_PENDING");
    else await this.transitionMatch(matchId, "DROPPED_STALE");
    const status = outcome === "claimed" ? "CLAIM_PENDING" : "DROPPED_STALE";
    return { ...context, match: { ...context.match, status, updatedAt: new Date().toISOString() } };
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

  private rankCandidates(want: Want & DemandWantDetails, candidates: MatchSearchCandidate[]): RankedCandidate[] {
    const ranked: RankedCandidate[] = [];
    for (const candidate of candidates) {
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
          fairValueLowCents: candidate.fairValueLowCents,
          fairValueHighCents: candidate.fairValueHighCents
        },
        semanticSimilarity: candidate.semanticSimilarity,
        distanceMeters: candidate.distanceMeters,
        policyThreshold: candidate.policyThreshold
      });
      if (assessment) ranked.push({ candidate, assessment });
    }
    return ranked.sort((left, right) =>
      right.assessment.score - left.assessment.score
      || (right.assessment.fitScore === left.assessment.fitScore ? Number(right.assessment.firstParty) - Number(left.assessment.firstParty) : 0)
      || right.candidate.createdAt.localeCompare(left.candidate.createdAt)
    );
  }

  private async ensureCandidateEmbeddings(sql: SqlExecutor, candidates: MatchSearchCandidate[]): Promise<boolean> {
    if (!this.embeddingPort) return false;
    let changed = false;
    for (const candidate of candidates.slice(0, 25)) {
      const contentHash = listingContentHash(candidate);
      if (candidate.embeddingContentHash === contentHash) continue;
      const embedding = await this.embedText(embeddingTextForListing(listingTextInput(candidate)));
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
    const contentHash = listingContentHash(listing);
    try {
      const existing = await getListingEmbeddingState(sql, listing.id);
      if (existing?.contentHash === contentHash && existing.model === this.embeddingPort.model) return;
      const embedding = await this.embedText(embeddingTextForListing(listingTextInput(listing)));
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

  private legacyRankedCandidates(want: Want & DemandWantDetails, listings: Listing[]): RankedCandidate[] {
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
        digital: listingIsDigital(listing),
        firstParty: listingIsFirstParty(listing),
        verdictConfidence: 1,
        fairValueLowCents: 0,
        fairValueHighCents: 0,
        distanceMeters,
        semanticSimilarity: null,
        policyThreshold: null,
        embeddingContentHash: null,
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
      return this.insertScoredMatches(want, this.rankCandidates(want, candidates));
    }

    const listings = await this.repository.listActiveListings(100);
    return this.insertScoredMatches(want, this.legacyRankedCandidates(want, listings));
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
        ranked = this.rankCandidates(want, candidates.filter((candidate) => candidate.listingId === listing.id));
      } else {
        ranked = this.legacyRankedCandidates(want, [listing]);
      }
      created.push(...await this.insertScoredMatches(want, ranked));
    }
    return created;
  }

  async evaluateListingAgainstWants(listing: Listing): Promise<Match[]> {
    return this.matchListingAgainstWants(listing);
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
      ? this.rankCandidates(want, await searchMatchCandidates(sql, this.toSearchWant(want), Math.min(100, Math.max(50, limit))))
      : this.legacyRankedCandidates(want, await this.repository.listActiveListings(100));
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
}
