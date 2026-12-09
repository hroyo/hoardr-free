import type { Listing, Want } from "@hoardr/contracts";

/**
 * M-e1 — Labeled want↔listing + persona-divergent corpus.
 *
 * Personas are named want sets standing in for future taste profiles
 * (Design-Focused Hatchback, Tinkerer w/ Truck, New Parent, College Mover,
 * Plant Person). Listings are SF-flavored Craigslist-free fixtures. Pairs
 * expand to the full want×listing cross product: a listing's `relevantTo`
 * names the wants a human would consider worth alerting on; every other
 * (want, listing) pair is labeled not-relevant. That makes personalization
 * falsifiable from day 1 — most listings are relevant to exactly one
 * persona, so the scorer must both admit and withhold correctly per pair.
 *
 * NOTE on listing `attrs`: several fixtures carry eraStyle/brand and other
 * open-vocabulary facets the closed-spine catalog projection does not emit.
 * That is deliberate synthetic FUTURE vocabulary — it exercises the open
 * descriptor surface the taste ledger and embeddings are wired to consume
 * once a producer pass lands (TASTE_MATCH_ENGINE §8). Production shape also
 * differs in one respect: itemType/subcategory live at the projection top
 * level, not inside attrs; the read-side merge into catalog_attrs
 * (match-search.ts) is what makes them visible to consumers here.
 */

export type MatchPersona = "design_hatchback" | "tinkerer_truck" | "new_parent" | "college_mover" | "plant_person";

export type MatchCorpusWantInput = {
  query: string;
  category?: string | undefined;
  strictnessTier: Want["strictnessTier"];
  maxPriceCents: number;
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm?: number | undefined;
};

export type MatchCorpusWant = {
  key: string;
  persona: MatchPersona;
  input: MatchCorpusWantInput;
};

export type MatchCorpusListing = {
  listing: Listing;
  /** want keys a human labels relevant for this listing */
  relevantTo: string[];
  /** authoring note — why the label is what it is */
  note?: string;
};

export type MatchCorpusPair = {
  wantKey: string;
  persona: MatchPersona;
  strictnessTier: Want["strictnessTier"];
  listingId: string;
  relevant: boolean;
};

const SF = { latitude: 37.7749, longitude: -122.4194 };

/**
 * Declared user physics per persona — what `update_taste_profile` would have
 * persisted. M-e3's facet ablation seeds these as `taste_profiles.physics_jsonb`
 * so the FulfillmentPort gate is measurable (keyword-only scoring has no
 * concept of "can't move it").
 */
export type MatchCorpusPersonaPhysics = Partial<Record<MatchPersona, Record<string, unknown>>>;

/** Persona's learned Countable Taste Ledger — what pile taps + outcomes accumulated. */
export type MatchCorpusPersonaTagWeights = Partial<Record<MatchPersona, Record<string, { pos: number; neg: number; lastSeenAt: string; exemplarListingIds: string[]; sat?: number }>>>;

export const MATCH_CORPUS_PERSONA_PHYSICS: MatchCorpusPersonaPhysics = {
  design_hatchback: { vehicle: "compact_car", carryCrew: "partner" },
  tinkerer_truck: { vehicle: "truck", carryCrew: "partner", stairsTolerance: "any" },
  new_parent: { vehicle: "suv", carryCrew: "partner" },
  college_mover: { vehicle: "compact_car", carryCrew: "partner" },
  plant_person: { vehicle: "compact_car", carryCrew: "partner" }
};

/**
 * Plausible learned taste per persona — the state tag_weights_jsonb would
 * hold after pile taps + match outcomes. Used by the worksheet to show
 * ledger-affinity ordering (rankScore) doing visible work.
 */
