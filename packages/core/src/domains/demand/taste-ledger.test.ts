import { describe, expect, it } from "vitest";
import { CatalogProjectionAttributesSchema } from "@hoardr/contracts";
import {
  applyFeedInteraction,
  applyFeedUndo,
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

describe("applyFeedInteraction", () => {
  const TAGS = ["canonical_category:furniture", "subcategory:storage", "era_style:mid_century"];
  const AT = "2026-01-01T00:00:00Z";

  it("folds open +2, steer_more +1, save +3", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "open", listingId: "l1", tags: TAGS, at: AT });
    expect(doc.tagWeightsJson["era_style:mid_century"]?.pos).toBe(2);
    applyFeedInteraction(doc, { kind: "steer_more", listingId: "l2", tags: ["material:leather"], at: AT });
    expect(doc.tagWeightsJson["material:leather"]?.pos).toBe(1);
    applyFeedInteraction(doc, { kind: "save", listingId: "l3", tags: ["brand:lane"], at: AT });
    expect(doc.tagWeightsJson["brand:lane"]?.pos).toBe(3);
  });

  it("a silent pass folds nothing — not this one is not less like this", () => {
    const doc = emptyTasteProfile();
    const folds = applyFeedInteraction(doc, { kind: "pass", listingId: "l1", tags: TAGS, at: AT });
    expect(folds).toEqual([]);
    expect(doc.tagWeightsJson["era_style:mid_century"]).toBeUndefined();
    expect(doc.signalsJson.at(-1)?.kind).toBe("feed_interaction");
  });

  it("routes reasoned passes — style hits style tags, context writes declared lacks, never tag weights", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "pass", listingId: "l1", tags: TAGS, reason: "not_my_style", at: AT });
    expect(doc.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3);
    expect(doc.tagWeightsJson["canonical_category:furniture"]).toBeUndefined();

    const folds = applyFeedInteraction(doc, { kind: "pass", listingId: "l2", tags: TAGS, reason: "lacks_context", contextTags: ["fireplace"], at: AT });
    expect(doc.physicsJson.lacks).toEqual({ fireplace: AT });
    expect(folds[0]?.key).toBe("physics.lacks:fireplace");
    expect(folds[0]?.label).toBe("learned: no fireplace");
    expect(doc.tagWeightsJson["era_style:mid_century"]?.neg).toBe(3); // unchanged — lacks never touches style
  });

  it("claim saturates category tags when eligible, and skips sat when not (chairs pluralize)", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "claim", listingId: "l1", tags: TAGS, at: AT });
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.pos).toBe(6);
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.sat).toBe(1);
    expect(doc.tagWeightsJson["subcategory:storage"]?.sat).toBe(1);
    expect(doc.tagWeightsJson["era_style:mid_century"]?.sat ?? 0).toBe(0);

    const doc2 = emptyTasteProfile();
    applyFeedInteraction(doc2, { kind: "claim", listingId: "l2", tags: TAGS, satEligible: false, at: AT });
    expect(doc2.tagWeightsJson["canonical_category:furniture"]?.pos).toBe(6);
    expect(doc2.tagWeightsJson["canonical_category:furniture"]?.sat ?? 0).toBe(0);
  });

  it("claim on a dependent item infers owns probabilistically — consumables strongest, declared lacks veto", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "claim", listingId: "l1", tags: TAGS, dependencyClass: "consumable_for", contextTags: ["typewriter"], at: AT });
    expect(doc.physicsJson.owns).toEqual({ typewriter: 0.9 });

    applyFeedInteraction(doc, { kind: "claim", listingId: "l2", tags: TAGS, dependencyClass: "accessory_of", contextTags: ["piano"], at: AT });
    expect(doc.physicsJson.owns).toEqual({ typewriter: 0.9, piano: 0.5 });

    // a declared lack vetoes the inference outright
    applyFeedInteraction(doc, { kind: "pass", listingId: "l3", tags: TAGS, reason: "lacks_context", contextTags: ["fireplace"], at: AT });
    applyFeedInteraction(doc, { kind: "claim", listingId: "l4", tags: TAGS, dependencyClass: "accessory_of", contextTags: ["fireplace"], at: AT });
    expect(doc.physicsJson.owns).toEqual({ typewriter: 0.9, piano: 0.5 });
    // and claiming a dependent item after declaring a lack removes nothing from lacks
    expect(doc.physicsJson.lacks).toEqual({ fireplace: AT });
  });
});

