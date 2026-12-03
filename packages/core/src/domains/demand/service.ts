import { randomUUID } from "node:crypto";
import { MandateSchema, type Listing, type Match, type Want } from "@hoardr/contracts";

export type DeclareWantServiceInput = {
  query: string;
  category?: string | undefined;
  strictnessTier?: Want["strictnessTier"] | undefined;
  maxPriceCents?: number | undefined;
  mandateJson?: Record<string, unknown> | undefined;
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
  listMatchesForUser(userId: string, limit: number): Promise<MatchWithContext[]>;
};

const STOPWORDS = new Set(["and", "the", "for", "with", "free", "want", "needed", "need", "item"]);

function tokens(value: string): string[] {
  return value.toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.length > 3 && part.endsWith("s") ? part.slice(0, -1) : part)
    .filter((part) => part.length >= 3 && !STOPWORDS.has(part));
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

export function scoreWantAgainstListing(want: Want, listing: Listing): { score: number; explanation: string } | undefined {
  if (listing.status !== "ACTIVE" || listing.quantityRemaining <= 0) return undefined;
  if (listing.ownerUserId && listing.ownerUserId === want.userId) return undefined;
  if (listing.askPriceCents > want.maxPriceCents) return undefined;
  if (want.category && listing.category && want.category.toLowerCase() !== listing.category.toLowerCase()) return undefined;

  const query = want.query.trim().toLowerCase();
  const listingText = [listing.title, listing.description, listing.category, listing.neighborhood].filter(Boolean).join(" ").toLowerCase();
  const wantTokens = tokens(want.query);
  const listingTokens = new Set(tokens(listingText));
  const matched = wantTokens.filter((part) => listingTokens.has(part) || listingText.includes(part));
  const exactPhrase = query.length >= 3 && listingText.includes(query);
  if (!exactPhrase && matched.length === 0) return undefined;

  const overlap = wantTokens.length ? matched.length / wantTokens.length : 0;
  let score = exactPhrase ? 0.82 : 0.38 + overlap * 0.42;
  if (want.category && listing.category && want.category.toLowerCase() === listing.category.toLowerCase()) score += 0.08;
  if (listing.askPriceCents === 0) score += 0.04;
  score = roundScore(Math.min(0.95, score));
  if (score < 0.5) return undefined;

  const why = exactPhrase
    ? `exactly matches your “${want.query}” want`
    : `matches ${matched.join(", ")} from your “${want.query}” want`;
  const price = listing.askPriceCents === 0 ? "it is free" : `it is within your $${(want.maxPriceCents / 100).toFixed(0)} cap`;
  const place = listing.neighborhood ? ` in ${listing.neighborhood}` : "";
  return {
    score,
    explanation: `Worth a look because it ${why}, ${price}${place}.`
  };
}

export class DemandService {
  constructor(private readonly repository: DemandRepository) {}

  async declareWant(userId: string, input: DeclareWantServiceInput): Promise<Want> {
    const now = new Date().toISOString();
    const mandateJson = MandateSchema.parse(input.mandateJson ?? {});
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
      updatedAt: now
    } as Want;
    await this.repository.insertWant(want);
    return want;
  }

  async listWantsForUser(userId: string): Promise<Want[]> {
    return this.repository.listWantsForUser(userId);
  }

  async listMatchesForUser(userId: string, limit = 30): Promise<MatchWithContext[]> {
    return this.repository.listMatchesForUser(userId, limit);
  }

  async matchWantAgainstActiveListings(want: Want): Promise<Match[]> {
    const listings = await this.repository.listActiveListings(100);
    const created: Match[] = [];
    for (const listing of listings) {
      const scored = scoreWantAgainstListing(want, listing);
      if (!scored) continue;
      const now = new Date().toISOString();
      const match: Match = {
        id: `mtc_${randomUUID()}`,
        wantId: want.id,
        listingId: listing.id,
        status: "CANDIDATE",
        score: scored.score,
        worthExplanation: scored.explanation,
        createdAt: now,
        updatedAt: now
      } as Match;
      if (await this.repository.insertMatchIgnore(match)) created.push(match);
    }
    return created;
  }

  async matchListingAgainstWants(listing: Listing): Promise<Match[]> {
    const wants = await this.repository.listActiveWants();
    const created: Match[] = [];
    for (const want of wants) {
      const scored = scoreWantAgainstListing(want, listing);
      if (!scored) continue;
      const now = new Date().toISOString();
      const match: Match = {
        id: `mtc_${randomUUID()}`,
        wantId: want.id,
        listingId: listing.id,
        status: "CANDIDATE",
        score: scored.score,
        worthExplanation: scored.explanation,
        createdAt: now,
        updatedAt: now
      } as Match;
      if (await this.repository.insertMatchIgnore(match)) created.push(match);
    }
    return created;
  }
}