export const MATCH_CORPUS_PERSONA_TAG_WEIGHTS: MatchCorpusPersonaTagWeights = {
  design_hatchback: {
    "era_style:mid_century": { pos: 8, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: ["lst_eval_credenza"] },
    "material:teak": { pos: 6, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "material:solid_wood": { pos: 5, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "brand:ikea": { pos: 0, neg: 4, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] }
  },
  tinkerer_truck: {
    "canonical_category:tools_diy": { pos: 7, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "brand:craftsman": { pos: 4, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "renovation:functional_repair": { pos: 5, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] }
  },
  new_parent: {
    "canonical_category:baby_kids": { pos: 9, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] }
  },
  college_mover: {
    "canonical_category:furniture": { pos: 3, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "brand:ikea": { pos: 2, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] }
  },
  plant_person: {
    "material:terracotta": { pos: 6, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] },
    "material:wrought_iron": { pos: 3, neg: 0, lastSeenAt: "2026-01-20T00:00:00.000Z", exemplarListingIds: [] }
  }
};

export const MATCH_CORPUS_WANTS: MatchCorpusWant[] = [
  { key: "design.credenza", persona: "design_hatchback", input: { query: "mid century credenza", category: "furniture", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "design.danish_chair", persona: "design_hatchback", input: { query: "danish chair", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "design.brass_lamp", persona: "design_hatchback", input: { query: "brass lamp", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "design.wool_rug", persona: "design_hatchback", input: { query: "wool rug", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "design.record", persona: "design_hatchback", input: { query: "record player", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "tinkerer.tablesaw", persona: "tinkerer_truck", input: { query: "table saw", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "tinkerer.lumber", persona: "tinkerer_truck", input: { query: "lumber plywood", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "tinkerer.motorcycle", persona: "tinkerer_truck", input: { query: "motorcycle", strictnessTier: "full_raccoon", maxPriceCents: 0 } },
  { key: "tinkerer.powertools", persona: "tinkerer_truck", input: { query: "power tools drill", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "tinkerer.welding", persona: "tinkerer_truck", input: { query: "welding gear", strictnessTier: "full_raccoon", maxPriceCents: 0 } },
  { key: "parent.crib", persona: "new_parent", input: { query: "baby crib", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "parent.stroller", persona: "new_parent", input: { query: "jogging stroller", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "parent.toys", persona: "new_parent", input: { query: "wooden toys", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "parent.monitor", persona: "new_parent", input: { query: "baby monitor", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "parent.highchair", persona: "new_parent", input: { query: "high chair", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "mover.boxes", persona: "college_mover", input: { query: "moving boxes", strictnessTier: "chill", maxPriceCents: 0, ...SF, radiusKm: 25 } },
  { key: "mover.futon", persona: "college_mover", input: { query: "futon", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "mover.fridge", persona: "college_mover", input: { query: "mini fridge", strictnessTier: "picky", maxPriceCents: 0 } },
  { key: "mover.desk", persona: "college_mover", input: { query: "desk", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "mover.bookshelf", persona: "college_mover", input: { query: "bookshelf", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "mover.dining_table", persona: "college_mover", input: { query: "dining table", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "plants.houseplant", persona: "plant_person", input: { query: "houseplant", strictnessTier: "chill", maxPriceCents: 0 } },
  { key: "plants.pots", persona: "plant_person", input: { query: "terracotta pots", strictnessTier: "full_raccoon", maxPriceCents: 0 } },
  { key: "plants.stand", persona: "plant_person", input: { query: "plant stand", strictnessTier: "chill", maxPriceCents: 0 } }
];

const now = "2026-01-15T00:00:00.000Z";
const fresh = "2026-01-22T00:00:00.000Z";

function corpusListing(id: string, fields: {
  title: string;
  description?: string;
  category?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
  /** catalog `attrs` — what closed-spine extraction would have emitted (M-e3) */
  attrs?: Record<string, unknown>;
}): Listing {
  return {
    id,
    clusterId: `clu_eval_${id}`,
    sourceId: "src_craigslist_eval",
    title: fields.title,
    description: fields.description ?? "",
    ...(fields.category ? { category: fields.category } : {}),
    pricingMode: "free",
    askPriceCents: 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: "ACTIVE",
    ...(fields.neighborhood ? { neighborhood: fields.neighborhood } : {}),
    ...(fields.latitude !== undefined ? { latitude: fields.latitude } : {}),
    ...(fields.longitude !== undefined ? { longitude: fields.longitude } : {}),
    imageKeys: [],
    attributesJson: fields.attrs ? { attrs: fields.attrs } : {},
    lastSeenAt: now,
    freshUntil: fresh,
    createdAt: now,
    updatedAt: now
  } as unknown as Listing;
}

const NEAR_SF = { latitude: 37.78, longitude: -122.41 };
const SAN_JOSE = { latitude: 37.33, longitude: -121.88 };

export const MATCH_CORPUS_LISTINGS: MatchCorpusListing[] = [
  { listing: corpusListing("lst_eval_credenza", { title: "Teak credenza — mid century modern", description: "Tapered legs, brass pulls, great shape", category: "furniture", neighborhood: "Mission", ...NEAR_SF, attrs: { itemType: "credenza", material: "solid_wood", eraStyle: "mid_century", sizeClass: "car_fit", carryCrew: "two_person" } }), relevantTo: ["design.credenza"] },
  { listing: corpusListing("lst_eval_danish_chair", { title: "Danish modern lounge chair", description: "Teak frame, original wool cushions", category: "furniture", ...NEAR_SF, attrs: { itemType: "lounge_chair", material: "teak", eraStyle: "mid_century", sizeClass: "car_fit", carryCrew: "one_person" } }), relevantTo: ["design.danish_chair"] },
  { listing: corpusListing("lst_eval_brass_lamp", { title: "Vintage brass pharmacy floor lamp", category: "home_goods", ...NEAR_SF, attrs: { itemType: "floor_lamp", material: "brass", eraStyle: "vintage", sizeClass: "hand_carry" } }), relevantTo: ["design.brass_lamp"] },
  { listing: corpusListing("lst_eval_wool_rug", { title: "Wool rug 8x10 hand-knotted", category: "home_goods", ...NEAR_SF, attrs: { itemType: "area_rug", material: "wool", sizeClass: "car_fit", carryCrew: "two_person" } }), relevantTo: ["design.wool_rug"] },
  { listing: corpusListing("lst_eval_record", { title: "Technics record player turntable", description: "Works, needs new needle", category: "electronics", ...NEAR_SF, attrs: { itemType: "turntable", brand: "technics", sizeClass: "hand_carry", fragility: "fragile_glass_ceramic" } }), relevantTo: ["design.record"] },
  { listing: corpusListing("lst_eval_tablesaw", { title: "Craftsman table saw — runs strong", category: "tools_diy", ...NEAR_SF, attrs: { itemType: "table_saw", brand: "craftsman", sizeClass: "truck_required", carryCrew: "two_person" } }), relevantTo: ["tinkerer.tablesaw"] },
  {
    listing: corpusListing("lst_eval_dining_table", { title: "Oak dining table seats 8", category: "furniture", ...NEAR_SF, attrs: { itemType: "dining_table", material: "solid_wood", sizeClass: "truck_required", carryCrew: "two_person" } }),
    relevantTo: [],
    note: "near-miss: 'table' token overlaps 'table saw' want AND 'dining table' want — but it is furniture not a tool, and it is truck_required vs the mover's compact car: physics-divergent (M-e3). Labeled not-relevant because neither want-holder can move it."
  },
  { listing: corpusListing("lst_eval_lumber", { title: "Plywood sheets and 2x4 lumber offcuts", category: "materials", ...NEAR_SF, attrs: { itemType: "lumber", sizeClass: "truck_required", carryCrew: "one_person" } }), relevantTo: ["tinkerer.lumber"] },
  { listing: corpusListing("lst_eval_motorcycle", { title: "1978 Honda CB550 motorcycle — project bike, doesn't run", category: "vehicles", ...NEAR_SF, attrs: { itemType: "motorcycle", brand: "honda", sizeClass: "truck_required", carryCrew: "two_person", renovationEffort: "functional_repair" } }), relevantTo: ["tinkerer.motorcycle"] },
  { listing: corpusListing("lst_eval_powertools", { title: "DeWalt drill — power tools lot", category: "tools_diy", ...NEAR_SF, attrs: { itemType: "drill", brand: "dewalt", sizeClass: "hand_carry" } }), relevantTo: ["tinkerer.powertools"] },
  { listing: corpusListing("lst_eval_welding", { title: "Stick welder and welding gear", category: "tools_diy", ...NEAR_SF, attrs: { itemType: "welder", sizeClass: "car_fit", carryCrew: "two_person" } }), relevantTo: ["tinkerer.welding"] },
  { listing: corpusListing("lst_eval_crib", { title: "IKEA baby crib — complete hardware", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "crib", brand: "ikea", sizeClass: "car_fit", disassembles: "yes_easy" } }), relevantTo: ["parent.crib"] },
  { listing: corpusListing("lst_eval_stroller", { title: "BOB jogging stroller, single", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "stroller", brand: "bob", sizeClass: "car_fit" } }), relevantTo: ["parent.stroller"] },
  { listing: corpusListing("lst_eval_toys", { title: "Box of wooden toys and blocks", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "toys", sizeClass: "hand_carry" } }), relevantTo: ["parent.toys"] },
  { listing: corpusListing("lst_eval_monitor", { title: "Infant Optics baby monitor", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "baby_monitor", sizeClass: "hand_carry" } }), relevantTo: ["parent.monitor"] },
  { listing: corpusListing("lst_eval_highchair", { title: "Stokke-style high chair", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "high_chair", sizeClass: "car_fit" } }), relevantTo: ["parent.highchair"] },
  { listing: corpusListing("lst_eval_boxes", { title: "40 moving boxes, flattened, curb pickup", category: "materials", ...NEAR_SF, attrs: { itemType: "moving_boxes", sizeClass: "car_fit", takeAllRequired: true } }), relevantTo: ["mover.boxes"] },
  {
    listing: corpusListing("lst_eval_sj_boxes", { title: "Moving boxes — San Jose pickup", category: "materials", ...SAN_JOSE, attrs: { itemType: "moving_boxes", sizeClass: "car_fit" } }),
    relevantTo: [],
    note: "token-match but ~61 km away — outside mover.boxes 25 km radius; geo exclusion should withhold it"
  },
  { listing: corpusListing("lst_eval_futon", { title: "Free futon — needs a clean", category: "furniture", ...NEAR_SF, attrs: { itemType: "futon", sizeClass: "car_fit", carryCrew: "one_person", cleanability: "spot_or_steam_clean" } }), relevantTo: ["mover.futon"] },
  { listing: corpusListing("lst_eval_fridge", { title: "Working mini fridge, dorm size", category: "appliances", ...NEAR_SF, attrs: { itemType: "mini_fridge", sizeClass: "car_fit", carryCrew: "one_person" } }), relevantTo: ["mover.fridge"] },
  { listing: corpusListing("lst_eval_desk", { title: "Standing desk — electric legs work", category: "furniture", ...NEAR_SF, attrs: { itemType: "standing_desk", sizeClass: "car_fit", carryCrew: "two_person" } }), relevantTo: ["mover.desk"] },
  { listing: corpusListing("lst_eval_bookshelf", { title: "IKEA BILLY bookshelf, white", category: "furniture", ...NEAR_SF, attrs: { itemType: "bookshelf", brand: "ikea", sizeClass: "car_fit", disassembles: "yes_easy" } }), relevantTo: ["mover.bookshelf"] },
  { listing: corpusListing("lst_eval_houseplant", { title: "Monstera houseplant in nursery pot", ...NEAR_SF, attrs: { itemType: "houseplant", sizeClass: "hand_carry" } }), relevantTo: ["plants.houseplant"] },
  { listing: corpusListing("lst_eval_pots", { title: "20 terracotta pots, assorted sizes", ...NEAR_SF, attrs: { itemType: "plant_pots", material: "terracotta", sizeClass: "hand_carry" } }), relevantTo: ["plants.pots"] },
  { listing: corpusListing("lst_eval_plantstand", { title: "Wrought iron plant stand", ...NEAR_SF, attrs: { itemType: "plant_stand", material: "wrought_iron", sizeClass: "car_fit", carryCrew: "one_person" } }), relevantTo: ["plants.stand"] },
  {
    listing: corpusListing("lst_eval_aquarium", { title: "55gal aquarium with metal stand", ...NEAR_SF, attrs: { itemType: "aquarium", material: "glass", sizeClass: "car_fit", carryCrew: "two_person", fragility: "fragile_glass_ceramic" } }),
    relevantTo: ["plants.stand"],
    note: "a stand is a stand — human says a plant person could use it (car-fit, needs a second pair of hands)"
  },
  { listing: corpusListing("lst_eval_microwave", { title: "Broken microwave, sparks when run", ...NEAR_SF, attrs: { itemType: "microwave", sizeClass: "hand_carry" } }), relevantTo: [] },
  { listing: corpusListing("lst_eval_mattress", { title: "Stained king mattress on curb", ...NEAR_SF, attrs: { itemType: "mattress", sizeClass: "truck_required", carryCrew: "two_person", cleanability: "hard_to_sanitize" } }), relevantTo: [] },
  { listing: corpusListing("lst_eval_crayons", { title: "Half-used crayons", ...NEAR_SF, attrs: { itemType: "crayons", sizeClass: "hand_carry" } }), relevantTo: [] },
  { listing: corpusListing("lst_eval_crt", { title: "CRT television, very heavy", ...NEAR_SF, attrs: { itemType: "crt_television", sizeClass: "truck_required", carryCrew: "two_person" } }), relevantTo: [] },
  { listing: corpusListing("lst_eval_dirt", { title: "Free dirt — you haul", ...NEAR_SF, attrs: { itemType: "dirt", sizeClass: "truck_required", carryCrew: "crew_or_movers" } }), relevantTo: [] },
  {
    listing: corpusListing("lst_eval_dining_chairs", { title: "Set of 4 dining chairs, wood", category: "furniture", ...NEAR_SF, attrs: { itemType: "dining_chairs", sizeClass: "car_fit", carryCrew: "one_person" } }),
    relevantTo: [],
    note: "near-miss: 'chair' token overlaps 'danish chair' and 'high chair' wants — generic token, honest not-relevant"
  },
  {
    listing: corpusListing("lst_eval_baby_clothes", { title: "Baby clothes lot 0-12m", category: "baby_kids", ...NEAR_SF, attrs: { itemType: "baby_clothes", sizeClass: "hand_carry", cleanability: "machine_washable" } }),
    relevantTo: [],
    note: "near-miss: 'baby' token overlaps 'baby crib'/'baby monitor' wants — generic token, honest not-relevant"
  }
];

/** want × listing cross product with human labels. */
export const MATCH_CORPUS_PAIRS: MatchCorpusPair[] = MATCH_CORPUS_LISTINGS.flatMap((entry) =>
  MATCH_CORPUS_WANTS.map((want) => ({
    wantKey: want.key,
    persona: want.persona,
    strictnessTier: want.input.strictnessTier,
    listingId: entry.listing.id,
    relevant: entry.relevantTo.includes(want.key)
  }))
);

/** Pairs on listings whose labels differ across at least two personas — the falsifiable personalization slice. */
export function personaDivergentPairs(pairs: MatchCorpusPair[] = MATCH_CORPUS_PAIRS): MatchCorpusPair[] {
  const byListing = new Map<string, MatchCorpusPair[]>();
  for (const pair of pairs) {
    const bucket = byListing.get(pair.listingId) ?? [];
    bucket.push(pair);
    byListing.set(pair.listingId, bucket);
  }
  const out: MatchCorpusPair[] = [];
  for (const bucket of byListing.values()) {
    const personaLabels = new Map<string, Set<boolean>>();
    for (const pair of bucket) {
      const labels = personaLabels.get(pair.persona) ?? new Set<boolean>();
      labels.add(pair.relevant);
      personaLabels.set(pair.persona, labels);
    }
    if (personaLabels.size >= 2 && new Set([...personaLabels.values()].map((set) => [...set].join(","))).size > 1) {
      out.push(...bucket);
    }
  }
  return out;
}
