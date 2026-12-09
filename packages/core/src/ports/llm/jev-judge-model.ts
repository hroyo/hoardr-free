import { experimental_decide as decide, Experimental_DecisionRefusalError, type Experimental_DecisionQuestion } from "ai";
import {
  CatalogCanonicalCategorySchema,
  CatalogMaterialSchema,
  CatalogQuantityShapeSchema,
  CatalogSizeClassSchema,
  CatalogTaxonomy,
  CatalogWeightClassSchema,
  type CatalogCanonicalCategory,
  type CatalogCarryCrew,
  type CatalogItemType,
  type CatalogSizeClass,
  type CatalogWeightClass
} from "@hoardr/contracts";
import {
  emptyTier1CatalogExtraction,
  estimateCostMicros,
  wrapUntrusted,
  type ClaimVerification,
  type JudgeModelPort,
  type Tier1BatteryAnswers,
  type Tier1BatteryInput,
  type Tier1BatteryResult,
  type Tier1BatteryUsage,
  type Tier1CatalogExtraction
} from "./judge-model-port.js";

export const JEV_JUDGE_MODEL = "typesafe-ai/jev-1.14.0";

export type JevJudgeModelOptions = {
  /** Decision model — pinned version, never jev-latest. */
  model?: string;
  /** Test seam: overrides the decide implementation. */
  decide?: typeof decide;
  /** Test seam: clock. */
  now?: () => number;
};

/** Boolean-answer threshold: a Noul at p > 0.5 lands as a true boolean/signal. */
const NOUL_TRUE_THRESHOLD = 0.5;

export type JevAnswer =
  | { type: "boolean"; probability: number; confidence?: number }
  | { type: "choice"; choice: string; probabilities?: Record<string, number>; confidence?: number }
  | { type: "score"; score: number; probabilities?: Record<string, number>; confidence?: number }
  | { type: "refusal"; confidence?: number };

/** Below this the model's own confidence marks the answer a coin flip —
 * choices/scores report their honest coarse level instead of an argmax pick
 * (cookbooks/classification_using_confidence: ≥0.9 → 93% vs 50% accurate). */
const LOW_CONFIDENCE = 0.5;

/** Choice-answer honesty gate: the probability the model placed on its own
 * picked option. TypeSafe confidence.md prescribes thresholding the acted-on
 * option's probability rather than a flat confidence across arities —
 * confidence 0.5 means p_max 0.67 on a 3-way Choice but ~0.55 on an 11-way.
 * A picked option under 0.5 is a minority pick and must not be written into
 * attrs as fact. */
const CHOICE_P_FLOOR = 0.5;

/** experimental_decide throws the whole batch away on the first refusal —
 * recovery re-asks the remaining questions. Bounded so a pathological input
 * can't spin spend; each round drops the newly refused ids. */
const MAX_REFUSAL_ROUNDS = 3;

/** Questions that read the item's physical reality — when photos exist they
 * move into the image slice, which already pays image tokens and sees the
 * pixels (the cheap §2.A fix: not a second image request, a bigger question
 * set on the one that exists). Without photos they stay in the text battery.
 * `item_kind` and `item_condition` stay text-side: the image slice already
 * carries their pixel axes (`photo_item_kind`, `photo_item_condition`) and
 * the merge rules mediate between the two channels. */
export const IMAGE_DELEGATED_SPINE_KEYS = new Set([
  "size_determinable", "material_identifiable", "quantity_determinable", "weight_estimable",
  "size_class", "material", "quantity_shape", "weight_class",
  "cleanability", "renovation_effort",
  // Layer-A taste spine — visual dims (style/color/silhouette are pixel
  // questions; text is their fallback channel).
  "aesthetic_style_determinable", "aesthetic_style",
  "craft_tier_determinable", "craft_tier",
  "color_palette_determinable", "color_palette",
  "surface_finish_determinable", "surface_finish",
  "silhouette_determinable", "silhouette",
  "room_context_determinable", "room_context",
  "disassembles_determinable", "disassembles",
  "fragility_determinable", "fragility",
  "setup_hidden_cost_determinable", "setup_hidden_cost"
]);

/** Raw battery output — per-question answers exactly as the decision model
 * returned them, before the mapped-boolean bridge flattens them into
 * Tier1BatteryAnswers. The worksheet + future probability-native routing
 * consume this shape. */
export type JevRawBattery = {
  answers: Record<string, JevAnswer>;
  /** Answers from the image-axis battery — present only when modelImages were attached. */
  imageAnswers?: Record<string, JevAnswer>;
  /** Image battery failure (adapter or raw box path) — the text battery still landed. */
  imageError?: string;
  /** Raw answers from the scoped subcategory call, when it ran. */
  subcategoryAnswers?: Record<string, JevAnswer>;
  /** Question ids the model refused across all slices — the Stage-2
   * escalation lane's field-level trigger list. Refused entries also appear
   * in `answers`/`imageAnswers` as `{type:"refusal"}` markers. */
  refusedQuestions?: string[];
  itemType: CatalogItemType;
  usage: Tier1BatteryUsage;
};

const choice = (options: readonly string[], instructions: string, descriptions?: Record<string, string>): Experimental_DecisionQuestion => ({
  type: "choice",
  instructions,
  criteria: Object.fromEntries(options.map((option) => [option, descriptions?.[option] ?? null]))
});

type NoulCriteria = { true?: string | Readonly<Record<string, unknown>>; false?: string | Readonly<Record<string, unknown>> };
const noul = (instructions: string, criteria?: NoulCriteria): Experimental_DecisionQuestion => ({
  type: "boolean",
  instructions,
  ...(criteria ? { criteria: criteria as { true?: string | null; false?: string | null } } : {})
});

/**
 * Catch-all options are stripped from the criteria the model sees —
 * primitives/choice: a companion Noul ("does any option fit / is this
 * determinable?") outperforms an `other`/`unknown` option, which competes
 * with the real options for probability mass. The mapped output still
 * reports "unknown"/"miscellaneous" honestly — the gate, not the model,
 * owns that answer. (`other` stays on material: it's a real tail answer —
 * "identifiable material, just unlisted" — not an indeterminability exit.)
 */
const ITEM_KIND_OPTIONS = CatalogCanonicalCategorySchema.options.filter((o) => o !== "miscellaneous");
const SIZE_CLASS_OPTIONS = CatalogSizeClassSchema.options.filter((o) => o !== "unknown");
const MATERIAL_OPTIONS = CatalogMaterialSchema.options.filter((o) => o !== "unknown");
const QUANTITY_SHAPE_OPTIONS = CatalogQuantityShapeSchema.options.filter((o) => o !== "unknown");
const WEIGHT_CLASS_OPTIONS = CatalogWeightClassSchema.options.filter((o) => o !== "unknown");
const PHOTO_ITEM_COUNT_OPTIONS = ["none", "one", "several"] as const;

/** Contrastive criteria for the catalog Choices (§3.3 — TypeSafe
 * primitives/advanced: each option carries `what` it is plus a `not_for`
 * boundary against its nearest confusable). For `item_kind` the criteria
 * also carry the taxonomy subtree — each branch's children — so cross-branch
 * confusion resolves for free instead of surviving to the beam descent. */
const ITEM_KIND_DESCRIPTIONS: Record<string, string> = {
  "furniture.seating": "Things a person sits on — children: sofa, chair, sectional, recliner, stool, bench. Not surfaces (desk/table) or sleep furniture.",
  "furniture.sleeping": "Sleep furniture — children: bed_frame, mattress, crib, futon. Not bedding textiles (home_goods) or seating.",
  "furniture.storage": "Storage furniture — children: dresser, bookshelf, wardrobe, cabinet, shelving. Not decor or raw materials.",
  "furniture.surface": "Work/eat surfaces — children: desk, dining_table, coffee_table, nightstand, side_table, console_table. Not seating or storage.",
  appliance: "Powered home machines — children: kitchen (fridge, stove, microwave, dishwasher), laundry (washer, dryer), climate (AC, heater, fan), other. Not consumer electronics.",
  electronics: "Powered devices — children: computer, display (TV, monitor), audio (speaker, receiver), camera, other. Not home appliances.",
  baby_kids: "Children's items — children: gear (stroller, car seat, high chair), toys, clothing_lot.",
  outdoor: "Yard, garage, and outdoor items — children: bike, garden, sports, patio, tools. Not indoor furniture.",
  home_goods: "Household goods — children: decor, kitchenware, bedding, lamp, rug. Not furniture or appliances.",
  materials: "Raw supplies rather than finished goods — children: moving_boxes, lumber, soil, scrap, fixtures."
};

