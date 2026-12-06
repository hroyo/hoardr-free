export type NeedsReviewRescueCandidate = {
  listingId: string;
  verdictId: string;
  judgedAt: string;
  tier1Status: string;
  verdictPhotoCount: number;
  currentPhotoCount: number;
};

export type NeedsReviewRescueSelection = NeedsReviewRescueCandidate & {
  dueReasons: Array<"photo_evidence_changed" | "gateway_recovery" | "rescue_interval_elapsed">;
  priority: number;
};

function ms(value: string): number {
  return new Date(value).getTime();
}

/** Select the bounded next rescue batch deterministically. Photo/evidence changes jump the queue; otherwise the oldest limbo verdicts are re-examined only after the rescue interval so the sweep cannot spin hourly on permanent insufficient evidence. */
export function selectNeedsReviewRescueBatch(input: {
  candidates: NeedsReviewRescueCandidate[];
  now?: string;
  intervalHours: number;
  limit: number;
}): NeedsReviewRescueSelection[] {
  const nowMs = ms(input.now ?? new Date().toISOString());
  const retryBefore = nowMs - input.intervalHours * 60 * 60 * 1000;
  const selected: NeedsReviewRescueSelection[] = [];
  for (const candidate of input.candidates) {
    const dueReasons: NeedsReviewRescueSelection["dueReasons"] = [];
    if (candidate.currentPhotoCount !== candidate.verdictPhotoCount) dueReasons.push("photo_evidence_changed");
    const judgedAtMs = ms(candidate.judgedAt);
    const intervalElapsed = Number.isFinite(judgedAtMs) && judgedAtMs <= retryBefore;
    if ((candidate.tier1Status === "degraded" || candidate.tier1Status === "skipped_cost_breaker") && intervalElapsed) dueReasons.push("gateway_recovery");
    if (intervalElapsed) dueReasons.push("rescue_interval_elapsed");
    if (dueReasons.length === 0) continue;
    const priority = dueReasons.includes("photo_evidence_changed") ? 0 : dueReasons.includes("gateway_recovery") ? 1 : 2;
    selected.push({ ...candidate, dueReasons, priority });
  }
  return selected.sort((left, right) =>
    left.priority - right.priority
    || ms(left.judgedAt) - ms(right.judgedAt)
    || left.listingId.localeCompare(right.listingId)
  ).slice(0, input.limit);
}
