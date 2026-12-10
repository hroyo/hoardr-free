import type { Listing, Match, Want, WantBundle } from "@hoardr/contracts";
import { DemandService, fulfillmentPhysicalsFromAttrs, type DemandRepository, type MatchWithContext, type TasteProfileRow } from "@hoardr/core";
import { geoEligible, haversineMeters } from "@hoardr/core/worth";
import { createSelfAndGiverFulfillmentPort } from "@hoardr/core";
import { MATCH_CORPUS_LISTINGS, MATCH_CORPUS_PERSONA_PHYSICS, MATCH_CORPUS_PERSONA_TAG_WEIGHTS, MATCH_CORPUS_WANTS, type MatchCorpusListing, type MatchCorpusPersonaPhysics, type MatchCorpusPersonaTagWeights, type MatchCorpusWant } from "./match-corpus.js";

/**
 * Curation worksheet — for a want, show every listing's disposition through
 * the real scorer: admitted (with the full component breakdown + rank order)
 * or withheld with the reason (geo, physics, below tier floor). Zero model
 * calls — the deterministic keyword + fulfillment path.
 */

type Row = {
  listingId: string;
  title: string;
  disposition: "admitted" | "withheld";
  reason?: string;
  score?: number;
  rankScore?: number;
  components?: Record<string, unknown>;
};

