import { describe, expect, it } from "vitest";
import { buildFlagSnapshot, diffFlagResolution, type ListingFlagSnapshot } from "./flags.js";

const listing = {
  category: "baby-kids",
  canonicalCategory: "outdoor.bike",
  catalogProjection: { itemType: "bicycle", condition: "fair" }
};

const verdict = { verdict: "keeper", confidence: 0.68, policyVersionId: "pol_a" };

describe("buildFlagSnapshot", () => {
  it("freezes raw category, projection, and verdict fields at flag time", () => {
    const snapshot = buildFlagSnapshot(listing, verdict, "2026-12-15T00:00:00Z");
    expect(snapshot).toEqual({
      rawCategory: "baby-kids",
      canonicalCategory: "outdoor.bike",
      catalogProjection: { itemType: "bicycle", condition: "fair" },
      verdict: "keeper",
      confidence: 0.68,
      policyVersionId: "pol_a",
      flaggedAt: "2026-12-15T00:00:00Z"
    });
  });

  it("handles an unjudged listing honestly — nulls, not invented values", () => {
    const snapshot = buildFlagSnapshot({ category: "furniture" }, undefined);
    expect(snapshot.verdict).toBeNull();
    expect(snapshot.confidence).toBeNull();
    expect(snapshot.policyVersionId).toBeNull();
    expect(snapshot.rawCategory).toBe("furniture");
  });
});

const snapshot: ListingFlagSnapshot = buildFlagSnapshot(listing, verdict, "2026-12-15T00:00:00Z");

describe("diffFlagResolution", () => {
  it("records the verdict change and names BOTH policy versions", () => {
    const resolution = diffFlagResolution({
      snapshot,
      newVerdict: { verdict: "reject", confidence: 0.91, policyVersionId: "pol_b" },
      newCatalogProjection: { itemType: "motorcycle", condition: "fair" },
      resolvedBy: "usr_founder"
    });
    expect(resolution.verdictChanged).toBe(true);
    expect(resolution.projectionChanged).toBe(true);
    expect(resolution.newVerdict).toBe("reject");
    expect(resolution.diffSummary).toContain("pol_a");
    expect(resolution.diffSummary).toContain("pol_b");
    expect(resolution.diffSummary).toContain("keeper→reject");
    expect(resolution.diffSummary).toContain("across policy versions");
  });

  it("same-policy resolve says so honestly instead of pretending a lesson", () => {
    const resolution = diffFlagResolution({
      snapshot,
      newVerdict: { verdict: "keeper", confidence: 0.68, policyVersionId: "pol_a" },
      newCatalogProjection: listing.catalogProjection,
      resolvedBy: "usr_founder"
    });
    expect(resolution.verdictChanged).toBe(false);
    expect(resolution.projectionChanged).toBe(false);
    expect(resolution.diffSummary).toContain("no change");
    expect(resolution.diffSummary).toContain("pol_a → pol_a");
    expect(resolution.diffSummary).toContain("same policy");
  });

  it("catches a projection-only change (same verdict, corrected extraction)", () => {
    const resolution = diffFlagResolution({
      snapshot,
      newVerdict: { verdict: "keeper", confidence: 0.70, policyVersionId: "pol_a" },
      newCatalogProjection: { itemType: "motorcycle", condition: "fair" },
      resolvedBy: "usr_founder"
    });
    expect(resolution.verdictChanged).toBe(false);
    expect(resolution.projectionChanged).toBe(true);
    expect(resolution.diffSummary).toContain("catalog projection changed");
  });
});
