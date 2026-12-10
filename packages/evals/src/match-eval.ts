import type { Listing, Match, Want, WantBundle } from "@hoardr/contracts";
import { DemandService, type DemandRepository, type MatchWithContext, type TasteProfileRow } from "@hoardr/core";
import { assessWorth, geoEligible, haversineMeters } from "@hoardr/core/worth";
import { embeddingTextForListing, embeddingTextForWant } from "@hoardr/core/demand-embeddings";
import type { EmbeddingPort } from "@hoardr/core/embedding";
import { MATCH_CORPUS_LISTINGS, MATCH_CORPUS_PAIRS, MATCH_CORPUS_PERSONA_PHYSICS, MATCH_CORPUS_PERSONA_TAG_WEIGHTS, MATCH_CORPUS_WANTS, personaDivergentPairs, type MatchCorpusListing, type MatchCorpusPersonaPhysics, type MatchCorpusPersonaTagWeights, type MatchCorpusWant } from "./match-corpus.js";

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

function memoryRepository(seedListings: Listing[], personaPhysics: MatchCorpusPersonaPhysics = {}, personaTagWeights: MatchCorpusPersonaTagWeights = {}): { repository: DemandRepository; wants: Map<string, Want>; matches: Map<string, Match> } {
  const wants = new Map<string, Want>();
  const matches = new Map<string, Match>();
  const contexts = new Map<string, MatchWithContext>();
  const bundles = new Map<string, WantBundle>();
  const profiles = new Map<string, TasteProfileRow>();
  for (const [persona, physicsJson] of Object.entries(personaPhysics)) {
    const userId = `usr_eval_${persona}`;
    profiles.set(userId, { userId, physicsJson, tagWeightsJson: (personaTagWeights[persona as keyof MatchCorpusPersonaTagWeights] ?? {}) as TasteProfileRow["tagWeightsJson"], constitutionJson: {}, signalsJson: [], updatedSignalCursor: null, updatedAt: "2026-01-15T00:00:00.000Z" });
  }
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
    async getTasteProfile(userId) { return profiles.get(userId); },
    async upsertTasteProfile(profile) {
      profiles.set(profile.userId, profile as never);
    },
    async insertWantBundle(bundle) { bundles.set(bundle.id, bundle); },
    async findWantBundle(id) { return bundles.get(id); },
    async listWantBundlesForUser(userId) { return [...bundles.values()].filter((bundle) => bundle.userId === userId); },
    async getUserListingState() { return undefined; },
    async upsertUserListingState() { /* eval corpus — feed state inert */ },
    async listUserListingStatesForUser() { return []; },
    async updateWantBundle(id, patch) {
      const current = bundles.get(id);
      if (current) bundles.set(id, { ...current, ...patch });
    },
    async listWantsForBundle(bundleId) { return [...wants.values()].filter((value) => value.bundleId === bundleId); },
    async listMatchesForBundle(bundleId, limit) {
      return [...contexts.values()].filter((context) => context.want.bundleId === bundleId).slice(0, limit);
    }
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

export type MatchEvalOptions = {
  /** false = keyword-only baseline (no FulfillmentPort) — the M-e3 ablation arm */
  fulfillment?: boolean;
  /** per-persona physics profiles — seeded as taste_profiles rows when fulfillment is on */
  personaPhysics?: MatchCorpusPersonaPhysics;
  /** per-persona learned tag weights — seeds the ledger-affinity term */
  personaTagWeights?: MatchCorpusPersonaTagWeights;
};

export async function runMatchEval(
  wants: MatchCorpusWant[] = MATCH_CORPUS_WANTS,
  listings: MatchCorpusListing[] = MATCH_CORPUS_LISTINGS,
  options: MatchEvalOptions = {}
): Promise<{ results: MatchEvalResult[]; metrics: MatchEvalMetrics }> {
  const fulfillment = options.fulfillment ?? true;
  const listingsById = new Map(listings.map((entry) => [entry.listing.id as string, entry]));
  const { repository, matches } = memoryRepository(
    listings.map((entry) => entry.listing),
    fulfillment ? (options.personaPhysics ?? MATCH_CORPUS_PERSONA_PHYSICS) : {},
    options.personaTagWeights ?? {}
  );
  const service = new DemandService(repository, { embeddingPort: null, ...(fulfillment ? {} : { fulfillmentPort: null }) });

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

  return { results, metrics: metricsFromResults(results, wants.length, listings.length) };
}

function metricsFromResults(results: MatchEvalResult[], wantCount: number, listingCount: number): MatchEvalMetrics {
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

  return {
    wants: wantCount,
    listings: listingCount,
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
}

export type FacetAblationReport = {
  baseline: MatchEvalMetrics;
  withFacets: MatchEvalMetrics;
  fixedFalsePositives: Array<{ wantKey: string; listingId: string }>;
  introducedFalseNegatives: Array<{ wantKey: string; listingId: string }>;
};

/** M-e3 — runs the same corpus twice: keyword-only vs catalog-facet + physics. */
export async function runFacetAblation(
  wants: MatchCorpusWant[] = MATCH_CORPUS_WANTS,
  listings: MatchCorpusListing[] = MATCH_CORPUS_LISTINGS
): Promise<FacetAblationReport> {
  const [baseline, withFacets] = await Promise.all([
    runMatchEval(wants, listings, { fulfillment: false }),
    runMatchEval(wants, listings, { fulfillment: true })
  ]);
  const baselineAdmitted = new Set(baseline.results.filter((r) => r.admitted).map((r) => `${r.wantKey}:${r.listingId}`));
  const facetAdmitted = new Set(withFacets.results.filter((r) => r.admitted).map((r) => `${r.wantKey}:${r.listingId}`));
  const labeled = new Map(withFacets.results.map((r) => [`${r.wantKey}:${r.listingId}`, r.labeled]));
  return {
    baseline: baseline.metrics,
    withFacets: withFacets.metrics,
    fixedFalsePositives: [...baselineAdmitted]
      .filter((key) => !facetAdmitted.has(key) && labeled.get(key) === false)
      .map((key) => { const [wantKey, listingId] = key.split(":"); return { wantKey: wantKey!, listingId: listingId! }; }),
    introducedFalseNegatives: [...baselineAdmitted]
      .filter((key) => !facetAdmitted.has(key) && labeled.get(key) === true)
      .map((key) => { const [wantKey, listingId] = key.split(":"); return { wantKey: wantKey!, listingId: listingId! }; })
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
    normA += (a[i] ?? 0) ** 2;
    normB += (b[i] ?? 0) ** 2;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export type EmbeddingArm = {
  name: "title_only" | "with_attrs";
  metrics: MatchEvalMetrics;
  meanSimilarityRelevant: number | null;
  meanSimilarityIrrelevant: number | null;
};

export type EmbeddingAblationReport = {
  model: string;
  embeddings: number;
  titleOnly: EmbeddingArm;
  withAttrs: EmbeddingArm;
};

/**
 * M-e4 — embedding-text ablation against a real embedding port. Arm A embeds
 * title+description+category+neighborhood only; Arm B adds the catalog attrs
 * (itemType/subcategory/brand/eraStyle/material). Semantic similarity feeds
 * the real assessWorth admission path — geo eligibility still applies.
 */
export async function runEmbeddingAblation(
  port: EmbeddingPort,
  wants: MatchCorpusWant[] = MATCH_CORPUS_WANTS,
  listings: MatchCorpusListing[] = MATCH_CORPUS_LISTINGS
): Promise<EmbeddingAblationReport> {
  const wantVectors = new Map<string, number[]>();
  let embeddings = 0;
  for (const want of wants) {
    const vector = await port.embedText(embeddingTextForWant({ query: want.input.query, ...(want.input.category ? { category: want.input.category } : {}) }));
    embeddings += 1;
    if (vector) wantVectors.set(want.key, vector);
  }

  const arms: EmbeddingArm[] = [];
  for (const armName of ["title_only", "with_attrs"] as const) {
    const listingVectors = new Map<string, number[]>();
    for (const entry of listings) {
      const catalogAttrs = armName === "with_attrs"
        ? (entry.listing.attributesJson?.["attrs"] as Record<string, unknown> | undefined) ?? null
        : undefined;
      const vector = await port.embedText(embeddingTextForListing({
        title: entry.listing.title,
        ...(entry.listing.description ? { description: entry.listing.description } : {}),
        ...(entry.listing.category ? { category: entry.listing.category } : {}),
        ...(entry.listing.neighborhood ? { neighborhood: entry.listing.neighborhood } : {}),
        catalogAttrs
      }));
      embeddings += 1;
      if (vector) listingVectors.set(entry.listing.id as string, vector);
    }

    const relevantSims: number[] = [];
    const irrelevantSims: number[] = [];
    const results: MatchEvalResult[] = MATCH_CORPUS_PAIRS
      .filter((pair) => listings.some((entry) => entry.listing.id === pair.listingId) && wants.some((want) => want.key === pair.wantKey))
      .map((pair) => {
        const want = wants.find((value) => value.key === pair.wantKey)!;
        const listing = listings.find((entry) => entry.listing.id === pair.listingId)!.listing;
        const shapedWant = {
          query: want.input.query,
          ...(want.input.category ? { category: want.input.category } : {}),
          strictnessTier: want.input.strictnessTier,
          maxPriceCents: want.input.maxPriceCents,
          ...(want.input.latitude !== undefined ? { latitude: want.input.latitude } : {}),
          ...(want.input.longitude !== undefined ? { longitude: want.input.longitude } : {}),
          radiusKm: want.input.radiusKm ?? 25
        };
        const wantVector = wantVectors.get(pair.wantKey);
        const listingVector = listingVectors.get(pair.listingId);
        const similarity = wantVector && listingVector ? cosineSimilarity(wantVector, listingVector) : undefined;
        if (similarity !== undefined) (pair.relevant ? relevantSims : irrelevantSims).push(similarity);
        const distanceMeters = shapedWant.latitude !== undefined && shapedWant.longitude !== undefined && listing.latitude !== undefined && listing.longitude !== undefined
          ? haversineMeters(shapedWant.latitude, shapedWant.longitude, listing.latitude, listing.longitude)
          : null;
        const assessment = geoEligible(shapedWant, listing)
          ? assessWorth({
            want: shapedWant,
            listing,
            semanticSimilarity: similarity ?? null,
            distanceMeters
          })
          : undefined;
        return {
          wantKey: pair.wantKey,
          persona: pair.persona,
          strictnessTier: pair.strictnessTier,
          listingId: pair.listingId,
          labeled: pair.relevant,
          admitted: assessment !== undefined,
          score: assessment?.score
        };
      });
    arms.push({
      name: armName,
      metrics: metricsFromResults(results, wants.length, listings.length),
      meanSimilarityRelevant: relevantSims.length > 0 ? Math.round((relevantSims.reduce((a, b) => a + b, 0) / relevantSims.length) * 1000) / 1000 : null,
      meanSimilarityIrrelevant: irrelevantSims.length > 0 ? Math.round((irrelevantSims.reduce((a, b) => a + b, 0) / irrelevantSims.length) * 1000) / 1000 : null
    });
  }
  return { model: port.model, embeddings, titleOnly: arms[0]!, withAttrs: arms[1]! };
}

export function formatEmbeddingAblationReport(report: EmbeddingAblationReport): string {
  const line = (arm: EmbeddingArm) =>
    `  ${arm.name.padEnd(11)}: agreement ${(arm.metrics.agreementRate * 100).toFixed(1)}%  precision ${arm.metrics.precision === null ? "n/a" : (arm.metrics.precision * 100).toFixed(1) + "%"}  recall ${arm.metrics.recall === null ? "n/a" : (arm.metrics.recall * 100).toFixed(1) + "%"}  sim(relevant ${arm.meanSimilarityRelevant ?? "n/a"} vs irrelevant ${arm.meanSimilarityIrrelevant ?? "n/a"})`;
  return [
    `embedding-text ablation (M-e4) — model ${report.model}, ${report.embeddings} embeddings`,
    line(report.titleOnly),
    line(report.withAttrs)
  ].join("\n");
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