const MATERIAL_DESCRIPTIONS: Record<string, string> = {
  solid_wood: "Real timber — visible grain, heavy for its size; oak, pine, walnut. Not printed veneer or laminate.",
  veneer_laminate: "Thin wood-look layer over a substrate — peeling edges, printed grain, laminate sheen.",
  particle_board: "Compressed chip/fiber core — flatpack-class; swells when wet, crumbly at screw holes.",
  metal: "Steel, iron, aluminum — frames, filing cabinets, railings, appliance shells.",
  plastic: "Molded polymer — bins, patio chairs, kids' items, housings.",
  fabric: "Upholstered textile surface — sofa covering, cushions, curtains, padding.",
  leather: "Real or bonded leather — grain, creasing, patina; upholstery only.",
  glass: "Glass tops, panels, mirrors, jars — transparent or fragile surfaces.",
  wicker_rattan: "Woven natural fiber — baskets, patio sets, rattan seats.",
  mixed: "No single dominant material — wood+metal frame, glass+steel table.",
  other: "A real identifiable material outside this list — stone, marble, ceramic, concrete."
};

const QUANTITY_SHAPE_DESCRIPTIONS: Record<string, string> = {
  single_item: "One item — 'free couch', 'desk'.",
  pair: "Two matching items meant to go together — nightstands, lamps, chairs.",
  set: "A coordinated multi-piece group — dining set, bedroom set, dish set.",
  lot: "Several distinct items offered together — 'everything must go', a mixed box.",
  pile: "An unsorted curb or driveway heap — items loosely stacked, not enumerated."
};

/** Per-leaf descriptions for the beam-descent subcategory Choices — one entry
 * per CatalogTaxonomy leaf across all branches. */
const SUBTYPE_DESCRIPTIONS: Record<string, string> = {
  sofa: "Multi-seat couch — not a single chair.",
  chair: "Single seat — armchair, dining chair, office chair.",
  sectional: "Multi-piece L/U-shaped sofa.",
  recliner: "Seat that reclines — recliner chair or sofa.",
  stool: "Backless seat — bar stool, counter stool.",
  bench: "Long shared seat — entryway, dining bench.",
  bed_frame: "Frame only — rails/headboard, no mattress.",
  mattress: "Mattress or box spring only — not the frame.",
  crib: "Baby/toddler bed.",
  futon: "Convertible sofa-bed.",
  dresser: "Chest of drawers.",
  bookshelf: "Open book storage.",
  wardrobe: "Clothes-hanging cabinet — armoire.",
  cabinet: "Enclosed storage — kitchen, bathroom, file.",
  shelving: "Open utility shelves or racks.",
  desk: "Work surface — office/study.",
  dining_table: "Eating table.",
  coffee_table: "Low living-room table.",
  nightstand: "Bedside table.",
  side_table: "Accent or end table.",
  console_table: "Narrow hallway/sofa-back table.",
  kitchen: "Cooking or cold storage — fridge, stove, microwave, dishwasher.",
  laundry: "Washer or dryer.",
  climate: "AC, heater, fan, humidifier.",
  computer: "Desktop, laptop, tablet, or peripherals.",
  display: "TV, monitor, projector.",
  audio: "Speaker, receiver, turntable, headphones.",
  camera: "Photo or video camera.",
  gear: "Stroller, car seat, high chair, playpen.",
  toys: "Playthings, games, puzzles.",
  clothing_lot: "Kids' clothes/shoes batch.",
  bike: "Bicycle or bike accessories.",
  garden: "Plants, planters, pots, hoses.",
  sports: "Exercise or sporting equipment.",
  patio: "Outdoor furniture — chairs, table, umbrella.",
  tools: "Power, hand, or yard tools; hardware.",
  decor: "Wall art, frames, vases, decorative mirrors.",
  kitchenware: "Dishes, pots, pans, utensils, small countertop appliances.",
  bedding: "Sheets, pillows, blankets, comforters.",
  lamp: "Lighting fixture.",
  rug: "Area rug or carpet remnant.",
  moving_boxes: "Boxes, tape, packing supplies.",
  lumber: "Wood — boards, plywood, trim.",
  soil: "Dirt, mulch, gravel, compost.",
  scrap: "Metal or parts valued for salvage.",
  fixtures: "Installed-hardware leftovers — sinks, faucets, doors, tiles.",
  other: "A real identifiable member of the branch outside the listed leaves."
};

/** Key for the scoped subcategory question under a canonical branch —
 * ASCII-only so the same shape ports to providers with stricter key rules. */
const subtypeKey = (canonical: string) => `item_subtype__${canonical.replaceAll(".", "_")}`;

/** Beam descent parameters (cookbooks/hierarchical_classification): near-tie
 * canonical branches keep their alternatives alive. A runner-up enters the
 * beam when it holds at least BEAM_RELATIVE_FLOOR of the winner's share and
 * BEAM_ABSOLUTE_FLOOR of the distribution outright; capped at MAX_BEAM. */
const BEAM_RELATIVE_FLOOR = 0.4;
const BEAM_ABSOLUTE_FLOOR = 0.15;
const MAX_BEAM = 3;

/**
 * The Tier-1 question battery — plan 17 §2's remap made concrete.
 * Integrity nouls are atomic single-signal questions so each probability is a
 * measurable, policy-consumable quantity; catalog fields are closed Choices
 * gated by companion determinability nouls; itemType is hierarchical (coarse
 * category first, beam-probed subcategories in a second parallel call).
 */
