import type { Listing, Match, Want } from "@hoardr/contracts";
import { DemandService, type DemandRepository, type MatchWithContext } from "@hoardr/core";
import { MATCH_CORPUS_LISTINGS, MATCH_CORPUS_PAIRS, MATCH_CORPUS_WANTS, personaDivergentPairs, type MatchCorpusListing, type MatchCorpusWant } from "./match-corpus.js";

/**
 * M-e2 — Match replay harness. Runs the real `DemandService.matchListingAgainstWants`
 * over a fixture-backed in-memory repository (deterministic keyword path —
 * `embeddingPort: null`, no SQL, no network) and compares admitted matches
 * against the human-labeled corpus.
 */

type MatchEvalResult = {
  wantKey: string;
  persona: string;
  strictnessTier: string;
  listingId: string;
  labeled: boolean;
  admitted: boolean;
  score: number | undefined;
};

type TierBucket = { pairs: number; agreed: number; rate: number };

export type MatchEvalMetrics = {
  wants: number;
  listings: number;
  pairs: number;
  admitted: number;
  labeledRelevant: number;
  agreed: number;
  agreementRate: number;
  precision: number | null;
  recall: number | null;
  perTier: Record<string, TierBucket>;
  personaDivergent: { pairs: number; agreed: number; rate: number } | null;
  falsePositives: Array<{ wantKey: string; listingId: string; score: number | undefined }>;
  falseNegatives: Array<{ wantKey: string; listingId: string }>;
};

