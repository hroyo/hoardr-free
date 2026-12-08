import { describe, expect, it } from "vitest";
import type { CatalogExtraction } from "@hoardr/contracts";
import { catalogProjectionFromVerdict, projectCatalogExtraction } from "./catalog-projection.js";
import { emptyTier1CatalogExtraction, type JudgeVerdictRecord } from "./service.js";

function extraction(overrides: {
  itemType?: CatalogExtraction["itemType"];
  physical?: Partial<CatalogExtraction["physical"]>;
  logistics?: Partial<CatalogExtraction["logistics"]>;
  provenance?: Partial<CatalogExtraction["provenance"]>;
  friction?: Partial<CatalogExtraction["friction"]>;
  risk?: Partial<CatalogExtraction["risk"]>;
} = {}): CatalogExtraction {
  const base = emptyTier1CatalogExtraction(overrides.itemType ?? "furniture.storage.bookshelf");
  return {
    schemaVersion: 1,
    itemType: base.itemType,
    physical: { ...base.physical, ...overrides.physical },
    logistics: { ...base.logistics, ...overrides.logistics },
    provenance: { ...base.provenance, ...overrides.provenance },
    friction: { ...base.friction, ...overrides.friction },
    risk: {
      injectionAttempt: false,
      scamSignals: [],
      hazardSignals: [],
      junkSignals: [],
      ...overrides.risk
    }
  };
}

function verdict(structuredAttributesJson: Record<string, unknown>, fairValueHighCents = 9_000): JudgeVerdictRecord {
  return {
    id: "ver_projection_test",
    listingId: "lst_projection_test",
    policyVersionId: "pol_projection_test",
    verdict: "keeper",
    confidence: 0.9,
    fairValueLowCents: 3_000,
    fairValueHighCents,
    conditionGrade: "good",
    scamRisk: 0.05,
    structuredAttributesJson,
    modelCostMicros: 0,
    worthExplanation: "projection test verdict",
    createdAt: "2026-12-07T00:00:00.000Z"
  } as JudgeVerdictRecord;
}

const listingWindow = {
  lastSeenAt: "2026-12-07T00:00:00.000Z",
  freshUntil: "2026-12-08T00:00:00.000Z"
};

describe("catalog projection", () => {
  it("projects extraction evidence into exact queryable category, attrs, value, and composition shape", () => {
    const catalog = extraction({
      physical: {
        sizeClass: "car_fit",
        dimensionsCm: { widthCm: 90, depthCm: 35, heightCm: 180 },
        material: "solid_wood",
        completeness: "complete",
        quantityShape: "single_item"
      },
      logistics: {
        pickupStyle: "coordinated_pickup",
        urgency: "deadline",
        mustGoByAt: "2026-12-08T18:00:00.000Z",
        deadlineText: "must go by Monday evening",
        carryCrew: "two_person",
        stairs: "up"
      },
      provenance: {
        brand: "IKEA",
        eraStyle: "modern",
        originalPriceCents: 19_900
      }
    });

    const projection = projectCatalogExtraction({
      extraction: catalog,
      listing: listingWindow,
      verdict: { fairValueHighCents: 9_000 },
      now: "2026-12-07T12:00:00.000Z"
    });

    expect(projection.schemaVersion).toBe(1);
    expect(projection.itemType).toBe("furniture.storage.bookshelf");
    expect(projection.canonicalCategory).toBe("furniture.storage");
    expect(projection.subcategory).toBe("bookshelf");
    expect(projection.attrs).toEqual({
      sizeClass: "car_fit",
      dimensionsCm: { widthCm: 90, depthCm: 35, heightCm: 180 },
      material: "solid_wood",
      completeness: "complete",
      quantityShape: "single_item",
      pickupStyle: "coordinated_pickup",
      urgency: "deadline",
      mustGoByAt: "2026-12-08T18:00:00.000Z",
      deadlineText: "must go by Monday evening",
      carryCrew: "two_person",
      stairs: "up",
      brand: "IKEA",
      eraStyle: "modern",
      originalPriceCents: 19_900
    });
    expect(projection.value.logisticsEffortScore).toBeCloseTo(0.55);
    expect(projection.value.valueDensityScore).toBeCloseTo(90 / 0.55);
    expect(projection.value.scarcityClass).toBe("normal");
    expect(projection.value.freshnessHeatScore).toBeCloseTo(0.5);
    expect(projection.composition).toEqual({ bundleAffinityKeys: [] });
    expect(projection.attrs).not.toHaveProperty("risk");
  });

  it("keeps unknowns sparse while retaining authoritative miscellaneous classification", () => {
    const projection = projectCatalogExtraction({
      extraction: extraction({ itemType: "miscellaneous" }),
      listing: listingWindow,
      verdict: { fairValueHighCents: 0 },
      now: "2026-12-07T12:00:00.000Z"
    });

    expect(projection.canonicalCategory).toBe("miscellaneous");
    expect(projection).not.toHaveProperty("subcategory");
    expect(projection.attrs).toEqual({});
    expect(projection.value.scarcityClass).toBe("unknown");
    expect(projection.value).not.toHaveProperty("logisticsEffortScore");
    expect(projection.value).not.toHaveProperty("valueDensityScore");
  });

  it("derives nursery composition hooks without assembling bundles", () => {
    const projection = projectCatalogExtraction({
      extraction: extraction({ itemType: "furniture.sleeping.crib" }),
      listing: listingWindow,
      verdict: { fairValueHighCents: 12_000 },
      now: "2026-12-07T12:00:00.000Z"
    });

    expect(projection.canonicalCategory).toBe("furniture.sleeping");
    expect(projection.subcategory).toBe("crib");
    expect(projection.composition.bundleAffinityKeys).toEqual(["nursery"]);
  });

  it("reflects promoted verdict extraction exactly and returns undefined for a policy flip to non-catalog verdicts", () => {
    const catalog = extraction({ provenance: { brand: "Herman Miller" } });
    const catalogVerdict = verdict({ catalogExtraction: catalog });
    const legacyVerdict = verdict({ normalizedCategory: "bookshelf" });

    const enabledProjection = catalogProjectionFromVerdict({ verdict: catalogVerdict, listing: listingWindow, now: "2026-12-07T12:00:00.000Z" });
    const disabledProjection = catalogProjectionFromVerdict({ verdict: legacyVerdict, listing: listingWindow, now: "2026-12-07T12:00:00.000Z" });

    expect(enabledProjection?.itemType).toBe(catalog.itemType);
    expect(enabledProjection?.canonicalCategory).toBe("furniture.storage");
    expect(enabledProjection?.attrs.brand).toBe("Herman Miller");
    expect(disabledProjection).toBeUndefined();
    expect(legacyVerdict.structuredAttributesJson).not.toHaveProperty("catalogExtraction");
    expect(catalogVerdict.structuredAttributesJson.catalogExtraction).toEqual(catalog);
  });

  it("keeps extraction projectable even when the verdict is reject", () => {
    const rejected = { ...verdict({ catalogExtraction: extraction() }), verdict: "reject" as const };
    const projection = catalogProjectionFromVerdict({ verdict: rejected, listing: listingWindow, now: "2026-12-07T12:00:00.000Z" });
    expect(projection?.canonicalCategory).toBe("furniture.storage");
    expect(projection?.subcategory).toBe("bookshelf");
  });

  it("fails closed rather than projecting malformed extraction evidence", () => {
    const malformed = verdict({ catalogExtraction: { schemaVersion: 1, itemType: "not-a-catalog-item" } });
    expect(catalogProjectionFromVerdict({ verdict: malformed, listing: listingWindow })).toBeUndefined();
  });
});