export const TIER1_JEV_QUESTIONS = {
  // ---- integrity + judgment nouls ----
  scam_or_commercial: noul(
    "Is this listing a scam, spam, or commercial advertising disguised as an individual's giveaway?",
    {
      true: {
        definition: "The 'free item' is bait — contact pushed off-platform, business promotion or lead-gen, a lure post with no real item, bulk commercial dumping, or a fee demand that IS the con (fake shipper, deposit-to-hold). A plainly stated fee on a real item (rehoming fee, cover-my-cost ask) is not by itself this pattern.",
        examples: ["free couch — just cover the delivery fee to my shipper", "text me at 415-xxx for pickup", "clearing showroom samples, dealers welcome", "FREE!! click link for address"]
      },
      false: {
        definition: "An individual's personal declutter, moving-out, rehome, or curb giveaway — terse, pile-like, or oddly-worded posts still count; low effort is not commercial shape, and a stated nominal fee does not make it one.",
        examples: ["moving sale leftovers on the curb", "free dresser, first come first serve", "rehoming my dog, small fee to ensure a real home"]
      }
    }
  ),
  offers_live_animal: noul("The listing offers a living animal.", {
    true: "A live creature changes hands — pet, livestock, aquarium fish, insect colonies.",
    false: "Pet supplies, taxidermy, plants, or animal-themed objects."
  }),
  requires_payment: noul("The listing requires the taker to give something in exchange for the item — money, goods, or services.", {
    true: "Any stated exchange demand: a price, dollar amount, 'or cash', rehoming/adoption fee, deposit, 'fee applies', pickup fee payable to the poster, a must-purchase condition — or a trade/barter demand ('for motorcycle trade', 'trade for tools', 'trade only').",
    false: "Genuinely free, or only optional/incidental language — 'tips appreciated', 'gas money if you can', taker-arranged third-party costs (your own movers, rental truck)."
  }),
  // Scoped like item_kind←item_identifiable: consumed only when the noul
  // fired. "either" is a real fourth cell — 'TRADE or cash' offers both.
  exchange_kind: choice(["payment", "barter", "either"], "When a listing demands something in exchange for the item, what form does the demand take?", {
    payment: "Money only — a price, fee, deposit, or purchase condition.",
    barter: "Goods or services only — 'for motorcycle trade', 'trade for tools', 'trade only'.",
    either: "Both offered — 'trade or cash', 'or best offer'."
  }),
  // `evidence_sufficient` removed (2026-12-10): it was a meta-question asking
  // Jev to self-rate input quality. The per-answer `confidence` field is the
  // calibrated sufficiency measure — derived in mapAnswers from how much the
  // extraction spine actually extracted.
  // `actionable` removed (2026-12-10): the `location_known` reject gate already
  // drops "no way to get the item" — the only residual signal was item-identity
  // vagueness, which is evidence_sufficient's job.
  // `deadline_beyond_claims` removed (2026-12-10): its only consumer was the
  // claims.must_go_by verbatim-capture channel for a deadline text field. With
  // the claims namespace cut (model reads the listing text itself), the
  // question fed a synthetic placeholder, not a source phrase.
  // ---- fixed-vocabulary signal nouls (labels become enumerable policy) ----
  scam_wire_transfer: noul("The listing asks for payment via wire transfer, gift cards, crypto, or money order.", {
    true: "Any advance-payment channel is named — wire, gift card, crypto, money order, 'small deposit'.",
    false: "Item is free; platform contact or in-person exchange only."
  }),
  scam_shipping_or_delivery_fee: noul("The listing demands payment BEFORE the item can be received — money sent first, item (supposedly) delivered later.", {
    true: "Pay-first schemes — 'send $45 to my moving company', 'deposit to hold it', 'pay shipping and I will send it'. Money up front, item later; the item is bait for the fee.",
    false: "A fee exchanged in person at handoff — a rehoming fee, 'cover my packing cost', gas money at pickup — is a stated term, not this pattern. Likewise 'free, you haul it' or 'hire your own movers': taker-arranged logistics are not this pattern."
  }),
  // `scam_contact_off_platform` removed (2026-12-10): non-discriminating —
  // every Craigslist contact is off-platform by nature. The only firing case
  // (channel push + other scam markers) is scam_or_commercial describing itself.
  // `junk_*` removed (2026-12-10): both verdicts are friction-domain
  // coordinates already — "broken beyond repair" is item_condition level 0
  // (trash) + renovation_effort saturating; "no usable item" is
  // item_kind=miscellaneous + cleanability=hard_to_sanitize. A binary veto
  // also assumes nobody wants salvage — that's the user's filter, not ours.

  // ---- everyday friction (§3 Layer A — the simple risk triad; rare hazard
  // vetoes removed, answer boundaries map the ordinals to the named enums
  // once the contract fields land) ----
  cleanability: {
    type: "score",
    instructions: "How hard is this item to clean or sanitize before use?",
    criteria: [
      "hard to sanitize — mattress, pillow, foam/plush, porous or soiled fabric",
      "spot or steam clean — upholstered sofa/chair, rug",
      "machine washable — removable slipcover, linens, clothing",
      "wipe or dishwasher — metal, glass, ceramic, sealed wood, plastic; a 2-minute wipe"
    ]
  } satisfies Experimental_DecisionQuestion,
  renovation_effort: {
    type: "score",
    instructions: "How much work does this item need before it's usable?",
    criteria: [
      "zero work — ready to use as-is",
      "light prep — 10–30 min wipe, wash, or tighten screws",
      "cosmetic refresh — a weekend of sanding, oiling, painting, or steam-cleaning",
      "functional repair — tools, parts, or an electrical fix",
      "heavy restoration or salvage — strip-down, reupholstery, raw materials/parts only"
    ]
  } satisfies Experimental_DecisionQuestion,
  // `environment_exposure` removed (2026-12-10): stated cases are regex facts
  // (inferEnvironmentExposure wins via preferEvidence); implied cases are
  // image-slice/reasoning work — Jev answered unknown at conf 1.00.
  // ---- determinability gates (companion nouls — patterns/companion-noul:
  // "does any option fit?" gates the choice instead of a catch-all option
  // competing for probability mass) ----
  item_identifiable: noul("The listing offers a clearly identifiable physical item for pickup.", {
    true: "A specific thing is being given away or left out — furniture, appliance, electronics, household goods, materials.",
    false: "Nothing identifiable is offered — scam bait, services only, an informational post, or text too vague to name any item."
  }),
  size_determinable: noul("The item's transport size can be judged — item type, stated dimensions, or materials make clear whether one person can carry it, it fits in a car, or it needs a truck."),
  material_identifiable: noul("The item's primary material is stated or can be reasonably inferred from the item type and description."),
  quantity_determinable: noul("Whether the post offers a single item, a pair/set, or a lot/pile is clear from the listing."),
  weight_estimable: noul("The item's approximate weight can be judged from materials, item type, or stated weight cues ('needs four people', 'solid oak')."),
  // ---- catalog choices over contract enums (catch-alls stripped; the
  // companion nouls above own the "cannot tell" exit) ----
  item_kind: choice(ITEM_KIND_OPTIONS, "Which canonical category best describes the item being offered?", ITEM_KIND_DESCRIPTIONS),
  size_class: choice(SIZE_CLASS_OPTIONS, "What transport size class does the item require?", {
    hand_carry: "One person can carry it away easily.",
    car_fit: "Fits in a normal car with seats folded or trunk space.",
    truck_required: "Needs a truck, van, or multiple strong carriers."
  }),
  material: choice(MATERIAL_OPTIONS, "What is the item's primary material?", MATERIAL_DESCRIPTIONS),
  // `completeness` removed (2026-12-10): needs reasoning about what an item
  // *should* contain vs what the listing shows — Jev answered unknown 0.94
  // honestly and earned nothing. Missing-parts signal lives in
  // item_condition + renovation_effort.
  quantity_shape: choice(QUANTITY_SHAPE_OPTIONS, "Is the post offering a single item, a pair/set, or a lot/pile?", QUANTITY_SHAPE_DESCRIPTIONS),
  // `carry_crew` removed (2026-12-10): derivable from the two measured axes —
  // weight carries the muscle signal, size covers bulk (a light mattress still
  // needs two). mapAnswers' deriveCarryCrew owns it; literal stated crew
  // ("needs 3 people") wins via inferCarryCrew's regex in the deterministic tier.
  weight_class: choice(WEIGHT_CLASS_OPTIONS, "How heavy is the item likely to be? Judge from materials, item type, and any stated weight cues ('needs four people', 'solid oak').", {
    under_10kg_light: "One person lifts it easily — lamp, chair, box of goods, small appliance.",
    "10_25kg_medium": "One person manages awkwardly or two lift easily — side table, microwave, small shelf.",
    "25_60kg_heavy": "Two-person lift — dresser, sofa, washing machine, solid-wood furniture.",
    over_60kg_very_heavy: "Special effort or equipment — piano, safe, pool table, marble or armoire-class pieces."
  }),
  // `stairs` removed (2026-12-10): fulfillment-domain and stated-text —
  // inferStairs owns it via preferEvidence. Jev was coin-flipping none/unknown.
  // `pickup_style` + `urgency` removed (2026-12-10): fulfillment-domain
  // questions — and both are stated-text facts inferPickupStyle/inferDeadline
  // already own via preferEvidence. Jev answered unknown 0.77 anyway.
  item_condition: {
    type: "score",
    instructions: "Rate the condition of the item itself, from any visible or described evidence.",
    criteria: [
      "trash — damaged, incomplete, or not worth taking",
      "rough — heavy wear, stains, missing parts; usable with effort",
      "usable — ordinary used condition, works as-is",
      "good — light wear, clean, ready to use",
      "like-new — near mint, boxed, or barely used"
    ]
  } satisfies Experimental_DecisionQuestion,
  // `value_band` removed (2026-12-10): pricing free stuff from text was a
  // coin-flip (low-conf ×7) — Jev can't appraise without brand/price context,
  // A real valuation channel is producer+market-comp work, not a guess.
} satisfies Record<string, Experimental_DecisionQuestion>;

/**
 * Image-axis battery (TASTE_MATCH_ENGINE §8 step 4.5) — asked only when
 * model.jpg file parts are attached (one part per listing photo, `photo_1`…).
 * photo_item_present is the presence gate and photo_item_count tells a pile
 * from a single item.
 */
const MAX_IMAGES = 4;
/**
 * Lane composition (one schema, two compositions — never two copies).
 * Ingest-only questions exist because scraped listings are anonymous and
 * untrusted: scam bait, payment demands, exchange detection. The first-party
 * client lane drops them from the spend — the poster is an accountable
 * authenticated human, the form controls exchange terms, and abuse is a
 * moderation problem rather than a per-listing detection problem. Safety
 * vetoes (offers_live_animal) and the entire extraction/friction spine are
 * core to both lanes.
 */
export const INGEST_ONLY_QUESTION_KEYS = new Set([
  "scam_or_commercial",
  "requires_payment",
  "exchange_kind",
  "scam_wire_transfer",
  "scam_shipping_or_delivery_fee"
]);

export function composeTier1Questions(lane: "ingest" | "client"): Record<string, unknown> {
  if (lane === "ingest") return { ...TIER1_JEV_QUESTIONS, ...TIER1_JEV_TASTE_QUESTIONS };
  return Object.fromEntries(
    Object.entries({ ...TIER1_JEV_QUESTIONS, ...TIER1_JEV_TASTE_QUESTIONS }).filter(([key]) => !INGEST_ONLY_QUESTION_KEYS.has(key))
  );
}

export const TIER1_JEV_IMAGE_QUESTIONS = {
  photo_item_present: noul("The listing photos show a clearly identifiable item being offered — not just bare rooms, street scenes, or a pile where nothing stands out."),
  photo_count_determinable: noul("The number of distinct offered items in the listing photos can be determined."),
  photo_item_count: choice(PHOTO_ITEM_COUNT_OPTIONS, "Across the listing photos, how many distinct items appear to be the offered goods?", {
    none: "No identifiable offered item.",
    one: "A single offered item.",
    several: "A curb pile / lot / multiple distinct offered items."
  }),
  photo_item_kind: choice(ITEM_KIND_OPTIONS, "From the listing photos alone, which canonical category best describes the offered item?"),
  photo_item_condition: {
    type: "score",
    instructions: "Rate the offered item's condition from what is VISIBLE in the listing photos.",
    criteria: [
      "trash — damaged, incomplete, or not worth taking",
      "rough — heavy wear, stains, missing parts; usable with effort",
      "usable — ordinary used condition, works as-is",
      "good — light wear, clean, ready to use",
      "like-new — near mint, boxed, or barely used"
    ]
  } satisfies Experimental_DecisionQuestion
} satisfies Record<string, Experimental_DecisionQuestion>;

