import { describe, expect, it } from "vitest";
import {
  applyMatchOutcome,
  applyPileSignal,
  applyWantDeclared,
  countableTags,
  emptyTasteProfile,
  MAX_TASTE_SIGNALS
} from "./taste-ledger.js";

const MCM_ATTRS = { itemType: "furniture.storage", material: "solid_wood", eraStyle: "mid_century", brand: "lane" };
const TOOL_ATTRS = { itemType: "tools_diy.saw", material: "metal" };

describe("countableTags", () => {
  it("derives enumerable dimension:value tags and skips unknown facets", () => {
    const tags = countableTags(MCM_ATTRS);
    expect(tags).toContain("canonical_category:furniture");
    expect(tags).toContain("subcategory:storage");
    expect(tags).toContain("material:solid_wood");
    expect(tags).toContain("era_style:mid_century");
    expect(tags).toContain("brand:lane");
    expect(countableTags({ material: "unknown", sizeClass: "car_fit" })).toEqual([]);
    expect(countableTags(null)).toEqual([]);
  });

  it("counts the live friction keys the projection actually emits", () => {
    // Regression pin for the renovation/renovationEffort key mismatch — the
    // projection emits renovationEffort, so the ledger must read exactly that.
    const tags = countableTags({ cleanability: "machine_washable", renovationEffort: "zero_work" });
    expect(tags).toContain("cleanability:machine_washable");
    expect(tags).toContain("renovation_effort:zero_work");
  });
});

describe("applyPileSignal", () => {
  it("folds tapped-listing tags positively and advances the cursor idempotently", () => {
    const doc = emptyTasteProfile();
    expect(applyPileSignal(doc, { listingId: "lst_1", ts: 1000 }, ["canonical_category:furniture", "era_style:mid_century"])).toBe(true);
    expect(doc.tagWeightsJson["era_style:mid_century"]?.pos).toBe(1);
    expect(doc.updatedSignalCursor).toBe("1000");
    // replayed event at/before the cursor is dropped
    expect(applyPileSignal(doc, { listingId: "lst_1", ts: 1000 }, ["canonical_category:furniture"])).toBe(false);
    expect(applyPileSignal(doc, { listingId: "lst_1", ts: 900 }, ["canonical_category:furniture"])).toBe(false);
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.pos).toBe(1);
  });

  it("gem taps double the positive weight", () => {
    const doc = emptyTasteProfile();
    applyPileSignal(doc, { listingId: "lst_1", gem: true, ts: 500 }, ["material:leather"]);
    expect(doc.tagWeightsJson["material:leather"]?.pos).toBe(2);
  });
});

describe("applyMatchOutcome", () => {
  it("routes reasons: style reasons hit style tags only, physics reasons hit physics dials only", () => {
    const doc = emptyTasteProfile();
    const tags = ["canonical_category:furniture", "subcategory:storage", "era_style:mid_century"];
    applyMatchOutcome(doc, { matchId: "mtc_1", outcome: "passed", reason: "not_my_style", listingId: "lst_1", tags, at: "2026-01-01T00:00:00Z" });
    expect(doc.tagWeightsJson["canonical_category:furniture"]).toBeUndefined();
    expect(doc.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3);

    applyMatchOutcome(doc, { matchId: "mtc_2", outcome: "passed", reason: "too_far_or_heavy", listingId: "lst_2", tags, at: "2026-01-01T00:01:00Z" });
    expect(doc.physicsJson.logisticsBias).toBe(0.05);
    expect(doc.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3);

    applyMatchOutcome(doc, { matchId: "mtc_3", outcome: "passed", reason: "bad_condition", listingId: "lst_3", tags, at: "2026-01-01T00:02:00Z" });
    expect(doc.physicsJson.conditionBias).toBe(0.05);
  });

  it("records saturation without penalizing taste on already_have", () => {
    const doc = emptyTasteProfile();
    applyMatchOutcome(doc, { matchId: "mtc_1", outcome: "passed", reason: "already_have", listingId: "lst_1", tags: ["canonical_category:furniture", "era_style:mid_century"], at: "2026-01-01T00:00:00Z" });
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.sat).toBe(1);
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.neg ?? 0).toBe(0);
    expect(doc.tagWeightsJson["era_style:mid_century"]).toBeUndefined();
  });

  it("folds claims strongly positive and writes nothing on stale/expired", () => {
    const doc = emptyTasteProfile();
    applyMatchOutcome(doc, { matchId: "mtc_1", outcome: "claimed", listingId: "lst_1", tags: ["material:solid_wood"], at: "2026-01-01T00:00:00Z" });
    expect(doc.tagWeightsJson["material:solid_wood"]?.pos).toBe(6);
    applyMatchOutcome(doc, { matchId: "mtc_2", outcome: "dropped_stale", listingId: "lst_2", tags: ["material:metal"], at: "2026-01-01T00:01:00Z" });
    expect(doc.tagWeightsJson["material:metal"]).toBeUndefined();
  });

  it("never folds the same match outcome twice", () => {
    const doc = emptyTasteProfile();
    const input = { matchId: "mtc_1", outcome: "claimed" as const, listingId: "lst_1", tags: ["material:solid_wood"], at: "2026-01-01T00:00:00Z" };
    expect(applyMatchOutcome(doc, input)).toBe(true);
    expect(applyMatchOutcome(doc, input)).toBe(false);
    expect(doc.tagWeightsJson["material:solid_wood"]?.pos).toBe(6);
  });
});

describe("applyWantDeclared + signal cap", () => {
  it("adds positive affinity on the want's taxonomy tag", () => {
    const doc = emptyTasteProfile();
    applyWantDeclared(doc, { category: "Furniture", at: "2026-01-01T00:00:00Z" });
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.pos).toBe(2);
  });

  it("caps the signal log", () => {
    const doc = emptyTasteProfile();
    for (let i = 0; i < MAX_TASTE_SIGNALS + 10; i += 1) {
      applyPileSignal(doc, { listingId: `lst_${i}`, ts: i + 1 }, []);
    }
    expect(doc.signalsJson).toHaveLength(MAX_TASTE_SIGNALS);
    expect(doc.updatedSignalCursor).toBe(String(MAX_TASTE_SIGNALS + 10));
  });
});
