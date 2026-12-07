import type { Listing } from "@hoardr/contracts";
import type { DedupeConfig } from "./config.js";

export type DedupeFacts = {
  title: string;
  category?: string | undefined;
  neighborhood?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  observedAt: string;
  phash?: string | undefined;
  dhash?: string | undefined;
};

export type Tier2DedupeDecision = {
  duplicate: boolean;
  score: number;
  reasons: string[];
  titleSimilarity: number;
  phashHamming?: number | undefined;
  dhashHamming?: number | undefined;
  geoDistanceMeters?: number | undefined;
};

const titleStopWords = new Set(["free", "the", "a", "an", "and", "or", "of", "for", "in", "on", "at", "to", "with", "curb", "pickup", "pick", "up"]);

export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function titleTokens(title: string): Set<string> {
  return new Set(normalizeTitle(title).split(" ").filter((token) => token.length > 1 && !titleStopWords.has(token)));
}

export function normalizedTitleSimilarity(left: string, right: string): number {
  const leftTokens = titleTokens(left);
  const rightTokens = titleTokens(right);
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    const normalizedLeft = normalizeTitle(left);
    const normalizedRight = normalizeTitle(right);
    return normalizedLeft.length > 0 && normalizedLeft === normalizedRight ? 1 : 0;
  }
  let intersection = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) intersection += 1;
  const union = leftTokens.size + rightTokens.size - intersection;
  const jaccard = intersection / union;
  const containment = intersection / Math.min(leftTokens.size, rightTokens.size);
  return Math.max(jaccard, containment * 0.9);
}

function hexBits(hex: string): string | undefined {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length === 0 || hex.length > 16) return undefined;
  return BigInt(`0x${hex}`).toString(2).padStart(hex.length * 4, "0");
}

export function hammingDistanceHex(left: string | undefined, right: string | undefined): number | undefined {
  if (!left || !right) return undefined;
  const leftBits = hexBits(left);
  const rightBits = hexBits(right);
  if (!leftBits || !rightBits || leftBits.length !== rightBits.length) return undefined;
  let distance = 0;
  for (let index = 0; index < leftBits.length; index += 1) if (leftBits[index] !== rightBits[index]) distance += 1;
  return distance;
}