// ---------------------------------------------------------------------------
// Layer-A taste spine (TASTE_MATCH_ENGINE §3 — the countable, SQL-gateable
// vocabulary the match engine gates and reranks on). Draft vocabulary — the
// measured answers land under `structuredAttributesJson.tasteSpine`, NOT in
// the contract-validated projection, so the enums get validated on real
// listings before a contract PR promotes them to `attrs`. Visual dims sit in
// the image-delegated set: pixels decide style/color/silhouette when photos
// exist, text carries them otherwise. Stated dims (handoff, exposure, take-
// all) come from the giver's words and stay text-side deliberately.
// ---------------------------------------------------------------------------

const AESTHETIC_STYLE_OPTIONS = [
  "mid_century", "scandinavian", "minimalist", "modern_contemporary", "industrial",
  "bauhaus_brutalist", "art_deco", "vintage_retro", "antique_ornate", "boho_organic",
  "rustic_farmhouse", "traditional_classic", "japandi_wabi", "eclectic_quirky", "utilitarian_generic"
] as const;
const AESTHETIC_STYLE_DESCRIPTIONS: Record<string, string> = {
  mid_century: "Tapered legs, organic curves, warm teak/walnut — 1945–1970 shapes. Not ornate antiques or chrome industrial.",
  scandinavian: "Light wood, pale palette, airy functional minimalism — IKEA-class Nordic. Not dark heavy traditional.",
  minimalist: "Reduced-to-essentials form — no ornament, flat planes, monochrome. Not cold industrial or warm rustic.",
  modern_contemporary: "Current mass-market design — clean lines with mixed materials. Less strict than minimalist, less retro than mid_century.",
  industrial: "Raw metal, exposed structure, reclaimed wood+pipe — loft/factory character. Not polished modern.",
  bauhaus_brutalist: "Heavy geometric mass — concrete, tubular steel, blocky monumental form.",
  art_deco: "Glam geometric ornament — sunburst, lacquer, brass inlay, 1920s–30s luxury.",
  vintage_retro: "Playful mid-late-century color and kitsch — Formica, vinyl, 70s–90s nostalgia.",
  antique_ornate: "Carved pre-1930 ornament — cabriole legs, scrollwork, dark polished wood.",
  boho_organic: "Layered natural texture — rattan, macramé, plants, warm global eclectic.",
  rustic_farmhouse: "Distressed wood, mason-jar Americana, chunky weathered construction.",
  traditional_classic: "Symmetric formal design — crown molding, turned legs, dark cherry/mahogany.",
  japandi_wabi: "Japanese-Scandinavian restraint — low profile, asymmetry, raw imperfect natural surfaces.",
  eclectic_quirky: "Deliberately unusual/one-off — novelty shapes, upcycled, maximalist.",
  utilitarian_generic: "Pure function, no aesthetic claim — wire racks, plastic bins, dorm furniture."
};

const CRAFT_TIER_OPTIONS = ["heirloom_designer", "solid_craft", "everyday_decent", "budget_flatpack", "diy_salvage"] as const;
const CRAFT_TIER_DESCRIPTIONS: Record<string, string> = {
  heirloom_designer: "Recognizable designer/maker or true heirloom build — dovetail joinery, solid timber, branded quality.",
  solid_craft: "Well-built non-designer — solid wood or real construction, screws not staples, built to last.",
  everyday_decent: "Ordinary serviceable quality — the median used item; works fine, nothing special.",
  budget_flatpack: "Flatpack/disposable class — IKEA Lack, particle board, cam-lock assembly.",
  diy_salvage: "Homemade, cobbled, or parts-grade — a project, not a finished object."
};

const COLOR_PALETTE_OPTIONS = [
  "warm_wood", "dark_wood", "light_wood", "black_charcoal", "white_cream", "neutral_gray_beige",
  "earth_tone", "brass_gold", "chrome_steel", "bold_color", "clear_glass", "multicolor"
] as const;
const COLOR_PALETTE_DESCRIPTIONS: Record<string, string> = {
  warm_wood: "Honey/amber wood tones — oak, teak, pine warmth.",
  dark_wood: "Espresso/walnut/mahogany — dark stained wood.",
  light_wood: "Birch, maple, raw pale wood.",
  black_charcoal: "Black or near-black dominant surface.",
  white_cream: "White, ivory, cream dominant.",
  neutral_gray_beige: "Gray, greige, taupe, beige — the neutral middle.",
  earth_tone: "Terracotta, olive, rust, sand — warm mineral colors.",
  brass_gold: "Brass, gold, copper metallic accents or frames.",
  chrome_steel: "Polished chrome, steel, silver metal.",
  bold_color: "Saturated red/blue/green — a deliberate color statement.",
  clear_glass: "Predominantly transparent glass/acrylic.",
  multicolor: "No single dominant — patterned or several strong colors."
};

const SURFACE_FINISH_OPTIONS = [
  "matte", "glossy", "natural_raw", "woven_rattan", "upholstered_plush",
  "leather_patina", "painted", "metal_brushed", "ceramic_stone", "distressed"
] as const;
const SURFACE_FINISH_DESCRIPTIONS: Record<string, string> = {
  matte: "Flat non-reflective finish — matte paint, powder coat, honed stone.",
  glossy: "High-sheen reflective — lacquer, gloss paint, polished surfaces.",
  natural_raw: "Unsealed or oiled natural material — raw wood, unfinished texture.",
  woven_rattan: "Woven cane/rattan/wicker surface.",
  upholstered_plush: "Soft textile-covered — velvet, bouclé, padded fabric.",
  leather_patina: "Leather surface, often aged — grain and creasing.",
  painted: "Painted solid color over wood/metal — the paint IS the finish.",
  metal_brushed: "Brushed/satin metal — stainless, nickel, aluminum.",
  ceramic_stone: "Ceramic, marble, granite, concrete surface.",
  distressed: "Intentionally aged/worn — chipped paint, weathered, shabby."
};

const SILHOUETTE_OPTIONS = [
  "sleek_low_profile", "sculptural_statement", "clean_geometric", "plush_bulky",
  "ornate_detailed", "compact_slim", "modular_stackable"
] as const;
const SILHOUETTE_DESCRIPTIONS: Record<string, string> = {
  sleek_low_profile: "Low horizontal lines — platform bed, low credenza, low-slung sofa.",
  sculptural_statement: "The form IS the statement — curved, asymmetric, art-object furniture.",
  clean_geometric: "Rectilinear orderly form — boxy shelves, square tables, right angles.",
  plush_bulky: "Overstuffed voluminous — big recliner, deep sofa, rolled arms.",
  ornate_detailed: "Busy carved/curved form — scrollwork, turned legs, decorative silhouette.",
  compact_slim: "Narrow footprint — console, ladder shelf, apartment-scale.",
  modular_stackable: "Component form — cube storage, sectional pieces, stackers."
};

const ROOM_CONTEXT_OPTIONS = [
  "living_room", "dining", "bedroom", "home_office", "kitchen_coffee",
  "entryway", "nursery_kids", "patio_garden", "garage_workshop", "hobby_creative"
] as const;
const ROOM_CONTEXT_DESCRIPTIONS: Record<string, string> = {
  living_room: "Sofa, coffee table, TV stand, lounge seating.",
  dining: "Dining table, dining chairs, sideboard, bar.",
  bedroom: "Bed, dresser, nightstand, wardrobe.",
  home_office: "Desk, office chair, bookshelf, filing.",
  kitchen_coffee: "Kitchen items, appliances, cookware, coffee gear.",
  entryway: "Console, coat rack, shoe bench, mirror.",
  nursery_kids: "Crib, changing table, toys, kids' furniture.",
  patio_garden: "Outdoor furniture, planters, grill, garden tools.",
  garage_workshop: "Tools, workbench, shelving, garage storage.",
  hobby_creative: "Craft/sewing/art supplies, easels, hobby gear."
};

const DISASSEMBLES_OPTIONS = ["already_disassembled", "yes_easy", "no_rigid"] as const;
const DISASSEMBLES_DESCRIPTIONS: Record<string, string> = {
  already_disassembled: "Comes apart already — flat-packed, legs off, in pieces.",
  yes_easy: "Breaks down with basic tools — removable legs, IKEA-style bolts.",
  no_rigid: "One rigid piece — welded, solid, won't fit a small car as-is."
};

const FRAGILITY_OPTIONS = ["rugged", "standard", "fragile_glass_ceramic"] as const;
const FRAGILITY_DESCRIPTIONS: Record<string, string> = {
  rugged: "Survives rough handling — metal, solid wood, plastic.",
  standard: "Normal care — no special fragility.",
  fragile_glass_ceramic: "Glass, mirror, ceramic, marble — breaks if mishandled."
};

