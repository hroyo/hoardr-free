/** `domains/feed` — pure ranking for the serendipity feed (plan 21 §4).
 * No DB handles, no HTTP: the route hydrates candidates/profile/states and
 * every score is a read-time derivative — state stores milestones, never
 * verdicts (rankerVersion travels in responses, not on rows). */

export type FeedCandidate = {
  listingId: string;
  /** ISO timestamp — freshness drives both universal base and the
   * availability-risk scaler (audit §3.10: freshness is a proxy for
   * "still there," not a score of the item itself). */
  createdAt: string;
  distanceMeters?: number | undefined;
  /** The countableTags surface — judge attrs + Tier-1.5 desire mirror
   * (dealShock/scrollStopper/aestheticStyles/requires…). */
  attrs: Record<string, unknown>;
};

/** The user's taste slice — the same shapes the ledger persists
 * (tagWeightsJson + physicsJson). `lacks`/`owns` live under physics. */
export type FeedProfileSlice = {
  tagWeights: Record<string, { pos: number; neg: number; sat?: number | undefined }>;
  physics: Record<string, unknown>;
};

/** Milestone state per listing — the user_listing_state row, slimmed to what
 * ranking reads. Passed/suppressed sink to the tail, never removed. */
export type FeedListingState = {
  seenCount: number;
  seenMs: number;
  openedAt: string | null;
  savedAt: string | null;
  passedAt: string | null;
  claimedAt: string | null;
  suppressedAt: string | null;
};

export type FeedContext = {
  userId: string;
  now: Date;
};

/** Per-outcome estimate with its reasons — independent estimators so a future
 * model scorer replaces ONE, not the ranker (plan 21 §4). The five outcomes
 * are a funnel (open → save → claim → regret, not parallel votes — audit
 * §3.2); v1 keeps the weighted sum, names preserve conditional semantics:
 * `save` reads "likely to save given open." */
export type Estimate = { score: number; reasons: string[] };

export type RankedRow = {
  listingId: string;
  order: number;
  score: number;
  components: {
    universal: number;
    open: number;
    save: number;
    claim: number;
    pass: number;
    regret: number;
    availability: number;
    feasibility: number;
    diversity: number;
  };
  wildcard: boolean;
  /** ~5% of wildcard slots are genuinely random — the control group that
   * makes personalization lift measurable (audit §3.11). */
  wildcardControl: boolean;
  reasons: string[];
};

export type RankResult = {
  rankerVersion: string;
  rows: RankedRow[];
};