export function haversineMeters(left: { latitude: number; longitude: number }, right: { latitude: number; longitude: number }): number {
  const earthRadiusMeters = 6_371_000;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(right.latitude - left.latitude);
  const dLon = radians(right.longitude - left.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(left.latitude)) * Math.cos(radians(right.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function hasCoordinates(facts: DedupeFacts): facts is DedupeFacts & { latitude: number; longitude: number } {
  return typeof facts.latitude === "number" && typeof facts.longitude === "number";
}

function withinTimeBucket(leftIso: string, rightIso: string, hours: number): boolean {
  const left = new Date(leftIso).getTime();
  const right = new Date(rightIso).getTime();
  if (Number.isNaN(left) || Number.isNaN(right)) return true;
  return Math.abs(left - right) <= hours * 60 * 60 * 1000;
}

function sameNeighborhood(left: string | undefined, right: string | undefined): boolean | undefined {
  if (!left || !right) return undefined;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return normalize(left) === normalize(right);
}

export function evaluateTier2Duplicate(candidate: DedupeFacts, existing: DedupeFacts, config: DedupeConfig): Tier2DedupeDecision {
  const reasons: string[] = [];
  const titleSimilarity = normalizedTitleSimilarity(candidate.title, existing.title);
  const phashHamming = hammingDistanceHex(candidate.phash, existing.phash);
  const dhashHamming = hammingDistanceHex(candidate.dhash, existing.dhash);
  const imageClose = (phashHamming !== undefined && phashHamming <= config.phashMaxHamming)
    || (dhashHamming !== undefined && dhashHamming <= config.dhashMaxHamming);
  if (imageClose) reasons.push("image_hash_close");

  let geoDistanceMeters: number | undefined;
  let geoClose: boolean | undefined;
  if (hasCoordinates(candidate) && hasCoordinates(existing)) {
    geoDistanceMeters = haversineMeters(candidate, existing);
    geoClose = geoDistanceMeters <= config.geoBucketMeters;
  } else {
    geoClose = sameNeighborhood(candidate.neighborhood, existing.neighborhood);
  }
  if (geoClose === true) reasons.push("geo_or_neighborhood_close");
  const geoAllowsMatch = geoClose === true || (geoClose === undefined && imageClose);
  const timeClose = withinTimeBucket(candidate.observedAt, existing.observedAt, config.timeBucketHours);
  if (timeClose) reasons.push("time_close");
  const categoryCompatible = !candidate.category || !existing.category || candidate.category === existing.category;
  if (categoryCompatible) reasons.push("category_compatible");

  const imageBackedDuplicate = imageClose && titleSimilarity >= config.titleSimilarityWithImage && geoAllowsMatch;
  const strongTitleDuplicate = titleSimilarity >= config.strongTitleSimilarity && geoClose === true;
  // Identical photos are identity evidence that does not decay: a repost weeks
  // later reusing the same images is the same item, and rescuing the cluster's
  // freshness is exactly why the match must not be time-bounded. Title-only
  // matches stay time-bounded — the same words describing a different physical
  // item is a real coincidence class.
  const duplicate = categoryCompatible && (imageBackedDuplicate || (timeClose && strongTitleDuplicate));
  const imageScore = imageClose ? 0.45 : 0;
  const geoScore = geoClose === true ? 0.15 : geoClose === undefined ? 0.05 : 0;
  const score = Math.min(1, titleSimilarity * 0.4 + imageScore + geoScore + (timeClose ? 0.05 : 0));
  return {
    duplicate,
    score: Number(score.toFixed(4)),
    reasons,
    titleSimilarity: Number(titleSimilarity.toFixed(4)),
    ...(phashHamming !== undefined ? { phashHamming } : {}),
    ...(dhashHamming !== undefined ? { dhashHamming } : {}),
    ...(geoDistanceMeters !== undefined ? { geoDistanceMeters: Math.round(geoDistanceMeters) } : {})
  };
}

function stringAttribute(attributes: Record<string, unknown>, key: string): string | undefined {
  const value = attributes[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function dedupeFactsFromListing(listing: Listing, primaryPhoto?: { phash?: string | undefined; dhash?: string | undefined }): DedupeFacts {
  return {
    title: listing.title,
    ...(listing.category ? { category: listing.category } : {}),
    ...(listing.neighborhood ? { neighborhood: listing.neighborhood } : {}),
    ...(listing.latitude !== undefined ? { latitude: listing.latitude } : {}),
    ...(listing.longitude !== undefined ? { longitude: listing.longitude } : {}),
    observedAt: listing.lastSeenAt,
    phash: stringAttribute(listing.attributesJson, "imagePhash") ?? primaryPhoto?.phash,
    dhash: stringAttribute(listing.attributesJson, "imageDhash") ?? primaryPhoto?.dhash
  };
}

export function dedupeFactsFromIngestCandidate(input: {
  title: string;
  category?: string | undefined;
  neighborhood?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  observedAt: string;
  attributesJson: Record<string, unknown>;
}): DedupeFacts {
  return {
    title: input.title,
    ...(input.category ? { category: input.category } : {}),
    ...(input.neighborhood ? { neighborhood: input.neighborhood } : {}),
    ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
    ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
    observedAt: input.observedAt,
    phash: stringAttribute(input.attributesJson, "imagePhash"),
    dhash: stringAttribute(input.attributesJson, "imageDhash")
  };
}

export function chooseBestTier2Duplicate(candidate: DedupeFacts, existing: Array<{ id: string; clusterId: string; facts: DedupeFacts }>, config: DedupeConfig) {
  let best: { id: string; clusterId: string; decision: Tier2DedupeDecision } | undefined;
  for (const listing of existing) {
    const decision = evaluateTier2Duplicate(candidate, listing.facts, config);
    if (!decision.duplicate) continue;
    if (!best || decision.score > best.decision.score) best = { id: listing.id, clusterId: listing.clusterId, decision };
  }
  return best;
}