function memoryRepository(seedListings: Listing[], userId: string, physicsJson: Record<string, unknown>, tagWeightsJson: Record<string, unknown>): { repository: DemandRepository; matches: Map<string, Match>; contexts: Map<string, MatchWithContext> } {
  const wants = new Map<string, Want>();
  const matches = new Map<string, Match>();
  const contexts = new Map<string, MatchWithContext>();
  const bundles = new Map<string, WantBundle>();
  const profiles = new Map<string, TasteProfileRow>();
  profiles.set(userId, { userId, physicsJson, tagWeightsJson: tagWeightsJson as TasteProfileRow["tagWeightsJson"], constitutionJson: {}, signalsJson: [], updatedSignalCursor: null, updatedAt: "2026-01-15T00:00:00.000Z" });
  const repository: DemandRepository = {
    async insertWant(value) { wants.set(value.id, value); },
    async findWant(id) { return wants.get(id); },
    async listWantsForUser(uid) { return [...wants.values()].filter((value) => value.userId === uid); },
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
    async updateWantStatus() { /* worksheet path — inert */ },
    async updateMatchStatus() { /* worksheet path — inert */ },
    async listMatchesForUser(uid, limit) {
      return [...contexts.values()].filter((context) => context.want.userId === uid).slice(0, limit);
    },
    async getTasteProfile(uid) { return profiles.get(uid); },
    async upsertTasteProfile(profile) { profiles.set(profile.userId, profile as never); },
    async insertWantBundle(bundle) { bundles.set(bundle.id, bundle); },
    async findWantBundle(id) { return bundles.get(id); },
    async listWantBundlesForUser(userId) { return [...bundles.values()].filter((bundle) => bundle.userId === userId); },
    async updateWantBundle(id, patch) {
      const current = bundles.get(id);
      if (current) bundles.set(id, { ...current, ...patch });
    },
    async listWantsForBundle(bundleId) { return [...wants.values()].filter((value) => value.bundleId === bundleId); },
    async listMatchesForBundle(bundleId, limit) {
      return [...contexts.values()].filter((context) => context.want.bundleId === bundleId).slice(0, limit);
    },
    async getUserListingState() { return undefined; },
    async upsertUserListingState() { /* eval corpus — feed state inert */ },
    async listUserListingStatesForUser() { return []; }
  };
  return { repository, matches, contexts };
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

const port = createSelfAndGiverFulfillmentPort();

export async function runWorksheet(
  want: MatchCorpusWant,
  listings: MatchCorpusListing[] = MATCH_CORPUS_LISTINGS,
  personaPhysics: MatchCorpusPersonaPhysics = MATCH_CORPUS_PERSONA_PHYSICS,
  personaTagWeights: MatchCorpusPersonaTagWeights = MATCH_CORPUS_PERSONA_TAG_WEIGHTS
): Promise<Row[]> {
  const shapedWant = corpusWantToWant(want);
  const { repository, contexts } = memoryRepository(
    listings.map((entry) => entry.listing),
    shapedWant.userId,
    personaPhysics[want.persona] ?? {},
    (personaTagWeights[want.persona] ?? {}) as Record<string, unknown>
  );
  const service = new DemandService(repository, { embeddingPort: null });
  await repository.insertWant(shapedWant);
  for (const entry of listings) {
    await service.matchListingAgainstWants(entry.listing);
  }

  const matchByListing = new Map<string, MatchWithContext>();
  for (const context of contexts.values()) {
    if (context.match.wantId === shapedWant.id) matchByListing.set(context.listing.id as string, context);
  }

  const rows: Row[] = [];
  for (const entry of listings) {
    const listing = entry.listing;
    const context = matchByListing.get(listing.id as string);
    if (context) {
      const components = (context.match as unknown as { worthComponentsJson?: Record<string, unknown> }).worthComponentsJson ?? {};
      rows.push({
        listingId: listing.id as string,
        title: listing.title,
        disposition: "admitted",
        score: context.match.score,
        rankScore: typeof components["rankScore"] === "number" ? components["rankScore"] as number : context.match.score,
        components
      });
      continue;
    }
    let reason: string;
    if (!geoEligible(shapedWant, listing)) {
      reason = "geo — outside pickup radius";
    } else {
      const attrs = listing.attributesJson?.["attrs"] as Record<string, unknown> | undefined;
      const physicals = attrs ? fulfillmentPhysicalsFromAttrs(attrs) : {};
      const plan = port.estimateBestPlan({
        listingPhysicals: physicals,
        origin: {
          ...(listing.latitude !== undefined ? { lat: listing.latitude } : {}),
          ...(listing.longitude !== undefined ? { lng: listing.longitude } : {}),
          ...(listing.neighborhood ? { neighborhood: listing.neighborhood } : {})
        },
        distanceMeters: want.input.latitude !== undefined && want.input.longitude !== undefined && listing.latitude !== undefined && listing.longitude !== undefined
          ? haversineMeters(want.input.latitude, want.input.longitude, listing.latitude, listing.longitude)
          : null,
        userPhysics: personaPhysics[want.persona] ?? {}
      });
      reason = !plan.feasible
        ? `physics — ${plan.blockers.join(", ")}`
        : "below tier floor (keyword fit too low)";
    }
    rows.push({ listingId: listing.id as string, title: listing.title, disposition: "withheld", reason });
  }
  return rows.sort((a, b) => (b.rankScore ?? -1) - (a.rankScore ?? -1));
}

export function formatWorksheet(want: MatchCorpusWant, rows: Row[]): string {
  const header = `━━━ ${want.key} — "${want.input.query}" (${want.input.strictnessTier}, ${want.persona}) ━━━`;
  const lines = [header];
  const admitted = rows.filter((row) => row.disposition === "admitted");
  const withheld = rows.filter((row) => row.disposition === "withheld");
  if (admitted.length > 0) {
    lines.push(`  ADMITTED (${admitted.length}) — sorted by rankScore`);
    lines.push(`    ${"#".padEnd(3)} ${"listing".padEnd(44)} ${"score".padStart(6)} ${"rank".padStart(6)} ${"effort".padStart(6)}  ${"aff".padStart(5)}  fulfillment`);
    admitted.forEach((row, index) => {
      const components = row.components ?? {};
      const effort = components["fulfillmentEffort"];
      const affinity = components["ledgerAffinity"];
      const plan = components["fulfillmentSummary"];
      lines.push(
        `    ${String(index + 1).padEnd(3)} ${row.title.slice(0, 44).padEnd(44)} ${(row.score ?? 0).toFixed(2).padStart(6)} ${(row.rankScore ?? 0).toFixed(2).padStart(6)} ${(typeof effort === "number" ? effort.toFixed(2) : "—").padStart(6)}  ${(typeof affinity === "number" ? (affinity >= 0 ? "+" : "") + affinity.toFixed(2) : "—").padStart(5)}  ${typeof plan === "string" ? plan : "—"}`
      );
    });
  }
  if (withheld.length > 0) {
    lines.push(`  WITHHELD (${withheld.length})`);
    for (const row of withheld) {
      lines.push(`    —  ${row.title.slice(0, 44).padEnd(44)} ${row.reason}`);
    }
  }
  return lines.join("\n");
}
