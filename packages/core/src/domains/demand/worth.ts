import type { Listing, Want } from "@hoardr/contracts";

const STOPWORDS = new Set(["and", "the", "for", "with", "free", "want", "needed", "need", "item"]);

export function tokens(value: string): string[] {
  return value.toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.length > 3 && part.endsWith("s") ? part.slice(0, -1) : part)
    .filter((part) => part.length >= 3 && !STOPWORDS.has(part));
}

export function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export type KeywordFit = {
  score: number;
  overlap: number;
  matchedTerms: string[];
  exactPhrase: boolean;
  categoryMatch: boolean;
};

export function keywordFit(want: Pick<Want, "query" | "category">, listing: Pick<Listing, "title" | "description" | "category" | "neighborhood" | "askPriceCents">): KeywordFit {
  const query = want.query.trim().toLowerCase();
  const listingText = [listing.title, listing.description, listing.category, listing.neighborhood].filter(Boolean).join(" ").toLowerCase();
  const wantTokens = tokens(want.query);
  const listingTokens = new Set(tokens(listingText));
  const matched = wantTokens.filter((part) => listingTokens.has(part) || listingText.includes(part));
  const exactPhrase = query.length >= 3 && listingText.includes(query);
  const overlap = wantTokens.length ? matched.length / wantTokens.length : 0;
  const categoryMatch = Boolean(want.category && listing.category && want.category.toLowerCase() === listing.category.toLowerCase());
  let score = exactPhrase ? 0.82 : 0.38 + overlap * 0.42;
  if (categoryMatch) score += 0.08;
  if (listing.askPriceCents === 0) score += 0.04;
  return {
    score: roundScore(Math.min(0.95, score)),
    overlap: roundScore(overlap),
    matchedTerms: matched,
    exactPhrase,
    categoryMatch
  };
}

export function strictnessThresholdFor(tier: Want["strictnessTier"], policyThreshold?: number | null | undefined): number {
  if (typeof policyThreshold === "number" && Number.isFinite(policyThreshold) && policyThreshold >= 0 && policyThreshold <= 1) {
    return roundScore(policyThreshold);
  }
  return tier === "chill" ? 0.45 : tier === "full_raccoon" ? 0.72 : 0.55;
}

export type WantGeoShape = {
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm?: number | undefined;
  kind?: "physical" | "digital" | "any" | undefined;
  mandateJson?: Record<string, unknown> | undefined;
};

export type ListingMatchShape = Pick<Listing, "title" | "description" | "category" | "neighborhood" | "askPriceCents" | "attributesJson"> & {
  latitude?: number | undefined;
  longitude?: number | undefined;
  sourceKind?: string | undefined;
  fairValueLowCents?: number | undefined;
  fairValueHighCents?: number | undefined;
};

export function listingIsDigital(listing: Pick<ListingMatchShape, "category" | "attributesJson">): boolean {
  const kind = listing.attributesJson?.["kind"] ?? listing.attributesJson?.["listingKind"] ?? listing.attributesJson?.["type"];
  return kind === "digital" || listing.category?.toLowerCase() === "digital";
}