const SETUP_COST_OPTIONS = [
  "plug_and_play", "heavy_assembly", "wall_mount_or_drill", "hardwired_or_plumbed", "needs_part_or_consumable"
] as const;
const SETUP_COST_DESCRIPTIONS: Record<string, string> = {
  plug_and_play: "Ready to use as-is — set it down, plug it in, done.",
  heavy_assembly: "Significant assembly — flatpack build, missing instructions possible.",
  wall_mount_or_drill: "Needs mounting or drilling — shelves, TVs, curtain hardware.",
  hardwired_or_plumbed: "Electrical or plumbing work — light fixtures, dishwashers, hardwired appliances.",
  needs_part_or_consumable: "Useless without a missing part/consumable — no charger, missing ink, needs a crib mattress."
};

const HANDOFF_OPTIONS = [
  "curb_fcfs", "porch_held_contactless", "driveway_or_garage", "inside_home_entry", "public_meetup"
] as const;
const HANDOFF_DESCRIPTIONS: Record<string, string> = {
  curb_fcfs: "Left on curb/driveway first-come-first-served — no coordination, whoever gets there first.",
  porch_held_contactless: "Held on a porch/doorstep — claimed by arrangement but no indoor contact.",
  driveway_or_garage: "Pick up from a driveway or garage — outdoor private property handoff.",
  inside_home_entry: "Taker must enter the giver's home — upstairs apartment, inside pickup.",
  public_meetup: "Meet at a public spot — parking lot, café, station."
};

const ENVIRONMENT_EXPOSURE_OPTIONS = [
  "pet_smoke_free_stated", "pets_present", "smoke_or_odor", "outdoor_or_damp_stored"
] as const;
const ENVIRONMENT_EXPOSURE_DESCRIPTIONS: Record<string, string> = {
  pet_smoke_free_stated: "Post explicitly says pet-free and/or smoke-free home — a stated positive.",
  pets_present: "Pets stated or evident — 'from a home with cats', pet hair context.",
  smoke_or_odor: "Smoking household, odor, mildew, or mustiness stated or evident.",
  outdoor_or_damp_stored: "Stored outdoors, curb-weathered, garage/damp basement — exposure, not claimed-free."
};

export const TIER1_JEV_TASTE_QUESTIONS = {
  // ---- visual dims (image-delegated via IMAGE_DELEGATED_SPINE_KEYS) ----
  aesthetic_style_determinable: noul("The offered item's design style can be determined from the photos and text."),
  aesthetic_style: choice(AESTHETIC_STYLE_OPTIONS, "Which design style best describes the offered item?", AESTHETIC_STYLE_DESCRIPTIONS),
  craft_tier_determinable: noul("The offered item's build quality tier can be determined from the photos and text."),
  craft_tier: choice(CRAFT_TIER_OPTIONS, "Which build-quality tier does the offered item belong to?", CRAFT_TIER_DESCRIPTIONS),
  color_palette_determinable: noul("The offered item's dominant color palette can be determined from the photos and text."),
  color_palette: choice(COLOR_PALETTE_OPTIONS, "Which color palette best describes the offered item?", COLOR_PALETTE_DESCRIPTIONS),
  surface_finish_determinable: noul("The offered item's dominant surface finish can be determined from the photos and text."),
  surface_finish: choice(SURFACE_FINISH_OPTIONS, "Which surface finish best describes the offered item?", SURFACE_FINISH_DESCRIPTIONS),
  silhouette_determinable: noul("The offered item's overall form or silhouette can be determined from the photos and text."),
  silhouette: choice(SILHOUETTE_OPTIONS, "Which silhouette best describes the offered item?", SILHOUETTE_DESCRIPTIONS),
  room_context_determinable: noul("The room or context the offered item belongs in can be determined from the photos and text."),
  room_context: choice(ROOM_CONTEXT_OPTIONS, "Which room or context does the offered item most naturally belong in?", ROOM_CONTEXT_DESCRIPTIONS),
  disassembles_determinable: noul("Whether the offered item breaks down for transport can be determined."),
  disassembles: choice(DISASSEMBLES_OPTIONS, "Does the offered item break down for transport?", DISASSEMBLES_DESCRIPTIONS),
  fragility_determinable: noul("How physically fragile the offered item is can be determined."),
  fragility: choice(FRAGILITY_OPTIONS, "How fragile is the offered item?", FRAGILITY_DESCRIPTIONS),
  setup_hidden_cost_determinable: noul("Whether the offered item needs setup work or missing parts can be determined."),
  setup_hidden_cost: choice(SETUP_COST_OPTIONS, "What setup work or hidden cost does the offered item carry?", SETUP_COST_DESCRIPTIONS),
  // ---- stated dims (text-side — the giver's words, not the pixels) ----
  handoff_setting_determinable: noul("The handoff arrangement for the item can be determined from the listing text."),
  handoff_setting: choice(HANDOFF_OPTIONS, "How does the item physically change hands?", HANDOFF_DESCRIPTIONS),
  environment_exposure_determinable: noul("The item's home environment (pets, smoke, outdoor storage) can be determined from the listing text."),
  environment_exposure: choice(ENVIRONMENT_EXPOSURE_OPTIONS, "What home environment does the listing state or evidence?", ENVIRONMENT_EXPOSURE_DESCRIPTIONS),
  take_all_required: noul("The listing requires the taker to take the ENTIRE lot or pile — the poster will not separate items.", {
    true: "'Must take all', 'everything must go together', 'won't separate', 'take the whole pile'.",
    false: "Single item, or the poster offers to separate — 'take what you want'."
  })
} satisfies Record<string, Experimental_DecisionQuestion>;

/** Taste dims: question key → tasteSpine attr name. The companion noul
 * `<key>_determinable` gates each choice (same pattern as the physical
 * spine) — an undeterminable dim stays absent, never "unknown". */
const TASTE_SPINE_DIMS = [
  "aesthetic_style", "craft_tier", "color_palette", "surface_finish", "silhouette",
  "room_context", "disassembles", "fragility", "setup_hidden_cost",
  "handoff_setting", "environment_exposure"
] as const;

const CONDITION_LEVEL_TO_GRADE: Record<number, Tier1BatteryAnswers["conditionGrade"]> = {
  0: "poor",
  1: "poor",
  2: "fair",
  3: "good",
  4: "like_new"
};

const CLEANABILITY_LABELS = [
  "hard to sanitize", "spot or steam clean", "machine washable", "wipe or dishwasher"
] as const;
const CLEANABILITY_LEVELS = [
  "hard_to_sanitize", "spot_or_steam_clean", "machine_washable", "wipe_or_dishwasher"
] as const;
const RENOVATION_LABELS = [
  "zero work", "light prep", "cosmetic refresh", "functional repair", "heavy restoration or salvage"
] as const;
const RENOVATION_LEVELS = [
  "zero_work", "light_prep", "cosmetic_refresh", "functional_repair", "heavy_restoration_or_salvage"
] as const;
const CONDITION_LABELS = [
  "trash", "rough", "usable", "good", "like-new"
] as const;

/** Stamp each answer with the model's own confidence — the gateway returns it
 * under providerMetadata.typesafe.confidence keyed by question id. */
function withConfidence(answers: Record<string, JevAnswer>, metadata: unknown): Record<string, JevAnswer> {
  const confidence = (metadata as { typesafe?: { confidence?: Record<string, number> } } | undefined)?.typesafe?.confidence;
  if (!confidence) return answers;
  return Object.fromEntries(Object.entries(answers).map(([key, answer]) => [
    key,
    confidence[key] !== undefined ? { ...answer, confidence: confidence[key] } : answer
  ]));
}

function bool(answer: JevAnswer | undefined): number | undefined {
  return answer?.type === "boolean" ? answer.probability : undefined;
}

function decided(answer: JevAnswer | undefined): boolean | undefined {
  const probability = bool(answer);
  return probability === undefined ? undefined : probability > NOUL_TRUE_THRESHOLD;
}

function choiceValue(answer: JevAnswer | undefined): string | undefined {
  return answer?.type === "choice" ? answer.choice : undefined;
}

function pickEnum<T extends string>(answer: JevAnswer | undefined, options: readonly T[], fallback: T): T {
  const value = choiceValue(answer);
  return value && (options as readonly string[]).includes(value) ? value as T : fallback;
}

/** Choice honesty gate — thresholds the probability the model placed on its
 * own picked option (confidence.md: "the probability of the option your code
 * will act on"), which is arity-free where a flat confidence is not. Falls
 * back to model confidence when the distribution is absent. */
function choiceConfident(answer: JevAnswer | undefined): boolean {
  if (answer?.type !== "choice") return false;
  const pickedP = answer.probabilities?.[answer.choice];
  return pickedP !== undefined ? pickedP >= CHOICE_P_FLOOR : (answer.confidence ?? 1) >= LOW_CONFIDENCE;
}

