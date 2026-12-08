import { describe, expect, it } from "vitest";
import * as contracts from "../index.js";
import {
  CatalogCanonicalCategorySchema,
  CatalogExtractionSchema,
  CatalogItemTypeSchema,
  CatalogProjectionAttributesSchema,
  CatalogProjectionSchema,
  CatalogTaxonomy,
  classifyCatalogItemType
} from "./catalog.js";

const fullExtraction = {
  schemaVersion: 1,
  itemType: "furniture.seating.sofa",
  physical: {
    sizeClass: "car_fit",
    dimensionsCm: { widthCm: 210, depthCm: 90, heightCm: 85 },
    material: "solid_wood",
    quantityShape: "single_item"
  },
  logistics: {
    carryCrew: "two_person",
    weightClass: "25_60kg_heavy"
  },
  friction: {
    cleanability: "spot_or_steam_clean",
    renovationEffort: "light_prep"
  },
  risk: {
    injectionAttempt: false,
    scamSignals: [],
    hazardSignals: [],
    junkSignals: []
  }
} as const;

describe("catalog taxonomy contracts", () => {
  it("keeps the canonical category rows aligned with the plan", () => {
    expect(CatalogCanonicalCategorySchema.options).toEqual([
      "furniture.seating",
      "furniture.sleeping",
      "furniture.storage",
      "furniture.surface",
      "appliance",
      "electronics",
      "baby_kids",
      "outdoor",
      "home_goods",
      "materials",
      "miscellaneous"
    ]);
  });


  it("is exposed through the existing root contracts surface", () => {
    expect(contracts.CatalogItemTypeSchema).toBe(CatalogItemTypeSchema);
  });

  it("pins the shallow two-level taxonomy vocabulary exactly", () => {
    expect(CatalogTaxonomy).toEqual({
      "furniture.seating": ["sofa", "chair", "sectional", "recliner", "stool", "bench"],
      "furniture.sleeping": ["bed_frame", "mattress", "crib", "futon"],
      "furniture.storage": ["dresser", "bookshelf", "wardrobe", "cabinet", "shelving"],
      "furniture.surface": ["desk", "dining_table", "coffee_table", "nightstand", "side_table", "console_table"],
      appliance: ["kitchen", "laundry", "climate", "other"],
      electronics: ["computer", "display", "audio", "camera", "other"],
      baby_kids: ["gear", "toys", "clothing_lot"],
      outdoor: ["bike", "garden", "sports", "patio", "tools"],
      home_goods: ["decor", "kitchenware", "bedding", "lamp", "rug"],
      materials: ["moving_boxes", "lumber", "soil", "scrap", "fixtures"],
      miscellaneous: []
    });

    const expectedItemTypes = Object.entries(CatalogTaxonomy).flatMap(([category, subcategories]) =>
      subcategories.length === 0 ? [category] : subcategories.map((subcategory) => `${category}.${subcategory}`)
    );
    expect(CatalogItemTypeSchema.options).toEqual(expectedItemTypes);
  });

  it("keeps every leaf item type unique and coherent with its two projection columns", () => {
    const itemTypes = CatalogItemTypeSchema.options;
    expect(new Set(itemTypes).size).toBe(itemTypes.length);
    expect(itemTypes).toHaveLength(49);

    for (const itemType of itemTypes) {
      const classification = classifyCatalogItemType(itemType);
      expect(CatalogCanonicalCategorySchema.parse(classification.canonicalCategory)).toBe(classification.canonicalCategory);
      if (itemType === "miscellaneous") {
        expect(classification).toEqual({ canonicalCategory: "miscellaneous" });
        continue;
      }
      expect(classification.subcategory).toBeTruthy();
      expect(CatalogTaxonomy[classification.canonicalCategory]).toContain(classification.subcategory);
      expect(itemType).toBe(`${classification.canonicalCategory}.${classification.subcategory}`);
    }
  });

  it("accepts a complete rich extraction record", () => {
    const parsed = CatalogExtractionSchema.parse(fullExtraction);
    expect(parsed.itemType).toBe("furniture.seating.sofa");
    expect(parsed.physical.material).toBe("solid_wood");
    expect(parsed.logistics.carryCrew).toBe("two_person");
  });

  it("structurally rejects out-of-vocabulary categories", () => {
    const invalid = {
      ...fullExtraction,
      itemType: "furniture.seating.massage_chair"
    };
    expect(CatalogExtractionSchema.safeParse(invalid).success).toBe(false);
  });

  it("strictly rejects unknown extraction keys", () => {
    const invalid = {
      ...fullExtraction,
      modelOpinion: "definitely a keeper"
    };
    expect(CatalogExtractionSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects the removed semantic fields — they are gone, not placeholder-unknown", () => {
    // Fields whose channels were deleted (regex mappers, removed questions,
    // never-built producer channels) must fail validation outright — a stored
    // record carrying them is a stale-shape record, not a valid one.
    const legacy = {
      ...fullExtraction,
      physical: { ...fullExtraction.physical, completeness: "complete" },
      logistics: {
        ...fullExtraction.logistics,
        pickupStyle: "curb_alert",
        urgency: "deadline",
        mustGoByAt: "2026-12-08T18:00:00.000Z",
        deadlineText: "must go by Sunday",
        stairs: "up"
      },
      provenance: { brand: "ikea", eraStyle: "mid_century", originalPriceCents: 19_900 },
      friction: { ...fullExtraction.friction, environmentExposure: "pets_present" }
    };
    const result = CatalogExtractionSchema.safeParse(legacy);
    expect(result.success).toBe(false);
    if (!result.success) {
      const deadPaths = result.error.issues.map((issue) => issue.path.join(".")).filter(Boolean).sort();
      const rootKeys = result.error.issues.filter((issue) => issue.path.length === 0).flatMap((issue) => (issue as { keys?: string[] }).keys ?? []);
      expect(deadPaths).toEqual(["friction", "logistics", "physical"]);
      expect(rootKeys).toEqual(["provenance"]);
    }
  });

  it("validates the forward catalog projection shape", () => {
    const classification = classifyCatalogItemType("furniture.seating.sofa");
    const parsed = CatalogProjectionSchema.parse({
      schemaVersion: 1,
      itemType: "furniture.seating.sofa",
      canonicalCategory: classification.canonicalCategory,
      subcategory: classification.subcategory,
      attrs: {
        sizeClass: "car_fit",
        material: "solid_wood",
        quantityShape: "single_item",
        carryCrew: "two_person",
        weightClass: "25_60kg_heavy"
      },
      value: {
        logisticsEffortScore: 0.25,
        freshnessHeatScore: 0.9
      },
      composition: { bundleAffinityKeys: ["living_room_seating"] }
    });
    expect(parsed.canonicalCategory).toBe("furniture.seating");
    expect(parsed.subcategory).toBe("sofa");
  });


  it("rejects projections whose split columns do not derive from the leaf item type", () => {
    const invalid = {
      schemaVersion: 1,
      itemType: "furniture.seating.sofa",
      canonicalCategory: "furniture.sleeping",
      subcategory: "mattress",
      attrs: {},
      value: {},
      composition: { bundleAffinityKeys: [] }
    };
    expect(CatalogProjectionSchema.safeParse(invalid).success).toBe(false);
  });

  it("allows miscellaneous projections without forcing a fake subcategory", () => {
    const parsed = CatalogProjectionSchema.parse({
      schemaVersion: 1,
      itemType: "miscellaneous",
      canonicalCategory: "miscellaneous",
      attrs: {},
      value: {},
      composition: { bundleAffinityKeys: [] }
    });
    expect(parsed.subcategory).toBeUndefined();
  });

  it("strictly rejects unknown projection attribute keys and invalid scores", () => {
    expect(CatalogProjectionAttributesSchema.safeParse({ sizeClass: "car_fit", vibes: "good" }).success).toBe(false);
    const classification = classifyCatalogItemType("outdoor.bike");
    const invalid = {
      schemaVersion: 1,
      itemType: "outdoor.bike",
      canonicalCategory: classification.canonicalCategory,
      subcategory: classification.subcategory,
      attrs: {},
      value: { freshnessHeatScore: 1.1 },
      composition: { bundleAffinityKeys: [] }
    };
    expect(CatalogProjectionSchema.safeParse(invalid).success).toBe(false);
  });
});
