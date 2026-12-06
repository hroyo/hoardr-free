import { describe, expect, it } from "vitest";
import { selectNeedsReviewRescueBatch, type NeedsReviewRescueCandidate } from "./rescue.js";

function candidate(overrides: Partial<NeedsReviewRescueCandidate>): NeedsReviewRescueCandidate {
  return {
    listingId: "lst_a",
    verdictId: "ver_a",
    judgedAt: "2026-01-01T00:00:00.000Z",
    tier1Status: "completed",
    verdictPhotoCount: 0,
    currentPhotoCount: 0,
    ...overrides
  };
}

describe("selectNeedsReviewRescueBatch", () => {
  it("prioritizes photo evidence changes, then degraded gateway recovery, then aged limbo deterministically", () => {
    const selected = selectNeedsReviewRescueBatch({
      now: "2026-01-02T00:00:00.000Z",
      intervalHours: 6,
      limit: 10,
      candidates: [
        candidate({ listingId: "lst_aged", verdictId: "ver_aged", judgedAt: "2026-01-01T12:00:00.000Z" }),
        candidate({ listingId: "lst_photo", verdictId: "ver_photo", judgedAt: "2026-01-01T23:30:00.000Z", currentPhotoCount: 1 }),
        candidate({ listingId: "lst_gateway", verdictId: "ver_gateway", judgedAt: "2026-01-01T10:00:00.000Z", tier1Status: "degraded" }),
        candidate({ listingId: "lst_recent", verdictId: "ver_recent", judgedAt: "2026-01-01T21:00:00.000Z" })
      ]
    });
    expect(selected.map((entry) => entry.listingId)).toEqual(["lst_photo", "lst_gateway", "lst_aged"]);
    expect(selected[0]?.dueReasons).toEqual(["photo_evidence_changed"]);
    expect(selected[1]?.dueReasons).toEqual(["gateway_recovery", "rescue_interval_elapsed"]);
  });

  it("does not spin on recent unchanged needs_review verdicts and respects the batch limit", () => {
    const selected = selectNeedsReviewRescueBatch({
      now: "2026-01-02T00:00:00.000Z",
      intervalHours: 6,
      limit: 1,
      candidates: [
        candidate({ listingId: "lst_recent", judgedAt: "2026-01-01T23:00:00.000Z" }),
        candidate({ listingId: "lst_old_b", judgedAt: "2026-01-01T01:00:00.000Z" }),
        candidate({ listingId: "lst_old_a", judgedAt: "2026-01-01T00:00:00.000Z" })
      ]
    });
    expect(selected.map((entry) => entry.listingId)).toEqual(["lst_old_a"]);
  });
});
