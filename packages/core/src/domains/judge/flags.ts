/**
 * Listing audit flags (plan 22) — the flag → queue → resolve-and-diff loop.
 * A developer flags a listing whose classification looks wrong; the flag
 * freezes a snapshot of what the pipeline believed at flag time; resolving
 * re-judges and records the diff — labeled calibration evidence.
 *
 * Pure helpers live here so routes and tests share the same snapshot/diff
 * semantics. Table: `listing_flags` (schema/judge.ts). Repository: flag
 * methods on `SqlJudgeRepository`.
 */

export type ListingFlagReason = "wrong_category" | "missing_canonical" | "needs_audit" | "other";
export type ListingFlagStatus = "open" | "resolved" | "dismissed";
export const LISTING_FLAG_REASONS: readonly ListingFlagReason[] = ["wrong_category", "missing_canonical", "needs_audit", "other"];

/** Frozen AT FLAG TIME — what the pipeline believed when a human said it was
 * wrong. Resolving without this snapshot would erase the evidence. */
export interface ListingFlagSnapshot {
  rawCategory: string | null;
  canonicalCategory: string | null;
  catalogProjection: Record<string, unknown> | null;
  verdict: string | null;
  confidence: number | null;
  policyVersionId: string | null;
  flaggedAt: string;
}

/** Written at resolve. `newVerdict`/`newConfidence`/`newPolicyVersionId` and
 * the diff fields are only present for `resolved` (a dismiss is a minimal
 * row: resolvedBy/resolvedAt/note). */
export interface ListingFlagResolution {
  resolvedBy: string;
  resolvedAt: string;
  note?: string;
  newVerdict?: string;
  newConfidence?: number;
  newPolicyVersionId?: string;
  verdictChanged?: boolean;
  projectionChanged?: boolean;
  diffSummary?: string;
}

export interface ListingFlag {
  id: string;
  listingId: string;
  flaggerId: string;
  reason: ListingFlagReason;
  note: string | null;
  snapshotJson: ListingFlagSnapshot;
  status: ListingFlagStatus;
  resolutionJson: ListingFlagResolution | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** Minimal shapes so the helpers stay injectable — routes pass the domain
 * `Listing`/`JudgeVerdictRecord`; tests pass literals. */
export interface FlagSnapshotListing {
  category?: string | null | undefined;
  canonicalCategory?: string | null | undefined;
  catalogProjection?: Record<string, unknown> | null | undefined;
}

export interface FlagSnapshotVerdict {
  verdict: string;
  confidence: number;
  policyVersionId: string;
}

export function buildFlagSnapshot(
  listing: FlagSnapshotListing,
  verdict: FlagSnapshotVerdict | undefined,
  flaggedAt = new Date().toISOString()
): ListingFlagSnapshot {
  return {
    rawCategory: listing.category ?? null,
    canonicalCategory: listing.canonicalCategory ?? null,
    catalogProjection: listing.catalogProjection ?? null,
    verdict: verdict?.verdict ?? null,
    confidence: verdict?.confidence ?? null,
    policyVersionId: verdict?.policyVersionId ?? null,
    flaggedAt
  };
}

/** Compute the resolve-time diff vs the flag-time snapshot. `diffSummary`
 * ALWAYS names both policyVersionIds — the diff is only meaningful across a
 * policy change; a same-policy resolve legitimately yields no change and the
 * summary must say so rather than pretend a lesson was learned. */
export function diffFlagResolution(input: {
  snapshot: ListingFlagSnapshot;
  newVerdict: FlagSnapshotVerdict;
  newCatalogProjection: Record<string, unknown> | null;
  resolvedBy: string;
  note?: string;
  resolvedAt?: string;
}): ListingFlagResolution {
  const { snapshot, newVerdict, newCatalogProjection } = input;
  const flagPolicy = snapshot.policyVersionId ?? "none";
  const verdictChanged = snapshot.verdict !== newVerdict.verdict;
  const projectionChanged = JSON.stringify(snapshot.catalogProjection ?? null) !== JSON.stringify(newCatalogProjection ?? null);
  const changes: string[] = [];
  if (verdictChanged) changes.push(`verdict ${snapshot.verdict ?? "none"}→${newVerdict.verdict}`);
  if (snapshot.confidence !== newVerdict.confidence) changes.push(`confidence ${snapshot.confidence ?? "none"}→${newVerdict.confidence}`);
  if (projectionChanged) changes.push("catalog projection changed");
  const changeText = changes.length > 0 ? changes.join("; ") : "no change";
  const policyNote = flagPolicy === newVerdict.policyVersionId
    ? "same policy — diff reflects the fix, not a policy change"
    : "across policy versions";
  return {
    resolvedBy: input.resolvedBy,
    resolvedAt: input.resolvedAt ?? new Date().toISOString(),
    ...(input.note ? { note: input.note } : {}),
    newVerdict: newVerdict.verdict,
    newConfidence: newVerdict.confidence,
    newPolicyVersionId: newVerdict.policyVersionId,
    verdictChanged,
    projectionChanged,
    diffSummary: `${changeText} [policy ${flagPolicy} → ${newVerdict.policyVersionId}; ${policyNote}]`
  };
}