function memoryRepository(seedListings: Listing[]): { repository: DemandRepository; wants: Map<string, Want>; matches: Map<string, Match> } {
  const wants = new Map<string, Want>();
  const matches = new Map<string, Match>();
  const contexts = new Map<string, MatchWithContext>();
  const repository: DemandRepository = {
    async insertWant(value) { wants.set(value.id, value); },
    async findWant(id) { return wants.get(id); },
    async listWantsForUser(userId) { return [...wants.values()].filter((value) => value.userId === userId); },
    async listActiveWants() { return [...wants.values()].filter((value) => value.status === "ACTIVE"); },
    async listActiveListings() { return seedListings; },
    async insertMatchIgnore(match) {
      if ([...matches.values()].some((value) => value.wantId === match.wantId && value.listingId === match.listingId)) return false;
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
    async getTasteProfile() { return undefined; },
    async upsertTasteProfile() { /* eval path — profile writes inert */ }
  };
  return { repository, wants, matches };
}

function corpusWantToWant(want: MatchCorpusWant): Want {
  const createdAt = "2026-01-15T00:00:00.000Z";
  return {
    id: `wnt_eval_${want.key}`,
    userId: `usr_eval_${want.persona}`,
    query: want.input.query,
    ...(want.input.category ? { category: want.input.category } : {}),
    status: "ACTIVE",
    strictnessTier: want.input.strictnessTier,
    maxPriceCents: want.input.maxPriceCents,
    mandateJson: {},
    createdAt,
    updatedAt: createdAt,
    minValueCents: 0,
    kind: "any",
    ...(want.input.latitude !== undefined ? { latitude: want.input.latitude } : {}),
    ...(want.input.longitude !== undefined ? { longitude: want.input.longitude } : {}),
    radiusKm: want.input.radiusKm ?? 25
  } as unknown as Want;
}

export async function runMatchEval(
  wants: MatchCorpusWant[] = MATCH_CORPUS_WANTS,
  listings: MatchCorpusListing[] = MATCH_CORPUS_LISTINGS
): Promise<{ results: MatchEvalResult[]; metrics: MatchEvalMetrics }> {
  const listingsById = new Map(listings.map((entry) => [entry.listing.id as string, entry]));
  const { repository, matches } = memoryRepository(listings.map((entry) => entry.listing));
  const service = new DemandService(repository, { embeddingPort: null });

  for (const want of wants) {
    await repository.insertWant(corpusWantToWant(want));
  }
  for (const entry of listings) {
    await service.matchListingAgainstWants(entry.listing);
  }

  const admitted = new Map<string, number>();
  for (const match of matches.values()) {
    admitted.set(`${match.wantId}:${match.listingId}`, match.score);
  }

  const results: MatchEvalResult[] = MATCH_CORPUS_PAIRS
    .filter((pair) => listingsById.has(pair.listingId))
    .map((pair) => {
      const score = admitted.get(`wnt_eval_${pair.wantKey}:${pair.listingId}`);
      return {
        wantKey: pair.wantKey,
        persona: pair.persona,
        strictnessTier: pair.strictnessTier,
        listingId: pair.listingId,
        labeled: pair.relevant,
        admitted: score !== undefined,
        score
      };
    });

  const agreed = results.filter((result) => result.labeled === result.admitted);
  const truePositives = results.filter((result) => result.labeled && result.admitted).length;
  const admittedCount = results.filter((result) => result.admitted).length;
  const labeledCount = results.filter((result) => result.labeled).length;

  const perTier: Record<string, TierBucket> = {};
  for (const tier of ["chill", "picky", "full_raccoon"]) {
    const bucket = results.filter((result) => result.strictnessTier === tier);
    if (bucket.length === 0) continue;
    const bucketAgreed = bucket.filter((result) => result.labeled === result.admitted).length;
    perTier[tier] = { pairs: bucket.length, agreed: bucketAgreed, rate: Math.round((bucketAgreed / bucket.length) * 1000) / 1000 };
  }

  const divergentKeys = new Set(personaDivergentPairs().map((pair) => `${pair.wantKey}:${pair.listingId}`));
  const divergent = results.filter((result) => divergentKeys.has(`${result.wantKey}:${result.listingId}`));
  const divergentAgreed = divergent.filter((result) => result.labeled === result.admitted).length;

  const metrics: MatchEvalMetrics = {
    wants: wants.length,
    listings: listings.length,
    pairs: results.length,
    admitted: admittedCount,
    labeledRelevant: labeledCount,
    agreed: agreed.length,
    agreementRate: Math.round((agreed.length / results.length) * 1000) / 1000,
    precision: admittedCount > 0 ? Math.round((truePositives / admittedCount) * 1000) / 1000 : null,
    recall: labeledCount > 0 ? Math.round((truePositives / labeledCount) * 1000) / 1000 : null,
    perTier,
    personaDivergent: divergent.length > 0
      ? { pairs: divergent.length, agreed: divergentAgreed, rate: Math.round((divergentAgreed / divergent.length) * 1000) / 1000 }
      : null,
    falsePositives: results.filter((result) => !result.labeled && result.admitted).map((result) => ({ wantKey: result.wantKey, listingId: result.listingId, score: result.score })),
    falseNegatives: results.filter((result) => result.labeled && !result.admitted).map((result) => ({ wantKey: result.wantKey, listingId: result.listingId }))
  };
  return { results, metrics };
}

export function formatMatchEvalReport(metrics: MatchEvalMetrics): string {
  const lines = [
    "match eval — labeled want↔listing replay (deterministic keyword path)",
    `  corpus: ${metrics.wants} wants × ${metrics.listings} listings = ${metrics.pairs} labeled pairs (${metrics.labeledRelevant} relevant)`,
    `  agreement: ${metrics.agreed}/${metrics.pairs} = ${(metrics.agreementRate * 100).toFixed(1)}%`,
    `  precision: ${metrics.precision === null ? "n/a" : (metrics.precision * 100).toFixed(1) + "%"} (${metrics.admitted} admitted)  recall: ${metrics.recall === null ? "n/a" : (metrics.recall * 100).toFixed(1) + "%"}`,
    `  per-tier agreement: ${Object.entries(metrics.perTier).map(([tier, bucket]) => `${tier} ${bucket.agreed}/${bucket.pairs} (${(bucket.rate * 100).toFixed(1)}%)`).join(" · ")}`,
    `  persona-divergent agreement: ${metrics.personaDivergent === null ? "n/a" : `${metrics.personaDivergent.agreed}/${metrics.personaDivergent.pairs} (${(metrics.personaDivergent.rate * 100).toFixed(1)}%)`}`
  ];
  if (metrics.falsePositives.length > 0) {
    lines.push(`  false positives (${metrics.falsePositives.length}):`);
    for (const miss of metrics.falsePositives) lines.push(`    ${miss.wantKey} × ${miss.listingId} admitted score=${miss.score}`);
  }
  if (metrics.falseNegatives.length > 0) {
    lines.push(`  false negatives (${metrics.falseNegatives.length}):`);
    for (const miss of metrics.falseNegatives) lines.push(`    ${miss.wantKey} × ${miss.listingId} missed`);
  }
  return lines.join("\n");
}