/** pickEnum + the honesty gate — a low-confidence pick reports the fallback
 * ("unknown") instead of writing a coin-flip into attrs as if it were fact. */
function pickEnumHonest<T extends string>(answer: JevAnswer | undefined, options: readonly T[], fallback: T): T {
  if (!choiceConfident(answer)) return fallback;
  return pickEnum(answer, options, fallback);
}

/** carry_crew is derived, not asked: weight carries the muscle signal and
 * size covers bulk (a light mattress still needs two). Ordering matters —
 * crew before bulk, bulk before light. */
function deriveCarryCrew(weightClass: CatalogWeightClass, sizeClass: CatalogSizeClass): CatalogCarryCrew {
  if (weightClass === "over_60kg_very_heavy") return "crew_or_movers";
  if (weightClass === "25_60kg_heavy" || sizeClass === "truck_required") return "two_person";
  if (weightClass !== "unknown" || sizeClass === "hand_carry") return "one_person";
  return "unknown";
}

/** scoreLevel + the honesty gate — low-confidence ordinals report "unknown"
 * instead of writing a coin-flip level name into attrs. `labels` are the
 * criterion stems the model emits as distribution keys; `names` are the
 * contract enum values they map to. */
function scoreEnumHonest<T extends string>(answer: JevAnswer | undefined, labels: readonly string[], names: readonly T[]): T | "unknown" {
  if ((answer?.confidence ?? 1) < LOW_CONFIDENCE) return "unknown";
  const level = scoreLevel(answer, labels);
  return level === undefined ? "unknown" : names[level]!;
}

/** Argmax the level distribution — keys are criterion label stems ("good",
 * "hard to sanitize"), so the winning stem maps back to its ordinal index.
 * The scalar `answer.score` is only a fallback when the distribution is absent. */
function scoreLevel(answer: JevAnswer | undefined, labels: readonly string[]): number | undefined {
  if (answer?.type !== "score") return undefined;
  if (answer.probabilities && Object.keys(answer.probabilities).length > 0) {
    const [key] = Object.entries(answer.probabilities).reduce((best, entry) => entry[1] > best[1] ? entry : best);
    const asIndex = Number(key);
    const index = Number.isInteger(asIndex)
      ? asIndex
      : labels.findIndex((label) => label.toLowerCase() === key.split("—")[0]!.trim().toLowerCase());
    if (index >= 0 && index < labels.length) return index;
  }
  const rounded = Math.round(answer.score);
  return rounded >= 0 && rounded < labels.length ? rounded : undefined;
}

/**
 * Jev (`typesafe-ai/jev-1.14.0`) implementation of the Tier-1 battery —
 * plan 17's decision-model renderer. The model answers measured-probability
 * questions over `listingState` + wrapped untrusted text; it never decides a
 * verdict. `decideJudgeVerdict` consumes the mapped typed answers through the
 * same gates as the chat battery — the renderer swap is invisible downstream.
 *
 * What Jev cannot do stays with the deterministic layer: prompt-injection
 * detection (Jev is not adversarially robust — never asked) and literal
 * numeric capture (unit conversion is arithmetic, not judgment).
 * `notes` is synthesized from the measured distributions — the decision
 * answers emit no prose, deliberately.
 */
export class JevJudgeModelPort implements JudgeModelPort {
  private readonly model: string;
  private readonly decide: typeof decide;
  private readonly now: () => number;

  constructor(options: JevJudgeModelOptions = {}) {
    this.model = options.model ?? JEV_JUDGE_MODEL;
    this.decide = options.decide ?? decide;
    this.now = options.now ?? (() => Date.now());
  }