describe("applyFeedUndo", () => {
  const TAGS = ["canonical_category:furniture", "subcategory:storage", "era_style:mid_century"];
  const AT = "2026-01-01T00:00:00Z";

  it("reverses the last interaction's tag folds and marks it undone", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "pass", listingId: "l1", tags: TAGS, reason: "not_my_style", at: AT });
    const folds = applyFeedUndo(doc, { listingId: "l1", at: "2026-01-01T00:01:00Z" });
    expect(doc.tagWeightsJson["era_style:mid_century"]?.neg).toBe(0);
    expect(folds.length).toBeGreaterThan(0);
    // second undo finds nothing un-undone — honest no-op
    expect(applyFeedUndo(doc, { listingId: "l1", at: "2026-01-01T00:02:00Z" })).toEqual([]);
  });

  it("deletes facts the interaction wrote — lacks and inferred owns", () => {
    const doc = emptyTasteProfile();
    applyFeedInteraction(doc, { kind: "pass", listingId: "l1", tags: TAGS, reason: "lacks_context", contextTags: ["fireplace"], at: AT });
    expect(doc.physicsJson.lacks).toEqual({ fireplace: AT });
    applyFeedUndo(doc, { listingId: "l1", at: "2026-01-01T00:01:00Z" });
    expect(doc.physicsJson.lacks).toEqual({});

    applyFeedInteraction(doc, { kind: "claim", listingId: "l2", tags: TAGS, dependencyClass: "consumable_for", contextTags: ["typewriter"], at: AT });
    applyFeedUndo(doc, { listingId: "l2", at: "2026-01-01T00:02:00Z" });
    expect(doc.physicsJson.owns).toEqual({});
    expect(doc.tagWeightsJson["canonical_category:furniture"]?.sat).toBe(0);
    expect(doc.tagWeightsJson["era_style:mid_century"]?.pos).toBe(0);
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

describe("attrs coverage — every enumerable key has a count-or-don't decision (plan 21 item 4)", () => {
  /**
   * The golden decision table. A new `CatalogProjectionAttributes` key that
   * lands without an entry fails CI — every enumerable facet must either emit
   * tag dimensions here or carry a documented reason for staying uncountable.
   */
  const COUNTED: Record<string, string[]> = {
    material: ["material"],
    cleanability: ["cleanability"],
    renovationEffort: ["renovation_effort"],
    cosmeticEffort: ["cosmetic_effort"],
    handoffSetting: ["handoff"],
    environmentExposure: ["environment"],
    itemOutdoors: ["item_outdoors"],
    functionalStatus: ["functional_status"],
    mechanicalOrPowered: ["mechanical_or_powered"],
    wearUndisclosed: ["wear_undisclosed"],
    secondaryKinds: ["secondary_kind"],
    photoQuality: ["photo_quality"],
    giftPitched: ["gift_pitched"],
    roomContext: ["room_context"],
    secondaryRoomContexts: ["room_context"],
    setupHiddenCost: ["setup_hidden_cost"],
    fragility: ["fragility"],
    brand: ["brand"],
    audienceInfantChild: ["audience"],
    audienceCollector: ["audience"],
    audienceProfessional: ["audience"],
    audienceSenior: ["audience"],
    audienceTeen: ["audience"],
    audiencePet: ["audience"],
    craftTier: ["craft_tier"],
    colorMood: ["color_mood"],
    fixPayoff: ["fix_payoff"],
    aestheticStyles: ["aesthetic_styles"],
    vibeTags: ["vibe"],
    dealShock: ["deal_shock"],
    scrollStopper: ["scroll_stopper"]
  };
  const NOT_COUNTED: Record<string, string> = {
    sizeClass: "logistics feasibility — estimator input, not taste",
    dimensionsCm: "continuous measure — not enumerable",
    quantityShape: "saturation semantics — claim→sat gating, not a tag",
    carryCrew: "logistics feasibility",
    weightClass: "logistics feasibility",
    infoGaps: "evidence quality — upstream dig-deeper UX",
    curbAlert: "listing mode, not a facet of the item",
    takeAllRequired: "logistics constraint",
    disassemblesStated: "logistics",
    deadlineUrgent: "timing, not taste",
    supplyModality: "item-kind semantics — future facet candidate, undecided",
    brandSource: "provenance of the brand field, not a preference",
    brandTier: "brand tag already captures the affinity",
    retailValueBand: "deal semantics — regret-estimator input",
    visualAppeal: "score dim — universal base, not a tag",
    scarcityFeel: "score dim — wildcard ranking, not a tag",
    appealBreadth: "score dim — wildcard ranking, not a tag",
    roomContexts: "desire-mirror array — dupes the counted room_context surface",
    lifeChapters: "audience semantics — who the item is for, not taste",
    apartmentFootprint: "feasibility constraint",
    qualityFlags: "regret/quality signal — estimator input",
    heroPhotoIndex: "presentation pointer — not a facet"
  };

  const FIXTURE = {
    sizeClass: "car_fit", dimensionsCm: { h: 100, w: 50, d: 40 },
    material: "solid_wood", quantityShape: "single_item", carryCrew: "one_person",
    weightClass: "liftable", cleanability: "wipe_or_dishwasher", renovationEffort: "zero_work",
    cosmeticEffort: "clean_only", handoffSetting: "porch", environmentExposure: "indoor",
    itemOutdoors: true, functionalStatus: "works", mechanicalOrPowered: true,
    wearUndisclosed: true, secondaryKinds: ["tools_diy"], infoGaps: ["function_unstated"],
    curbAlert: true, photoQuality: "well_lit", giftPitched: true,
    roomContext: "living_room", secondaryRoomContexts: ["bedroom"], setupHiddenCost: "none",
    takeAllRequired: true, fragility: "sturdy", disassemblesStated: true, deadlineUrgent: true,
    audienceInfantChild: true, audienceCollector: true, audienceProfessional: true,
    audienceSenior: true, audienceTeen: true, audiencePet: true,
    supplyModality: "physical_object", craftTier: "handmade", brand: "lane",
    brandSource: "labeled", brandTier: "heritage", retailValueBand: "mid",
    dealShock: 2, fixPayoff: "high_return", aestheticStyles: ["mid_century", "japandi"],
    colorMood: "warm_neutral", visualAppeal: 2, scrollStopper: 3,
    scarcityFeel: "one_of_few", appealBreadth: "broad", roomContexts: ["living_room"],
    lifeChapters: ["first_apartment"], apartmentFootprint: "fits_studio",
    vibeTags: ["grandpa_core"], qualityFlags: ["smell_risk"], heroPhotoIndex: 1
  };

  it("covers every CatalogProjectionAttributes key in both directions", () => {
    const schemaKeys = Object.keys(CatalogProjectionAttributesSchema.shape).sort();
    const decisionKeys = [...Object.keys(COUNTED), ...Object.keys(NOT_COUNTED)].sort();
    expect(decisionKeys).toEqual(schemaKeys);
  });

  it("counted keys emit every declared tag dimension from the fixture", () => {
    const dims = new Set(countableTags(FIXTURE).map((tag) => tag.slice(0, tag.indexOf(":"))));
    for (const [key, declared] of Object.entries(COUNTED)) {
      for (const dim of declared) expect(dims, `${key} → ${dim}`).toContain(dim);
    }
  });

  it("excluded keys emit no dimension of their own name", () => {
    const dims = new Set(countableTags(FIXTURE).map((tag) => tag.slice(0, tag.indexOf(":"))));
    for (const key of Object.keys(NOT_COUNTED)) {
      expect(dims.has(key), `${key} must not count — ${NOT_COUNTED[key]}`).toBe(false);
    }
  });
});