export function listingIsFirstParty(listing: { sourceKind?: string | undefined; sourceId?: string | undefined }): boolean {
  return listing.sourceKind === "first_party" || listing.sourceId === "src_first_party" || listing.sourceId?.startsWith("src_first_party") === true;
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(earthRadiusMeters * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function wantRadiusMeters(want: WantGeoShape): number {
  const mandateDistance = want.mandateJson?.["maxDistanceMeters"];
  if (typeof mandateDistance === "number" && Number.isFinite(mandateDistance) && mandateDistance > 0) return Math.round(mandateDistance);
  return Math.max(1, Math.round((want.radiusKm ?? 25) * 1000));
}

export function geoEligible(want: WantGeoShape, listing: Pick<ListingMatchShape, "latitude" | "longitude" | "category" | "attributesJson">): boolean {
  if (listingIsDigital(listing)) return true;
  if (want.kind === "digital") return listingIsDigital(listing);
  if (want.kind === "physical" && listingIsDigital(listing)) return false;
  if (want.latitude === undefined || want.longitude === undefined) return true;
  if (listing.latitude === undefined || listing.longitude === undefined) return false;
  return haversineMeters(want.latitude, want.longitude, listing.latitude, listing.longitude) <= wantRadiusMeters(want);
}

export type WorthInput = {
  want: Pick<Want, "query" | "category" | "strictnessTier" | "maxPriceCents"> & WantGeoShape & { minValueCents?: number | undefined };
  listing: ListingMatchShape;
  semanticSimilarity?: number | null | undefined;
  distanceMeters?: number | null | undefined;
  policyThreshold?: number | null | undefined;
  /** FulfillmentPort result — bounded effort penalty + audit fields. */
  fulfillment?: FulfillmentFit | undefined;
};

export type WorthAssessment = {
  score: number;
  fitScore: number;
  keywordScore: number;
  semanticSimilarity: number | null;
  scoringMode: "semantic" | "keyword_fallback";
  distanceMeters: number | null;
  distanceScore: number;
  compValueCents: number;
  dealMarginCents: number;
  valueScore: number;
  strictnessThreshold: number;
  firstParty: boolean;
  explanation: string;
  components: Record<string, unknown>;
};

function money(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

export type FulfillmentFit = {
  feasible: boolean;
  blockers: string[];
  userEffortScore: number;
  totalFeeCents: number;
  summary: string;
};

export function assessWorth(input: WorthInput): WorthAssessment | undefined {
  const keyword = keywordFit(input.want, input.listing);
  const hasTextualEvidence = keyword.exactPhrase || keyword.matchedTerms.length > 0 || input.semanticSimilarity != null;
  if (!hasTextualEvidence) return undefined;

  const semantic = typeof input.semanticSimilarity === "number" && Number.isFinite(input.semanticSimilarity)
    ? clamp01(input.semanticSimilarity)
    : null;
  const hasLexicalMatch = keyword.exactPhrase || keyword.matchedTerms.length > 0;
  const fitScore = roundScore(clamp01(
    semantic === null
      ? keyword.score
      : hasLexicalMatch
        ? Math.max(semantic, semantic * 0.65 + keyword.score * 0.35)
        : semantic
  ));
  const digital = listingIsDigital(input.listing);
  const distanceMeters = input.distanceMeters ?? null;
  let distanceScore = 0.9;
  if (digital) distanceScore = 1;
  else if (distanceMeters !== null) {
    const ratio = clamp01(distanceMeters / wantRadiusMeters(input.want));
    distanceScore = roundScore(1 - ratio * 0.45);
  }

  const fairLow = input.listing.fairValueLowCents ?? 0;
  const fairHigh = input.listing.fairValueHighCents ?? 0;
  const compValueCents = fairLow > 0 && fairHigh > 0
    ? Math.round((fairLow + fairHigh) / 2)
    : Math.max(fairLow, fairHigh);
  // Value estimation was removed from the judge — compValueCents stays 0 until
  // the producer comp channel exists; the minValue filter only bites when a
  // comp estimate is actually present.
  const minValueCents = input.want.minValueCents ?? 0;
  if (minValueCents > 0 && compValueCents > 0 && compValueCents < minValueCents) return undefined;
  const askPriceCents = input.listing.askPriceCents;
  const dealMarginCents = Math.max(0, compValueCents - askPriceCents);
  const valueScore = compValueCents > 0
    ? askPriceCents === 0
      ? roundScore(clamp01(0.35 + 0.65 * Math.min(1, Math.log1p(compValueCents / 100) / Math.log1p(500))))
      : roundScore(clamp01(0.25 + dealMarginCents / Math.max(compValueCents, 1)))
    : askPriceCents === 0 ? 0.5 : 0.25;

  const fulfillmentPenalty = input.fulfillment ? roundScore(input.fulfillment.userEffortScore * 0.1) : 0;
  const score = roundScore(clamp01(fitScore * 0.7 + distanceScore * 0.15 + valueScore * 0.15 - fulfillmentPenalty));
  const strictnessThreshold = strictnessThresholdFor(input.want.strictnessTier, input.policyThreshold);
  if (score < strictnessThreshold) return undefined;

  const distanceText = digital
    ? "digital delivery"
    : distanceMeters !== null
      ? `${(distanceMeters / 1609.344).toFixed(1)} mi away`
      : "location flexible";
  const valueText = compValueCents > 0 ? `~${money(compValueCents)} comp value` : "comp value not yet estimated";
  const priceText = askPriceCents === 0 ? "free" : `listed at ${money(askPriceCents)}`;
  const explanation = `Matches your “${input.want.query}” want (${fitScore.toFixed(2)} fit), ${distanceText}, ${valueText}, ${priceText}.`;
  const firstParty = listingIsFirstParty(input.listing);

  return {
    score,
    fitScore,
    keywordScore: keyword.score,
    semanticSimilarity: semantic,
    scoringMode: semantic === null ? "keyword_fallback" : "semantic",
    distanceMeters,
    distanceScore,
    compValueCents,
    dealMarginCents,
    valueScore,
    strictnessThreshold,
    firstParty,
    explanation,
    components: {
      fitScore,
      semanticSimilarity: semantic,
      keywordScore: keyword.score,
      keywordOverlap: keyword.overlap,
      matchedTerms: keyword.matchedTerms,
      exactPhrase: keyword.exactPhrase,
      categoryMatch: keyword.categoryMatch,
      scoringMode: semantic === null ? "keyword_fallback" : "semantic",
      distanceMeters,
      distanceScore,
      digital,
      compValueCents,
      minValueCents,
      minValueMet: minValueCents === 0 || compValueCents >= minValueCents,
      askPriceCents,
      dealMarginCents,
      valueScore,
      strictnessThreshold,
      firstParty,
      sourceKind: input.listing.sourceKind ?? null,
      ...(input.fulfillment ? {
        fulfillmentFeasible: input.fulfillment.feasible,
        fulfillmentEffort: input.fulfillment.userEffortScore,
        fulfillmentFeeCents: input.fulfillment.totalFeeCents,
        fulfillmentSummary: input.fulfillment.summary,
        fulfillmentBlockers: input.fulfillment.blockers
      } : {})
    }
  };
}