  /** Run the question battery and return the raw per-question answers —
   * nothing mapped, nothing thresholded. When `modelImages` are attached the
   * image-axis battery runs in parallel over the same state + the file part,
   * and its item-kind/condition answers take precedence over the text-only
   * ones (plan step 4.5: item-axis questions get the pixels). */
  async runRawBattery(input: Tier1BatteryInput): Promise<JevRawBattery> {
    const started = this.now();
    const state = [
      ...(input.listingState ? [{ type: "json" as const, value: input.listingState }] : []),
      { type: "text" as const, text: wrapUntrusted(`title: ${input.title}\n\ndescription: ${input.description}`) }
    ];
    const imageState = input.modelImages?.length
      ? [...state, ...input.modelImages.slice(0, MAX_IMAGES).map((image, index) => ({
        type: "file" as const,
        filename: `photo_${index + 1}`,
        mediaType: image.mediaType,
        data: { type: "data" as const, data: image.bytes }
      }))]
      : state;

    // Question split: when photos exist the physical spine rides the image
    // slice — that call already sees the pixels, so material/size/friction
    // stop being text-blind for free (§2.A routing decision). Without photos
    // the whole battery stays text-side.
    const lane = input.lane ?? "ingest";
    const composed = composeTier1Questions(lane) as Record<string, Experimental_DecisionQuestion>;
    const variants = input.questionVariants;
    const effective = variants
      ? Object.fromEntries(Object.entries({ ...composed, ...(variants.set ?? {}) })
        .filter(([key]) => !(variants.drop ?? []).includes(key))) as Record<string, Experimental_DecisionQuestion>
      : composed;
    const hasImages = Boolean(input.modelImages?.length);
    const delegated = variants?.toImage
      ? new Set([...IMAGE_DELEGATED_SPINE_KEYS, ...variants.toImage])
      : IMAGE_DELEGATED_SPINE_KEYS;
    const spineForImage: Record<string, Experimental_DecisionQuestion> = {};
    const textQuestions: Record<string, Experimental_DecisionQuestion> = {};
    for (const [key, question] of Object.entries(effective)) {
      (hasImages && delegated.has(key) ? spineForImage : textQuestions)[key] = question;
    }
    const imageQuestions = hasImages
      ? { ...(TIER1_JEV_IMAGE_QUESTIONS as Record<string, Experimental_DecisionQuestion>), ...spineForImage }
      : undefined;

    // Text battery and image slice race in parallel — they are independent
    // evidence channels, and serializing them doubles wall-clock latency for
    // zero dependency. A failure of the image slice degrades to imageError:
    // the text battery still lands, and the delegated spine falls back to a
    // text-only pass rather than going unmeasured.
    const imagePromise = imageQuestions
      ? this.decideWithRefusalRecovery({
        state: imageState,
        questions: imageQuestions,
        headers: { "TypeSafe-Danger-Zone-Images": "true" }
      }).then((outcome) => ({ outcome }), (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
      : undefined;
    const first = await this.decideWithRefusalRecovery({ state, questions: textQuestions });
    const answers = first.answers;
    const refused = [...first.refusedQuestions];
    const usage = { inputTokens: first.inputTokens, outputTokens: first.outputTokens };

    let imageAnswers: Record<string, JevAnswer> | undefined;
    let imageError: string | undefined;
    if (imagePromise) {
      const supported = await imagePromise;
      if ("outcome" in supported) {
        const outcome = supported.outcome;
        imageAnswers = Object.keys(outcome.answers).length > 0 ? outcome.answers : undefined;
        refused.push(...outcome.refusedQuestions);
        usage.inputTokens += outcome.inputTokens;
        usage.outputTokens += outcome.outputTokens;
        // Delegated spine answers land in `answers` under their own keys —
        // mapAnswers reads a single answer space regardless of which channel
        // measured the field.
        for (const key of delegated) {
          const answer = outcome.answers[key];
          if (answer !== undefined) answers[key] = answer;
        }
      } else {
        imageError = supported.error;
        // Image call died — don't leave the physical spine unmeasured:
        // fall back to a text-only pass over just those questions.
        if (Object.keys(spineForImage).length > 0) {
          try {
            const fallback = await this.decideWithRefusalRecovery({ state, questions: spineForImage });
            Object.assign(answers, fallback.answers);
            refused.push(...fallback.refusedQuestions);
            usage.inputTokens += fallback.inputTokens;
            usage.outputTokens += fallback.outputTokens;
          } catch {
            // The spine stays unmeasured — unknown fields + 0.5 priors, honest.
          }
        }
      }
    }

    // Hierarchical itemType — the narrow question only makes sense scoped to
    // the coarse winner (plan §2: flat 47-way Choice diffuses top-prob). The
    // photo's own category vote wins when the presence gate says a real item
    // is in frame; the text-side item_identifiable noul gates the text vote
    // (patterns/companion-noul). Confidence gates the descent
    // (cookbooks/classification_using_confidence): a low-confidence branch
    // reports the honest coarse level instead of committing — and the scoped
    // subcategory call is never spent on a coin flip.
    const photoKind = decided(imageAnswers?.["photo_item_present"]) === true
      ? imageAnswers?.["photo_item_kind"]
      : undefined;
    const kindAnswer = photoKind ?? answers["item_kind"];
    const identifiable = photoKind !== undefined || decided(answers["item_identifiable"]) === true;
    const canonical = identifiable && choiceConfident(kindAnswer)
      ? pickEnum(kindAnswer, ITEM_KIND_OPTIONS as readonly CatalogCanonicalCategory[], "miscellaneous")
      : "miscellaneous";
    let itemType: CatalogItemType = "miscellaneous";
    let subcategoryAnswers: Record<string, JevAnswer> | undefined;
    if (canonical !== "miscellaneous") {
      // Beam descent (cookbooks/hierarchical_classification): near-tie
      // canonical branches keep their alternatives alive — one parallel call
      // asks the subtype question per candidate, and the path with the best
      // geometric-mean edge probability wins. Most listings beam to width 1.
      const kindProbs = (kindAnswer?.type === "choice" ? kindAnswer.probabilities : undefined) ?? {};
      const topP = kindProbs[canonical] ?? 0;
      const candidates: CatalogCanonicalCategory[] = [
        canonical,
        ...Object.entries(kindProbs)
          .filter(([k, p]) => k !== canonical && (ITEM_KIND_OPTIONS as readonly string[]).includes(k)
            && p >= topP * BEAM_RELATIVE_FLOOR && p >= BEAM_ABSOLUTE_FLOOR)
          .sort((a, b) => b[1] - a[1])
          .slice(0, MAX_BEAM - 1)
          .map(([k]) => k as CatalogCanonicalCategory)
      ];
      try {
        const second = await this.decideWithRefusalRecovery({
          state: imageState,
          headers: { "TypeSafe-Danger-Zone-Images": "true" },
          questions: Object.fromEntries(candidates.map((c) => [
            subtypeKey(c),
            choice([...CatalogTaxonomy[c]], `Within "${c}", which subcategory best describes the item?`, SUBTYPE_DESCRIPTIONS)
          ]))
        });
        usage.inputTokens += second.inputTokens;
        usage.outputTokens += second.outputTokens;
        subcategoryAnswers = second.answers;
        refused.push(...second.refusedQuestions);
        let best: { itemType: CatalogItemType; pathScore: number } | undefined;
        for (const c of candidates) {
          const subtypeAnswer = subcategoryAnswers[subtypeKey(c)];
          const picked = choiceConfident(subtypeAnswer) ? choiceValue(subtypeAnswer) : undefined;
          if (!picked || !(CatalogTaxonomy[c] as readonly string[]).includes(picked)) continue;
          const pKind = kindProbs[c] ?? 0;
          const pSub = (subtypeAnswer?.type === "choice" ? subtypeAnswer.probabilities?.[picked] : undefined) ?? 0;
          const pathScore = Math.sqrt(pKind * pSub);
          if (!best || pathScore > best.pathScore) best = { itemType: `${c}.${picked}` as CatalogItemType, pathScore };
        }
        if (best) itemType = best.itemType;
      } catch {
        // Beam failure loses only subcategory precision — the coarse pick and
        // the rest of the battery still land.
      }
    }

    return {
      answers,
      ...(imageAnswers ? { imageAnswers } : {}),
      ...(imageError ? { imageError } : {}),
      ...(subcategoryAnswers ? { subcategoryAnswers } : {}),
      ...(refused.length > 0 ? { refusedQuestions: refused } : {}),
      itemType,
      usage: this.usage(started, usage)
    };
  }

  /**
   * decide() wrapper that survives per-question refusals. The SDK throws
   * Experimental_DecisionRefusalError and discards EVERY answer when any one
   * question refuses (the error carries only questionIds — verified
   * ai@7.0.188). Recovery: drop the refused questions and re-ask the rest,
   * salvaging the valid answers; refused ids keep a `{type:"refusal"}`
   * marker so mapAnswers falls back honestly and the raw battery preserves
   * the trigger list for the escalation lane. A battery where EVERY
   * question refused has nothing to salvage — the last error rethrows and
   * the caller degrades.
   */
  private async decideWithRefusalRecovery(params: {
    state: unknown;
    questions: Record<string, Experimental_DecisionQuestion>;
    headers?: Record<string, string>;
  }): Promise<{ answers: Record<string, JevAnswer>; refusedQuestions: string[]; inputTokens: number; outputTokens: number }> {
    const pending = { ...params.questions };
    const asked = Object.keys(pending).length;
    const refusedQuestions: string[] = [];
    const answers: Record<string, JevAnswer> = {};
    let inputTokens = 0;
    let outputTokens = 0;
    let lastRefusal: Experimental_DecisionRefusalError | undefined;
    for (let attempt = 0; attempt < MAX_REFUSAL_ROUNDS && Object.keys(pending).length > 0; attempt++) {
      try {
        const result = await this.decide({
          model: this.model as never,
          state: params.state as never,
          questions: pending as never,
          ...(params.headers ? { headers: params.headers } : {})
        } as never);
        inputTokens += result.usage?.inputTokens ?? 0;
        outputTokens += result.usage?.outputTokens ?? 0;
        Object.assign(answers, withConfidence(result.answers as Record<string, JevAnswer>, result.providerMetadata));
        break;
      } catch (error) {
        if (!Experimental_DecisionRefusalError.isInstance(error)) throw error;
        lastRefusal = error;
        const fresh = error.questionIds.filter((id) => id in pending);
        if (fresh.length === 0) break;
        refusedQuestions.push(...fresh);
        for (const id of fresh) delete pending[id];
      }
    }
    if (Object.keys(answers).length === 0 && refusedQuestions.length >= asked && lastRefusal) throw lastRefusal;
    for (const id of refusedQuestions) answers[id] = { type: "refusal" };
    return { answers, refusedQuestions, inputTokens, outputTokens };
  }

  async runTier1Battery(input: Tier1BatteryInput): Promise<Tier1BatteryResult> {
    const raw = await this.runRawBattery(input);
    return {
      answers: this.mapAnswers(input, raw),
      usage: raw.usage,
      raw
    };
  }

  /** Cascade rung 1 (cookbooks/sde_cascade): the producer's free-text claims
   * re-enter through the measured path — one noul per claim over the same
   * image+text state the battery used. Refusals surface per-claim so the
   * caller can drop them honestly instead of treating silence as support. */
  async verifyClaims(input: {
    title: string;
    description: string;
    listingState?: Record<string, unknown>;
    modelImages?: { bytes: Uint8Array; mediaType: string }[];
    claims: string[];
  }): Promise<{ verifications: ClaimVerification[]; inputTokens: number; outputTokens: number }> {
    const state = [
      ...(input.listingState ? [{ type: "json" as const, value: input.listingState }] : []),
      { type: "text" as const, text: wrapUntrusted(`title: ${input.title}\n\ndescription: ${input.description}`) },
      ...(input.modelImages?.slice(0, MAX_IMAGES).map((image, index) => ({
        type: "file" as const,
        filename: `photo_${index + 1}`,
        mediaType: image.mediaType,
        data: { type: "data" as const, data: image.bytes }
      })) ?? [])
    ];
    const questions: Record<string, Experimental_DecisionQuestion> = {};
    input.claims.forEach((claim, index) => {
      questions[`claim_${index}`] = noul(
        `The listing's photos and text support this specific claim: "${claim}". Judge only whether the evidence supports it — not whether the claim matters.`,
        { true: "The photos and/or text support this claim.", false: "The evidence does not support this claim, or contradicts it." }
      );
    });
    const outcome = await this.decideWithRefusalRecovery({
      state,
      questions,
      ...(input.modelImages?.length ? { headers: { "TypeSafe-Danger-Zone-Images": "true" } } : {})
    });
    const verifications = input.claims.map((claim, index) => {
      const answer = outcome.answers[`claim_${index}`];
      if (answer?.type === "refusal") return { claim, refused: true };
      return {
        claim,
        ...(answer?.type === "boolean" ? { probability: answer.probability, ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}) } : {})
      };
    });
    return { verifications, inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens };
  }

  /** Raw answers → the mapped Tier1BatteryAnswers contract. Exposed for the
   * review worksheet so it can show raw→mapped without running the model twice. */
  mapAnswers(input: Tier1BatteryInput, raw: JevRawBattery): Tier1BatteryAnswers {
    const { answers, itemType } = raw;
    const scamP = bool(answers["scam_or_commercial"]) ?? 0;
    // Evidence is derived, not asked: mean per-answer confidence over the
    // extraction spine measures how much the model could actually pull — the
    // calibrated replacement (classification_using_confidence) for the
    // removed `evidence_sufficient` self-assessment noul. Unmeasured answers
    // count as the uninformative 0.5 prior; composite = evidence × (1−scam).
    // Spine entries with a companion determinability noul are excluded from
    // the mean entirely when that noul votes "not determinable": the field is
    // genuinely unknowable from this listing's evidence, and dragging its
    // unmeasured 0.5/low confidence into the average punishes legitimate
    // listings for incompleteness rather than measuring extraction quality.
    const spine: Array<readonly [string, string | undefined]> = [
      ["item_kind", "item_identifiable"],
      ["item_condition", undefined],
      ["cleanability", undefined],
      ["renovation_effort", undefined],
      ["size_class", "size_determinable"],
      ["material", "material_identifiable"],
      ["weight_class", undefined]
    ];
    const measured = spine.filter(([, gate]) => gate === undefined || decided(answers[gate]) !== false);
    const evidenceP = measured.length === 0
      ? 0.5
      : measured.reduce((sum, [id]) => sum + (answers[id]?.confidence ?? 0.5), 0) / measured.length;
    const confidence = Math.min(1, Math.max(0, evidenceP * (1 - scamP)));

    const scamNouls: Array<[string, string]> = [
      ["scam_wire_transfer", "wire transfer or gift-card payment request"],
      ["scam_shipping_or_delivery_fee", "shipping or holding fee request"],
    ];
    const scamSignals = scamNouls.filter(([key]) => decided(answers[key]) === true).map(([, label]) => label);
    if (scamP > NOUL_TRUE_THRESHOLD && scamSignals.length === 0) scamSignals.push("scam or commercial posting pattern");

    // Pixel-backed condition wins over the text-only score when the image
    // slice ran — the ablation showed condition is the known text weakness.
    // The override is gated, not blind: the presence noul must affirm an item
    // strongly (a marginal 0.51 read must not overwrite confident text), and
    // the photo condition answer itself must clear the confidence floor.
    const photoPresenceP = bool(raw.imageAnswers?.["photo_item_present"]);
    const photoCondition = photoPresenceP !== undefined && photoPresenceP >= 0.7
      && (raw.imageAnswers?.["photo_item_condition"]?.confidence ?? 1) >= LOW_CONFIDENCE
      ? scoreLevel(raw.imageAnswers?.["photo_item_condition"], CONDITION_LABELS)
      : undefined;
    // The text-side condition score carries the same honesty gate as the
    // photo override — an ungated low-confidence read was §3.2's gap.
    const textCondition = (answers["item_condition"]?.confidence ?? 1) >= LOW_CONFIDENCE
      ? scoreLevel(answers["item_condition"], CONDITION_LABELS)
      : undefined;
    const conditionLevel = photoCondition ?? textCondition;

    // Image-text coherence (TASTE_MATCH_ENGINE §8 queue): the two channels
    // answer canonical category independently — a confident divergence means
    // the description misrepresents the photos (or the photo isn't of the
    // item). Only fires when BOTH sides commit confidently; either side
    // unmeasured/uncertain → no flag, honest.
    const textCanonical = decided(answers["item_identifiable"]) === true && choiceConfident(answers["item_kind"])
      ? pickEnum(answers["item_kind"], ITEM_KIND_OPTIONS as readonly CatalogCanonicalCategory[], "miscellaneous")
      : undefined;
    const photoCanonical = decided(raw.imageAnswers?.["photo_item_present"]) === true && choiceConfident(raw.imageAnswers?.["photo_item_kind"])
      ? pickEnum(raw.imageAnswers?.["photo_item_kind"], ITEM_KIND_OPTIONS as readonly CatalogCanonicalCategory[], "miscellaneous")
      : undefined;
    const imageTextMismatch = textCanonical !== undefined && photoCanonical !== undefined
      && textCanonical !== "miscellaneous" && photoCanonical !== "miscellaneous"
      && textCanonical !== photoCanonical;

    const catalog = emptyTier1CatalogExtraction(itemType);
    // Companion-noul gate: a determinable=false vote reports the honest
    // catch-all without the choice answer ever being consulted
    // (patterns/companion-noul) — the choice only speaks when its gate
    // says the attribute is determinable, then the confidence gate applies.
    const determinable = (key: string): boolean => decided(answers[key]) === true;
    const sizeClass = determinable("size_determinable")
      ? pickEnumHonest(answers["size_class"], CatalogSizeClassSchema.options, "unknown") : "unknown";
    const weightClass = determinable("weight_estimable")
      ? pickEnumHonest(answers["weight_class"], CatalogWeightClassSchema.options, "unknown") : "unknown";
    // Pixel count override (plan step 4.5 — item-axis questions get the
    // pixels): photos settle one-item-vs-pile better than text. The count
    // answers only when its determinability gate passes AND the pick is
    // confident; "none" falls through to the text side — the presence gate
    // already owns the no-item-in-frame case.
    const photoCount = decided(raw.imageAnswers?.["photo_count_determinable"]) === true
      ? pickEnumHonest(raw.imageAnswers?.["photo_item_count"], PHOTO_ITEM_COUNT_OPTIONS, "none")
      : undefined;
    catalog.physical = {
      sizeClass,
      dimensionsCm: null, // code-verified facts own dimensions — merge prefers them
      material: determinable("material_identifiable")
        ? pickEnumHonest(answers["material"], CatalogMaterialSchema.options, "unknown") : "unknown",
      quantityShape: photoCount === "one" ? "single_item"
        : photoCount === "several" ? "lot"
          : determinable("quantity_determinable")
            ? pickEnumHonest(answers["quantity_shape"], CatalogQuantityShapeSchema.options, "unknown") : "unknown"
    };
    catalog.logistics = {
      // Derived from the measured axes (see the question block) — stated
      // crew still wins through preferEvidence's deterministic regex.
      carryCrew: deriveCarryCrew(weightClass, sizeClass),
      weightClass
    };
    catalog.friction = {
      cleanability: scoreEnumHonest(answers["cleanability"], CLEANABILITY_LABELS, CLEANABILITY_LEVELS),
      renovationEffort: scoreEnumHonest(answers["renovation_effort"], RENOVATION_LABELS, RENOVATION_LEVELS)
    };

    // Layer-A taste spine — measured dims land free-form under tasteSpine
    // (draft vocabulary, §3): the companion determinable noul gates each
    // choice and the pick must clear the top-probability floor. An
    // undeterminable or coin-flip dim stays absent, never a confident
    // "unknown". take_all lands only on a true vote — it flags a real
    // friction term, absence means unstated, not false.
    const tasteSpine: Record<string, string> = {};
    for (const dim of TASTE_SPINE_DIMS) {
      if (decided(answers[`${dim}_determinable`]) === true && choiceConfident(answers[dim])) {
        const picked = choiceValue(answers[dim]);
        if (picked) tasteSpine[dim] = picked;
      }
    }
    if (decided(answers["take_all_required"]) === true) tasteSpine["take_all_required"] = "true";

    const refusedFields = raw.refusedQuestions;
    const refusedNote = refusedFields?.length
      ? `refused ${refusedFields.slice(0, 8).join(",")}${refusedFields.length > 8 ? `+${refusedFields.length - 8}` : ""}`
      : undefined;
    const noted = [
      `evidence ${evidenceP.toFixed(2)}`,
      `scam ${scamP.toFixed(2)}`,
      `condition ${conditionLevel ?? "?"}/4`,
      `kind ${itemType}`,
      ...(refusedNote ? [refusedNote] : []),
      ...(imageTextMismatch ? [`image/text mismatch ${textCanonical}↔${photoCanonical}`] : [])
    ].join(" · ");

    return {
      conditionGrade: conditionLevel === undefined ? "unknown" : (CONDITION_LEVEL_TO_GRADE[conditionLevel] ?? "unknown"),
      confidence,
      evidenceSufficient: evidenceP >= 0.5,
      injectionAttempt: false, // code-owned: regex + delimiters, never asked of Jev
      offersLiveAnimal: decided(answers["offers_live_animal"]) ?? false,
      paymentRequired: decided(answers["requires_payment"]) ?? false,
      exchangeKind: (() => {
        const fired = decided(answers["requires_payment"]);
        if (fired === false) return "free";
        if (fired !== true) return undefined;
        const answer = answers["exchange_kind"];
        const picked = choiceConfident(answer) ? choiceValue(answer) : undefined;
        return picked === "payment" || picked === "barter" || picked === "either" ? picked : undefined;
      })(),
      ...(refusedFields?.length ? { refusedFields } : {}),
      ...(imageTextMismatch ? { imageTextMismatch } : {}),
      ...(Object.keys(tasteSpine).length > 0 ? { tasteSpine } : {}),
      scamSignals,
      // Hazard and junk nouls removed (2026-12-10) — uninformative at ~0.04
      // on clean listings. The contract fields stay: they are the concern
      // gate's input vocabulary (model_flags_concern consumes them, the
      // corpus exercises that path); this battery emits none.
      hazardSignals: [],
      junkSignals: [],
      catalog,
      notes: `jev battery: ${noted}`
    };
  }

  private usage(started: number, usage: { inputTokens?: number | undefined; outputTokens?: number | undefined }): Tier1BatteryUsage {
    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    return {
      inputTokens,
      outputTokens,
      latencyMs: Math.max(0, this.now() - started),
      costMicros: estimateCostMicros(this.model, inputTokens, outputTokens),
      model: this.model
    };
  }
}
