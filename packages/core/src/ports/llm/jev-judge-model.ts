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
import { MODEL_ROLES, gatewayGenerationId, gatewayInlineCostMicros, gatewayRoleTags } from "../../models.js";

export const JEV_JUDGE_MODEL = MODEL_ROLES.jevBattery.model;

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

/** Undisclosed-wear floor: text-minus-photo condition gap that counts as the
 * seller underselling the damage. E[score] jitter runs ~±0.3, so the floor
 * sits above noise but below a full grade level. */
const WEAR_GAP_FLOOR = 0.75;

/** Runner-up canonical-category mass that earns a secondaryKinds slot —
 * below this the argmax distribution is just noise (a 0.06 appliance tail on
 * a seating pick carries no retrieval value). */
const SECONDARY_KIND_FLOOR = 0.2;

/** Dependency-class floor: a utility_dependent noul below 0.7 is a "maybe
 * needs a parent object" — consumers demote in the band but the class label
 * only lands on the confident side (TypeSafe 0.7/0.3 noul banding). */
const DEPENDENCY_CLASS_FLOOR = 0.7;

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
  "material_identifiable",
  "size_class", "material", "quantity_shape", "weight_class",
  "cleanability", "cosmetic_effort", "is_mechanical_or_powered",
  // Layer-A taste spine — the surviving visual dims. aesthetic_style,
  // craft_tier, color_palette, surface_finish, silhouette, disassembles and
  // photo_quality were dropped (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §1):
  // 32.2% of ALL battery flags across the 411-listing live audit for zero
  // verdict consumers, with craft_tier/aesthetic_style modal-collapsed —
  // the Batch Vision-LLM Taste Curator owns the entire desire layer now.
  "room_context",
  "fragility",
  "setup_hidden_cost",
  // Outdoor placement + audience nouls read the pixels when photos exist;
  // text is their fallback channel ('sitting on the curb', 'kids bike').
  "item_outdoors",
  "audience_infant_child", "audience_collector", "audience_professional",
  "audience_senior", "audience_teen", "audience_pet",
  // Ownership-dependency nouls — a photo of hearth tools or a filter
  // cartridge settles the parent-object question faster than text.
  "utility_dependent", "consumable_supply"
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
const noul = (instructions: NonNullable<Experimental_DecisionQuestion["instructions"]>, criteria?: NoulCriteria): Experimental_DecisionQuestion => ({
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
  materials: "Raw supplies rather than finished goods — children: moving_boxes, lumber, soil, scrap, fixtures.",
  plants_garden: "Living plants and propagation stock — children: houseplant (potted indoor plants, succulents), outdoor_plant (garden/landscape plants, shrubs, trees, starts), seeds_cuttings (seeds, bulbs, cuttings), other. Not garden tools/equipment (outdoor) or food."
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
  garden: "Garden supplies and equipment — planters, pots, hoses, soil tools. Living plants themselves belong to plants_garden.",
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
  houseplant: "Potted indoor plants — succulents, monstera, snake plants, cuttings in pots.",
  outdoor_plant: "Garden or landscape plants — shrubs, trees, seedlings and starts for the yard.",
  seeds_cuttings: "Propagation material — seeds, bulbs, cuttings, plant starts.",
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
  // Stated-fact noul (JEV 2026-12-12 corpus edge case): the "Free. Free"
  // expired-pantry box — text read "past the expiration date" and the only
  // channel that could know it was text (sealed packaging looks identical
  // expired). Emits into junkSignals → concern gate holds, never a silent
  // veto: 'expired' phrasing false-fires on documents ("warranty expired"),
  // so hold-for-review is the right consequence.
  past_usable_life: noul("The listing states the offered goods are expired, spoiled, dead, or otherwise past their usable life.", {
    true: "An explicit end-of-life statement about the goods themselves — 'past the expiration date', 'expired', 'spoiled', 'moldy', 'dead plants', 'dried up', 'no longer good'.",
    false: "Goods described as fresh or usable, or silence on usable life. 'Expired' in a document sense does not count — an expired warranty, coupon, or license says nothing about the item."
  }),
  requires_payment: noul({
    question: "Does the listing require the taker to give something in exchange for the item — money, goods, or services?",
    inspect: "the wrapped listing title and description",
    focus: "Stated exchange demands only — optional tips or taker-arranged third-party costs do not count."
  }, {
    true: "Any stated exchange demand: a price, dollar amount, 'or cash', rehoming/adoption fee, deposit, 'fee applies', pickup fee payable to the poster, a must-purchase condition — or a trade/barter demand ('for motorcycle trade', 'trade for tools', 'trade only').",
    false: "Genuinely free, or only optional/incidental language — 'tips appreciated', 'gas money if you can', taker-arranged third-party costs (your own movers, rental truck)."
  }),
  // `exchange_kind` removed (2026-12-12): asked unconditionally but consumed
  // only when requires_payment fired — a waste question on ~99% of listings.
  // mapAnswers falls back cleanly (paymentRequired=false→"free", fired→
  // exchangeKind undefined). The real shape is a scoped ask gated on
  // requires_payment in runRawBattery — beam-descent machinery.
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
  // cleanability criteria sharpened (SERENDIPITY v2 A/B, 24-listing live
  // corpus): the sealed non-porous casing anchor cut flags 14 → 9 (−36%) —
  // electronics/tools/metal were wobbling between levels because "how to
  // sanitize" is awkward for a drill or a TV. Level 3 owns them decisively.
  cleanability: {
    type: "score",
    instructions: "How hard is this item's outer surface to clean or sanitize before use? Judge the surface the user actually handles. Sealed non-porous casings (electronics, tools, metal, plastic, glass, sealed wood, wipeable covers) are ALWAYS level 3 (wipe or dishwasher).",
    criteria: [
      "hard to sanitize — porous absorbent material with no removable washable cover: bare foam, mattresses, pillows, upholstered fabric, cardboard/paper, unfinished raw wood, living soil/plants, or visibly heavily soiled",
      "spot or steam clean — fixed upholstery, rugs, padded surfaces, leather/faux-leather seating you treat in place",
      "machine washable — removable fabric covers, slipcovers, linens, clothing",
      "wipe or dishwasher — non-porous exterior: metal, glass, ceramic, sealed wood, hard plastic, electronics casings, power tools, wipeable/waterproof covers (2-minute wipe)"
    ]
  } satisfies Experimental_DecisionQuestion,
  // `renovation_effort` removed (2026-12-12, JEV audit G1): one scalar
  // conflated two orthogonal axes — cosmetic work (photo-measurable) and
  // functional repair (mostly text-stated). Pristine-but-dead and
  // torn-but-working couldn't both score honestly. Decomposed into the
  // functional-status noul set + `cosmetic_effort`; `catalog.friction.
  // renovationEffort` is now composed from the axes in mapAnswers.
  is_mechanical_or_powered: noul("The item's function depends on moving or powered parts whose failure would not be obvious from a quick look — motors, engines, gears, pumps, electronics, heating elements, plugged or battery devices.", {
    true: "The item is or contains a mechanism that can fail while looking fine — appliance, vehicle, power tool, electronics, motorized furniture, geared bike, fuel engine.",
    false: "A passive object — furniture, cookware, textiles, decor, materials, a plain mattress. Shelves and hinges are not 'functional parts' for this purpose."
  }),
  works_stated: noul("The listing states that the item works or functions.", {
    true: "An explicit function claim — 'works great', 'tested', 'turns on', 'plays well', 'still runs', 'functional'. A claim about the item's PRIMARY purpose counts.",
    false: "No function claim — silence, or only cosmetic/feature descriptions ('includes remote', 'worn', 'has buttons'). Listing features is NOT claiming they work."
  }),
  broken_stated: noul("The listing states or implies the item does NOT work or needs functional repair.", {
    true: "Explicit dysfunction — 'as-is', 'for parts', 'doesn't turn on', 'needs repair/new motor/battery/hard drive', 'won't start', 'untested and suspect'. Missing parts required for function count.",
    false: "No dysfunction stated — works claims, silence, or purely cosmetic defects ('scratched', 'needs reupholstering', 'needs a tune'). Cosmetic work is NOT functional repair."
  }),
  partially_working_stated: noul("The listing states the item works in some ways but not others — or works only intermittently.", {
    true: "Mixed or intermittent function — 'occasionally won't turn on', 'massage works but heat doesn't', 'mechanically fine but console dead', 'works but the light is out', 'worked last time, untested now'.",
    false: "Uniform function or dysfunction, or nothing stated. Pure cosmetic defects are not partial function."
  }),
  cosmetic_effort: {
    type: "score",
    instructions: "How much COSMETIC work does this item need to look presentable — cleaning, refinishing, surface repair? Judge visible surface state only, never function.",
    criteria: [
      "none — looks clean and presentable as-is",
      "light — dusting, wipe-down, or a quick wash",
      "moderate — stains to treat, touch-up paint, a steam clean, minor scuffs to buff",
      "heavy — refinishing, reupholstery, peeling/flaking surfaces, deep staining or rust",
      "cosmetic-only salvage — surface too far gone to restore; useful only if appearance doesn't matter"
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
  // `size_determinable` / `quantity_determinable` / `weight_estimable` removed
  // (2026-12-12, JEV audit §6): intrinsic-meta nouls — "can size be judged?"
  // isn't a findable fact, the model coin-flips it, and a false vote was
  // gating real dims off. An absent gate is open in mapAnswers; the
  // confidence gate on the choice itself still suppresses coin-flip picks.
  material_identifiable: noul("The item's primary material is stated or can be reasonably inferred from the item type and description."),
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
 * from a single item. photo_retail_capture is the provenance check — a true
 * vote suppresses the pixel condition override so a catalog screenshot
 * can't read "like_new".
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
  // `photo_count_determinable` removed (2026-12-12): photo count is a literal
  // listing-state field — the meta-noul paid a model call to guess what
  // code already knew; photo_item_count carries the item-vs-pile read itself.
  photo_item_count: choice(PHOTO_ITEM_COUNT_OPTIONS, "Across the listing photos, how many distinct items appear to be the offered goods?", {
    none: "No identifiable offered item.",
    one: "A single offered item.",
    several: "A curb pile / lot / multiple distinct offered items."
  }),
  // photo_quality removed (SERENDIPITY v2 §1 harness catch): 45.5% flagged
  // across the 411-listing audit — a legible/clear coin flip — with zero
  // verdict or honesty-gate consumers (grep-verified). The Tier-1.5 Taste
  // Curator's photoClarity repopulates attrs.photoQuality downstream.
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
  } satisfies Experimental_DecisionQuestion,
  // Photo provenance (live eval 2026-12-15, 18-listing corpus): retail
  // screenshots and catalog stock images are common on "brand new" posts —
  // the giver never unboxed it, so the listing photo is the only one they
  // have. Separation was decisive (positives ≥0.67, negatives ≤0.10). The
  // probability lands on evidence.photoRetailCapture for consumers; a true
  // vote also suppresses the pixel condition override in mapAnswers — a
  // catalog image's 3.5/4 is not the item's condition.
  photo_retail_capture: noul("The listing photos are a retail or marketplace screenshot / catalog stock image rather than a photo the poster took of the actual item in their possession.", {
    true: "E-commerce capture markers: a product-listing title bar, price strip, or description text baked into the image; app UI chrome (hearts, cart or share icons, navigation bars); a seamless white or studio backdrop with professional staging; a watermark or retailer logo. Screenshot borders and text overlays count even when the product itself looks real.",
    false: "A photo of the real item in a lived environment — home interior, garage, curb, yard, sidewalk — even if well-lit, staged, or high quality. An amateur photo of an unopened retail box is still false: the box is physically present."
  })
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
  needs_part_or_consumable: "A required part is VISIBLY missing or the listing STATES one is needed — 'no charger', 'needs a mattress', 'missing the remote'. Not hypothetical: ordinary wear or 'might need cleaning' is plug_and_play."
};

/** Stated-fact nouls → the fulfillment attr values they compose into.
 * Per-option parallel nouls replaced the single Choices (JEV audit §7): each
 * noul is a findable evidence claim, decisive where the multi-option choice
 * wobbled. mapAnswers argmaxes P(true)≥0.5; all-low = the facet stays absent. */
const HANDOFF_NOUL_TO_SETTING = {
  handoff_curb_fcfs: "curb_fcfs",
  handoff_porch_held: "porch_held_contactless",
  handoff_driveway_garage: "driveway_or_garage",
  handoff_inside_entry: "inside_home_entry",
  handoff_public_meetup: "public_meetup"
} as const;
const ENV_NOUL_TO_EXPOSURE = {
  env_pets_evident: "pets_present",
  env_smoke_or_odor: "smoke_or_odor",
  env_outdoor_damp_stored: "outdoor_or_damp_stored",
  env_clean_stated: "pet_smoke_free_stated"
} as const;

/** Audience nouls → the catalog-facet keys they compose into
 * (battery.audience.* — searchable "for-use-by" facets; only true-votes
 * land, all-low = adult/general). */
const AUDIENCE_NOUL_TO_FACET = {
  audience_infant_child: "infantChild",
  audience_collector: "collector",
  audience_professional: "professional",
  audience_senior: "senior",
  audience_teen: "teen",
  audience_pet: "pet"
} as const;


export const TIER1_JEV_TASTE_QUESTIONS = {
  // ---- visual dims (image-delegated via IMAGE_DELEGATED_SPINE_KEYS) ----
  // The 9 `*_determinable` companion nouls were removed (2026-12-12, JEV
  // audit §6): intrinsic dims always HAVE a value, so "can style be
  // determined?" is irreducibly confusing — the nouls dead-zoned and a false
  // vote gated the real dim off. An absent gate is open in mapAnswers; the
  // confidence floor on the pick itself still suppresses coin-flips.
  // aesthetic_style / craft_tier / color_palette / surface_finish /
  // silhouette / disassembles(choice) removed (SERENDIPITY_DESIRE_PIPELINE_
  // PLAN_V2 §1-2, empirically validated): 32.2% of all battery flags across
  // the 411-listing audit, modal-collapsed distributions (craft_tier 66%
  // everyday_decent; aesthetic_style 73% utilitarian/modern), zero verdict
  // consumers. The Batch Vision-LLM Taste Curator owns the entire desire
  // layer — JEV keeps only the rock-solid Tier-B dims below.
  room_context: choice(ROOM_CONTEXT_OPTIONS, "Which room or context does the offered item most naturally belong in?", ROOM_CONTEXT_DESCRIPTIONS),
  fragility: choice(FRAGILITY_OPTIONS, "How fragile is the offered item?", FRAGILITY_DESCRIPTIONS),
  setup_hidden_cost: choice(SETUP_COST_OPTIONS, "What setup work or hidden cost does the offered item carry? Judge only positive evidence — a part visibly missing or stated needed, not hypothetical wear.", SETUP_COST_DESCRIPTIONS),
  // disassembles_stated replaces the disassembles Choice (29.7% flagged at
  // N=411 — one photo can't reveal bolt-vs-glue). Stated-fact nouls are
  // findable evidence claims: proven 8 → 0 flags on the live A/B corpus.
  disassembles_stated: noul("The listing explicitly states that the item is already disassembled or easily comes apart for transport.", {
    true: "Text explicitly states disassembly or breakdown — 'already disassembled', 'legs come off', 'breaks down easily', 'in pieces for transport', 'folds flat'.",
    false: "No disassembly or folding statement in the listing text — silence is false."
  }),
  // stated_deadline_urgent: the feed-urgency signal (curb radar / expiring
  // finds) — proven 0/24 flags on the live corpus.
  stated_deadline_urgent: noul("The listing states an explicit near-term deadline or urgent removal window — must go today, tonight, by a specific hour, tomorrow, or before trash/moving pickup.", {
    true: "An explicit tight deadline is stated — 'must go today', 'by 5pm', 'moving tomorrow', 'going to the dump tonight', 'pickup today only', 'this weekend only'.",
    false: "No stated deadline, or vague urgency without a time bound — 'first come first served', 'free', 'come get it', 'ASAP' without a concrete window."
  }),
  // ---- outdoor placement + audience (image-delegated — pixels first,
  // text fallback: 'sitting on the curb', 'kids bike') ----
  item_outdoors: noul("The item is sitting outdoors — on a curb, sidewalk, driveway, lawn, porch, or otherwise exposed to weather. Corroborates curb_fcfs handoff and outdoor/damp exposure.", {
    true: "Visible outdoor setting — pavement, curb edge, grass, sky, driveway, porch; or the text says it's outside.",
    false: "Indoor setting — walls, flooring, furniture context, staged interior; or a background too indistinct to call."
  }),
  // Audience = who the item is FOR (a searchable facet, not a match to the
  // searcher's demographics — anyone can look for senior or kids' gear).
  // Parallel nouls: audience isn't exclusive, and "adult/general" needs no
  // noul — all-low IS the default.
  audience_infant_child: noul("The item is designed for babies or young children (roughly 0–10) — nursery gear, kids' furniture, children's toys, child-size items.", {
    true: "Built for a child — crib, pack-n-play, high chair, kids' bike, children's books/toys, toddler sizing.",
    false: "Adult or all-ages item — adult furniture, cookware, tools, decor. Size context matters: a small shelf is not automatically a kids' shelf."
  }),
  audience_collector: noul("The item is pitched or built as an adult collectible or hobby piece — memorabilia, display-grade objects, serious-enthusiast gear, vintage kept-as-collectible.", {
    true: "Collector/hobby framing — bobbleheads and memorabilia as display pieces, AFOL-grade sets, display cases, 'collector's item', 'vintage piece'.",
    false: "Everyday functional item or child's toy — mass cookware, worn furniture, generic toys. Do not call ordinary old things 'collectible'."
  }),
  audience_professional: noul("The item is trade- or professional-grade equipment — built for someone who uses it for work, not consumer DIY or home use.", {
    true: "Contractor/industrial grade — pro power tools, commercial kitchen equipment, trade-specific gear, salon/medical/office professional equipment.",
    false: "Consumer/home grade — household tools, home appliances, office supplies. Good quality is not professional use."
  }),
  audience_senior: noul("The item is designed for elderly users or accessibility needs — mobility aids, safety/adaptive equipment, senior-specific design.", {
    true: "Mobility or accessibility gear — walker, cane, shower chair, grab bars, raised toilet seat, hospital bed, easy-grip/large-button adaptive items.",
    false: "General adult item — ordinary furniture or equipment a senior could use but that wasn't designed for accessibility."
  }),
  audience_teen: noul("The item is visibly oriented to teens (roughly 11–18) — youth sizing, teen-culture design, gaming/band/anime gear, skate culture, dorm-room items.", {
    true: "Clearly teen/youth-oriented — skateboard, gaming chair, band or anime merch, youth sports gear, 'gamer' or teen-branded items.",
    false: "Adult-grade, child-grade, or ambiguous — when teen-vs-adult is genuinely unclear, answer false (precision over recall)."
  }),
  audience_pet: noul("The item is designed for an animal — pet furniture, crates, tanks, toys, feeding or habitat equipment.", {
    true: "Animal-purpose item — dog crate, cat tree, aquarium, bird cage, pet carrier, litter/feeding station.",
    false: "Human-purpose item — even if a pet could incidentally use it."
  }),
  // ---- stated dims (text-side — the giver's words, not the pixels) ----
  // The handoff/environment Choices + their determinable gates were replaced
  // by per-option parallel nouls (JEV audit §7): each noul is a findable
  // evidence claim, decisive where the choice dead-zoned; mapAnswers argmaxes
  // P(true)≥0.5 into the fulfillment attrs, all-low = facet honestly absent.
  handoff_curb_fcfs: noul("The item is left on a curb/driveway for first-come-first-served pickup — no coordination, whoever gets there first.", {
    true: "'On the curb now', 'first come first serve', 'no holds' — a stated FCFS drop.",
    false: "Any stated arrangement, or silent — 'free'/'come and get it' alone is not a stated FCFS drop."
  }),
  handoff_porch_held: noul("The item is held on a porch/doorstep — claimed by arrangement but no indoor contact.", {
    true: "'Porch pickup', 'will leave it on the porch', 'pickup on doorstep' — a stated held-porch arrangement.",
    false: "No porch/doorstep arrangement stated."
  }),
  handoff_driveway_garage: noul("The pickup happens at the giver's driveway or garage — outdoor private property handoff.", {
    true: "'In the driveway', 'come to the garage', 'bring a truck to my garage' — a stated driveway/garage handoff.",
    false: "No driveway/garage arrangement stated."
  }),
  handoff_inside_entry: noul("The taker must enter the giver's home — upstairs apartment, inside pickup.", {
    true: "'Second floor apartment', 'pickup inside', 'you'll need to come in' — a stated indoor-entry handoff.",
    false: "No indoor-entry requirement stated."
  }),
  handoff_public_meetup: noul("The handoff happens at a public spot — parking lot, café, station.", {
    true: "'Meet at', 'can meet downtown', 'public meetup' — a stated public-location arrangement.",
    false: "No public-meetup arrangement stated — never the default guess."
  }),
  env_pets_evident: noul("The listing states or evidences pets in the item's home — 'from a home with cats', pet hair visible in photos, pet context.", {
    true: "Pets are stated or plainly evident — 'from a home with cats', 'dog house', visible pet hair.",
    false: "No pet mention or evidence — including explicitly pet-free statements."
  }),
  env_smoke_or_odor: noul("The listing states or evidences smoking, odor, mildew, or mustiness in the item's home.", {
    true: "Stated or evident — 'smoker's home', 'smells musty', 'been in a damp basement'.",
    false: "No smoke/odor mention or evidence — including explicitly smoke-free statements."
  }),
  env_outdoor_damp_stored: noul("The item has been stored outdoors or in damp conditions — curb-weathered, garage, damp basement, shed.", {
    true: "Stated or plainly evidenced outdoor/damp storage — 'been in the garage for years', 'sitting on the curb for days', visibly weathered outdoors.",
    false: "Indoor-kept or silent — do NOT infer exposure from the fact that it's free or curbside."
  }),
  env_clean_stated: noul("The listing explicitly states a clean-home positive — pet-free and/or smoke-free.", {
    true: "Text says 'smoke-free home', 'pet-free household', 'no pets no smoking' — a stated positive.",
    false: "No such statement — silence is not a stated positive."
  }),
  pitched_as_gift: noul("The listing text pitches the item as a gift or occasion purchase — 'great gift', 'unwanted present', 'perfect for a dorm/wedding/nursery', 'stocking stuffer'.", {
    true: "Stated gift/occasion framing — 'would make a great gift', 'unwanted gift', 'never opened', 'perfect for Christmas'.",
    false: "No gift/occasion pitch in the text — the item merely COULD be a gift; that is not a stated pitch."
  }),
  take_all_required: noul("The listing requires the taker to take the ENTIRE lot or pile — the poster will not separate items.", {
    true: "'Must take all', 'everything must go together', 'won't separate', 'take the whole pile'.",
    false: "Single item, or the poster offers to separate — 'take what you want'."
  }),
  // ---- ownership-dependency gate (SERENDIPITY feed plan §5 item 6) ----
  // The only prerequisite class no field covered: objects the recipient must
  // ALREADY OWN (fireplace for hearth tools, the device for its remote).
  // Space/vehicle/muscle prerequisites stay with the logistics attrs
  // (sizeClass, weightClass, apartmentFootprint, roomContext) and setup
  // frictions stay with setup_hidden_cost — this noul owns parent-object
  // dependency only. Parallel nouls not a Choice: accessory and consumable
  // co-true by design (a consumable IS dependent). Raw probabilities persist
  // in the verdict's `dependency` namespace — the 0.7/0.3 veto band is a
  // consumer-side truth table, not a write-time threshold.
  utility_dependent: noul("Using or enjoying this item requires the recipient to already own a specific object it serves or belongs to.", {
    true: "The item is an accessory, attachment, part, or companion for a specific object or fixture the taker must already have — hearth tools need a fireplace, a remote needs its device, attachments/parts fit a named appliance or vehicle, a case is sized for a specific product.",
    false: "Usable or enjoyable on its own. Generic near-universal companions are not dependencies — a mattress for a bed frame, batteries, wall space. Assembly, cleaning, and transport effort are also not ownership dependencies."
  }),
  consumable_supply: noul("The item is a consumable supply or replaceable part that gets used up or swapped out in service of a specific parent object.", {
    true: "Consumed or routinely replaced by a parent device or object — vacuum bags, water/air filters, printer ink or typewriter ribbons, replacement blades, pads, hoses, or parts for a named device, fuel or gas canisters for an appliance.",
    false: "A durable good — tools, furniture, electronics, decor. Lasting accessories (cases, covers, stands, mounts) are not consumables."
  })
} satisfies Record<string, Experimental_DecisionQuestion>;

/** Taste dims: question key → tasteSpine attr name. An undeterminable or
 * coin-flip dim stays absent, never "unknown" — the pick's own confidence
 * floor is the only gate left after the determinable nouls were dropped.
 * handoff/environment are fulfillment facets composed from their nouls
 * (HANDOFF_NOUL_TO_SETTING / ENV_NOUL_TO_EXPOSURE), NOT taste dims. */
const TASTE_SPINE_DIMS = [
  "room_context", "fragility", "setup_hidden_cost"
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
const COSMETIC_LABELS = ["none", "light", "moderate", "heavy", "cosmetic-only salvage"] as const;
const COSMETIC_LEVELS = ["none", "light", "moderate", "heavy", "salvage"] as const;
/** Cosmetic level → legacy renovation vocabulary. Cosmetic effort is the
 * floor of known work — functional uncertainty stays in `functionalStatus`
 * (`not_specified`), it is not collapsed into this scalar. */
const COSMETIC_TO_RENOVATION: Record<string, (typeof RENOVATION_LEVELS)[number]> = {
  none: "zero_work", light: "light_prep", moderate: "cosmetic_refresh",
  heavy: "heavy_restoration_or_salvage", salvage: "heavy_restoration_or_salvage"
};
/** Functional-status composition: argmax noul wins; a second state >0.5
 * within this margin of the winner resolves to `partial` — conflicting
 * stated claims are the "seller hedged" reading (JEV audit §5 Test A). */
const FUNCTIONAL_MARGIN = 0.3;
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
    // variants.drop applies to the image-axis battery too — the eval harness
    // catch (SERENDIPITY v2 §1): photo_quality survived every trim A/B
    // because the drop list only filtered the composed text-side set.
    const baseImageQuestions = variants?.drop?.length
      ? Object.fromEntries(Object.entries(TIER1_JEV_IMAGE_QUESTIONS as Record<string, Experimental_DecisionQuestion>).filter(([key]) => !variants.drop!.includes(key)))
      : (TIER1_JEV_IMAGE_QUESTIONS as Record<string, Experimental_DecisionQuestion>);
    const imageQuestions = hasImages
      ? { ...baseImageQuestions, ...spineForImage }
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
    const usage = { inputTokens: first.inputTokens, outputTokens: first.outputTokens, generationIds: [...first.generationIds], costMicros: first.costMicros };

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
        usage.costMicros += outcome.costMicros;
        usage.generationIds.push(...outcome.generationIds);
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
            usage.costMicros += fallback.costMicros;
            usage.generationIds.push(...fallback.generationIds);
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
        usage.costMicros += second.costMicros;
        usage.generationIds.push(...second.generationIds);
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
  }): Promise<{ answers: Record<string, JevAnswer>; refusedQuestions: string[]; inputTokens: number; outputTokens: number; generationIds: string[]; costMicros: number }> {
    const pending = { ...params.questions };
    const asked = Object.keys(pending).length;
    const refusedQuestions: string[] = [];
    const answers: Record<string, JevAnswer> = {};
    const generationIds: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let costMicros = 0;
    let lastRefusal: Experimental_DecisionRefusalError | undefined;
    for (let attempt = 0; attempt < MAX_REFUSAL_ROUNDS && Object.keys(pending).length > 0; attempt++) {
      try {
        const result = await this.decide({
          model: this.model as never,
          state: params.state as never,
          questions: pending as never,
          providerOptions: gatewayRoleTags("jevBattery"),
          ...(params.headers ? { headers: params.headers } : {})
        } as never);
        inputTokens += result.usage?.inputTokens ?? 0;
        outputTokens += result.usage?.outputTokens ?? 0;
        // Gateway's metered cost is the truth; static estimate is the fallback.
        costMicros += gatewayInlineCostMicros(result) ?? estimateCostMicros(this.model, result.usage?.inputTokens ?? 0, result.usage?.outputTokens ?? 0);
        const generationId = gatewayGenerationId(result);
        if (generationId) generationIds.push(generationId);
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
    return { answers, refusedQuestions, inputTokens, outputTokens, generationIds, costMicros };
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
  }): Promise<{ verifications: ClaimVerification[]; inputTokens: number; outputTokens: number; generationIds: string[]; costMicros: number }> {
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
    return { verifications, inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens, generationIds: outcome.generationIds, costMicros: outcome.costMicros };
  }

  /** Requirement-tag verification (feed plan 21 §5 item 6): the Curator's
   * emitted requiresContext names are unverified drafts — one noul per name
   * over the same image+text state decides whether the listing genuinely
   * needs that companion object. Verified tags land as {tag: probability} on
   * attrs.requires; refused tags never reach matching. */
  async verifyRequirementTags(input: {
    title: string;
    description: string;
    listingState?: Record<string, unknown>;
    modelImages?: { bytes: Uint8Array; mediaType: string }[];
    tags: string[];
  }): Promise<{ requires: Record<string, number>; refused: string[]; inputTokens: number; outputTokens: number; generationIds: string[]; costMicros: number }> {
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
    input.tags.forEach((tag, index) => {
      questions[`req_${index}`] = noul(
        `Using this item as normally intended genuinely requires owning or having regular access to: "${tag.replaceAll("_", " ")}". Judge the object itself — not effort or logistics (transport, tools, strength are not requirements).`,
        { true: "The item is only useful or meaningful with this companion (e.g. pottery supplies need a kiln; a mantel needs a fireplace).", false: "The item is usable on its own, or the named thing is effort/logistics rather than a companion object." }
      );
    });
    const outcome = await this.decideWithRefusalRecovery({
      state,
      questions,
      ...(input.modelImages?.length ? { headers: { "TypeSafe-Danger-Zone-Images": "true" } } : {})
    });
    const requires: Record<string, number> = {};
    const refused: string[] = [];
    input.tags.forEach((tag, index) => {
      const answer = outcome.answers[`req_${index}`];
      if (answer?.type === "refusal") { refused.push(tag); return; }
      if (answer?.type === "boolean") requires[tag] = answer.probability;
    });
    return { requires, refused, inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens, generationIds: outcome.generationIds, costMicros: outcome.costMicros };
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
      ["cosmetic_effort", undefined],
      ["size_class", "size_determinable"],
      ["material", "material_identifiable"],
      ["weight_class", undefined]
    ];
    const measured = spine.filter(([, gate]) => gate === undefined || decided(answers[gate]) !== false);
    const evidenceP = measured.length === 0
      ? 0.5
      : measured.reduce((sum, [id]) => sum + (answers[id]?.confidence ?? 0.5), 0) / measured.length;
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
    // A retail-capture vote suppresses the override entirely — a catalog or
    // marketplace screenshot's condition read is measuring staged product
    // photography, not the item, so text carries the grade instead.
    const retailCaptureP = bool(raw.imageAnswers?.["photo_retail_capture"]);
    const retailCapture = decided(raw.imageAnswers?.["photo_retail_capture"]) === true;
    const photoPresenceP = bool(raw.imageAnswers?.["photo_item_present"]);
    const photoCondition = photoPresenceP !== undefined && photoPresenceP >= 0.7
      && (raw.imageAnswers?.["photo_item_condition"]?.confidence ?? 1) >= LOW_CONFIDENCE
      && !retailCapture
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

    // Undisclosed-wear divergence (JEV audit G4): both channels measured
    // condition — when photos read meaningfully worse than the text, the ad
    // undersells the damage. Free derivation from already-measured axes.
    const wearUndisclosed = photoCondition !== undefined && textCondition !== undefined
      && textCondition - photoCondition >= WEAR_GAP_FLOOR;

    // Secondary-kind harvest (JEV audit G5): the kind answer carries a full
    // distribution — runner-up branches above the floor are retrieval value
    // the argmax would discard. Photo channel wins when present (same
    // precedence as photoCanonical); absent distribution = nothing emitted.
    const kindDist = photoCanonical !== undefined ? raw.imageAnswers?.["photo_item_kind"] : answers["item_kind"];
    const secondaryKinds = kindDist?.type === "choice" && kindDist.probabilities !== undefined
      ? Object.entries(kindDist.probabilities)
        .filter(([k, p]) => p >= SECONDARY_KIND_FLOOR && k !== kindDist.choice && (ITEM_KIND_OPTIONS as readonly string[]).includes(k))
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k)
      : [];

    const catalog = emptyTier1CatalogExtraction(itemType);
    // Companion-noul gate: an absent noul leaves the gate OPEN — the
    // intrinsic determinable nouls were dropped in the 2026-12 battery trim
    // (JEV audit §6). A determinable=false vote (or a refusal, where
    // decided() returns undefined) still reports the honest catch-all
    // without the choice answer ever being consulted (patterns/companion-
    // noul) — then the confidence gate applies.
    const determinable = (key: string): boolean => answers[key] === undefined || decided(answers[key]) === true;
    const sizeClass = determinable("size_determinable")
      ? pickEnumHonest(answers["size_class"], CatalogSizeClassSchema.options, "unknown") : "unknown";
    const weightClass = determinable("weight_estimable")
      ? pickEnumHonest(answers["weight_class"], CatalogWeightClassSchema.options, "unknown") : "unknown";
    // Pixel count override (plan step 4.5 — item-axis questions get the
    // pixels): photos settle one-item-vs-pile better than text. The count
    // answers only when its determinability gate passes AND the pick is
    // confident; "none" falls through to the text side — the presence gate
    // already owns the no-item-in-frame case.
    const photoCount = (raw.imageAnswers?.["photo_count_determinable"] === undefined || decided(raw.imageAnswers?.["photo_count_determinable"]) === true)
      ? pickEnumHonest(raw.imageAnswers?.["photo_item_count"], PHOTO_ITEM_COUNT_OPTIONS, "none")
      : undefined;
    catalog.physical = {
      sizeClass,
      dimensionsCm: null, // code-verified facts own dimensions — merge prefers them
      material: determinable("material_identifiable")
        ? pickEnumHonest(answers["material"], CatalogMaterialSchema.options, "unknown") : "unknown",
      // Photo "several" sets the fallback, not the answer — a confident
      // text "pair"/"set" still wins (mattress+boxspring is a set, not a
      // junk lot; corpus edge case 2026-12-12). quantity_determinable was
      // removed (meta-noul), so the absent gate is open.
      quantityShape: photoCount === "one" ? "single_item"
        : pickEnumHonest(answers["quantity_shape"], CatalogQuantityShapeSchema.options, photoCount === "several" ? "lot" : "unknown")
    };
    catalog.logistics = {
      // Derived from the measured axes (see the question block) — stated
      // crew still wins through preferEvidence's deterministic regex.
      carryCrew: deriveCarryCrew(weightClass, sizeClass),
      weightClass
    };
    // Functional-status composition (JEV audit G1, functional-split
    // graduation): the three stated-fact nouls vote; argmax wins, a second
    // state clearing the floor within FUNCTIONAL_MARGIN resolves to
    // `partial` (conflicting claims = seller hedged), all-low =
    // `not_specified` — the honest "the ad never says", a fact about the
    // listing rather than a measurement failure.
    const functionalVotes = [
      { state: "working" as const, p: bool(answers["works_stated"]) ?? 0 },
      { state: "not_working" as const, p: bool(answers["broken_stated"]) ?? 0 },
      { state: "partial" as const, p: bool(answers["partially_working_stated"]) ?? 0 }
    ].sort((a, b) => b.p - a.p);
    const functionalAnswered = ["works_stated", "broken_stated", "partially_working_stated"]
      .some((key) => answers[key] !== undefined && answers[key]!.type !== "refusal");
    const functionalStatus: "working" | "not_working" | "partial" | "not_specified" | undefined = !functionalAnswered ? undefined
      : functionalVotes[0]!.p <= 0.5 ? "not_specified"
        : functionalVotes[1]!.p > 0.5 && functionalVotes[0]!.p - functionalVotes[1]!.p < FUNCTIONAL_MARGIN ? "partial"
          : functionalVotes[0]!.state;
    const mechanicalOrPowered = decided(answers["is_mechanical_or_powered"]);

    const cosmeticEffort = scoreEnumHonest(answers["cosmetic_effort"], COSMETIC_LABELS, COSMETIC_LEVELS);
    catalog.friction = {
      cleanability: scoreEnumHonest(answers["cleanability"], CLEANABILITY_LABELS, CLEANABILITY_LEVELS),
      cosmeticEffort,
      // renovationEffort is now DERIVED from the decomposed axes — a stated
      // functional defect dominates (repair trumps cosmetic), otherwise the
      // cosmetic floor maps the legacy vocab; functional uncertainty stays
      // in functionalStatus, never collapses into this scalar.
      renovationEffort: functionalStatus === "not_working" || functionalStatus === "partial" ? "functional_repair"
        : (COSMETIC_TO_RENOVATION[cosmeticEffort] ?? "unknown")
    };

    // Layer-A taste spine — measured dims land free-form under tasteSpine
    // (draft vocabulary, §3): the companion determinable noul gates each
    // choice and the pick must clear the top-probability floor. An
    // undeterminable or coin-flip dim stays absent, never a confident
    // "unknown". take_all lands only on a true vote — it flags a real
    // friction term, absence means unstated, not false.
    const tasteSpine: Record<string, string> = {};
    for (const dim of TASTE_SPINE_DIMS) {
      // Absent determinable noul = open gate (the nouls were dropped in the
      // 2026-12 trim); a live false vote or refusal still suppresses the dim.
      if ((answers[`${dim}_determinable`] === undefined || decided(answers[`${dim}_determinable`]) === true) && choiceConfident(answers[dim])) {
        const picked = choiceValue(answers[dim]);
        if (picked) tasteSpine[dim] = picked;
      }
    }
    if (decided(answers["take_all_required"]) === true) tasteSpine["take_all_required"] = "true";

    // ---- consumer namespaced facets (JEV audit §8) ----
    // fulfillment: stated-fact nouls compose the fulfillment attrs — argmax
    // P(true)≥0.5 wins, all-low leaves the facet honestly absent. Photo
    // corroboration: an item visibly outdoors with NO stated handoff terms
    // implies self-serve curb_fcfs (FULFILLMENT_ENGINE §2).
    const handoffVotes = Object.entries(HANDOFF_NOUL_TO_SETTING)
      .map(([key, setting]) => ({ setting, p: bool(answers[key]) ?? 0 }))
      .sort((a, b) => b.p - a.p);
    const itemOutdoors = decided(answers["item_outdoors"]);
    let handoffSetting = handoffVotes[0] && handoffVotes[0].p > NOUL_TRUE_THRESHOLD ? handoffVotes[0].setting : undefined;
    if (handoffSetting === undefined && itemOutdoors === true) handoffSetting = "curb_fcfs";
    const envVotes = Object.entries(ENV_NOUL_TO_EXPOSURE)
      .map(([key, exposure]) => ({ exposure, p: bool(answers[key]) ?? 0 }))
      .sort((a, b) => b.p - a.p);
    const environmentExposure = envVotes[0] && envVotes[0].p > NOUL_TRUE_THRESHOLD ? envVotes[0].exposure : undefined;
    // disassembles_stated / stated_deadline_urgent land only on a true vote
    // — absence means unstated, not false (same stated-fact noul semantics
    // as the handoff/environment set).
    const disassemblesStated = decided(answers["disassembles_stated"]) === true;
    const deadlineUrgent = decided(answers["stated_deadline_urgent"]) === true;
    const fulfillment = {
      ...(handoffSetting !== undefined ? { handoffSetting } : {}),
      ...(environmentExposure !== undefined ? { environmentExposure } : {}),
      ...(itemOutdoors !== undefined ? { itemOutdoors } : {}),
      ...(functionalStatus !== undefined ? { functionalStatus } : {}),
      ...(mechanicalOrPowered !== undefined ? { mechanicalOrPowered } : {}),
      ...(disassemblesStated ? { disassemblesStated: true } : {}),
      ...(deadlineUrgent ? { deadlineUrgent: true } : {})
    };

    // audience: who the item is FOR — a searchable catalog facet (any user
    // can search "for a senior"/"for kids"), not a demographic match.
    // Sparse: only true-votes land; all-low = adult/general default.
    const audience: NonNullable<Tier1BatteryAnswers["audience"]> = {};
    for (const [key, facet] of Object.entries(AUDIENCE_NOUL_TO_FACET)) {
      if (decided(answers[key]) === true) audience[facet] = true;
    }

    // dependency: ownership prerequisites (SERENDIPITY feed plan §5 item 6)
    // — hearth tools need a fireplace, a remote needs its device. Raw nouls
    // persist verbatim: a declared `lacks` vetoes at ≥0.7 and mild-demotes in
    // the 0.3–0.7 band, and those thresholds belong to consumers (feed), not
    // to write-time. dependencyClass composes the two nouls — consumable is
    // a dependent subtype, so it wins on co-true; no label = standalone.
    const utilityDependentP = bool(answers["utility_dependent"]);
    const consumableForP = bool(answers["consumable_supply"]);
    const dependencyClass = utilityDependentP !== undefined && utilityDependentP >= DEPENDENCY_CLASS_FLOOR
      ? (consumableForP !== undefined && consumableForP >= DEPENDENCY_CLASS_FLOOR ? "consumable_for" as const : "accessory_of" as const)
      : undefined;
    const dependency = {
      ...(utilityDependentP !== undefined ? { utilityDependent: utilityDependentP } : {}),
      ...(consumableForP !== undefined ? { consumableFor: consumableForP } : {}),
      ...(dependencyClass !== undefined ? { dependencyClass } : {})
    };

    // Posting mode (corpus edge case 2026-12-12, "Free stuff!" curb pile):
    // a curb-side free-for-all heap is not a degraded listing — it is a
    // different exchange mode. Composed from measured signals: pile/lot
    // shape ∧ outdoors-or-FCFS context ∧ the item-identifiability noul
    // voting no (kind still gets force-picked on piles — home_goods@0.88
    // with item_identifiable@0.09 — so identifiability, not kind, is the
    // honest "can't name what's there" read). Mode-relative honesty: a
    // photo-confirmed pile is COMPLETE for its mode — sufficiency and
    // composite confidence grade "is this a real pile", not the item spine
    // it can never extract.
    const pileShape = catalog.physical.quantityShape === "pile" || catalog.physical.quantityShape === "lot";
    const curbContext = handoffSetting === "curb_fcfs" || itemOutdoors === true;
    const curbAlert = pileShape && curbContext && decided(answers["item_identifiable"]) !== true;
    const pilePresenceP = bool(raw.imageAnswers?.["photo_item_present"]);
    const modeEvidenceP = curbAlert ? (pilePresenceP ?? 0.5) : evidenceP;
    const modeConfidence = Math.min(1, Math.max(0, modeEvidenceP * (1 - scamP)));

    // Secondary-room harvest (same runner-up-mass pattern as secondaryKinds):
    // the room_context choice distribution carries retrieval value the argmax
    // would discard — a desk that reads bedroom+home_office belongs in both
    // room filters.
    const roomAnswer = answers["room_context"];
    const secondaryRoomContexts = roomAnswer?.type === "choice" && roomAnswer.probabilities !== undefined
      ? Object.entries(roomAnswer.probabilities)
        .filter(([k, p]) => p >= SECONDARY_KIND_FLOOR && k !== roomAnswer.choice && (ROOM_CONTEXT_OPTIONS as readonly string[]).includes(k))
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k)
      : [];
    // infoGaps names the listing's blind spots in a first-class vocabulary —
    // the derived detection behind the dig-deeper affordance (audit §6). The
    // battery demonstrates not-knowing via stated-fact silence and channel
    // divergence; code composes the names. Each entry is a gap only the
    // giver or more evidence can fill. Curb alerts emit none: every gap is
    // mode-inherent and there is no giver to ask.
    type InfoGap = "function_unstated" | "lot_contents_unstated" | "condition_undersold" | "image_text_conflict" | "evidence_thin";
    const infoGaps: InfoGap[] = curbAlert ? [] : [
      functionalStatus === "not_specified" && mechanicalOrPowered === true ? "function_unstated" : undefined,
      catalog.physical.quantityShape === "lot" || catalog.physical.quantityShape === "pile" ? "lot_contents_unstated" : undefined,
      wearUndisclosed ? "condition_undersold" : undefined,
      imageTextMismatch ? "image_text_conflict" : undefined,
      evidenceP < 0.5 ? "evidence_thin" : undefined
    ].filter((gap): gap is InfoGap => gap !== undefined);
    const evidence = {
      // Photo provenance — the raw probability persists verbatim; consumers
      // own the bands (desire sweep confirms ≥0.8 / vetoes <0.5 the Curator's
      // stock_photo_only flag; the pixel condition gate uses decided()).
      ...(retailCaptureP !== undefined ? { photoRetailCapture: retailCaptureP } : {}),
      ...(wearUndisclosed ? { wearUndisclosed: true } : {}),
      ...(secondaryKinds.length > 0 ? { secondaryKinds } : {}),
      ...(secondaryRoomContexts.length > 0 ? { secondaryRoomContexts } : {}),
      ...(infoGaps.length > 0 ? { infoGaps } : {})
    };

    const refusedFields = raw.refusedQuestions;
    const refusedNote = refusedFields?.length
      ? `refused ${refusedFields.slice(0, 8).join(",")}${refusedFields.length > 8 ? `+${refusedFields.length - 8}` : ""}`
      : undefined;
    const noted = [
      `evidence ${evidenceP.toFixed(2)}`,
      ...(curbAlert ? ["mode curb_alert"] : []),
      `scam ${scamP.toFixed(2)}`,
      `condition ${conditionLevel ?? "?"}/4`,
      `kind ${itemType}`,
      ...(dependencyClass !== undefined ? [`dep ${dependencyClass}`] : []),
      ...(refusedNote ? [refusedNote] : []),
      ...(imageTextMismatch ? [`image/text mismatch ${textCanonical}↔${photoCanonical}`] : []),
      ...(retailCapture ? [`retail photo ${retailCaptureP!.toFixed(2)}`] : []),
      ...(wearUndisclosed ? [`wear undisclosed (text ${textCondition?.toFixed(1)} vs photo ${photoCondition?.toFixed(1)})`] : []),
      ...(secondaryKinds.length > 0 ? [`2nd kinds ${secondaryKinds.join("/")}`] : []),
      ...(infoGaps.length > 0 ? [`gaps ${infoGaps.join("/")}`] : [])
    ].join(" · ");

    return {
      conditionGrade: conditionLevel === undefined ? "unknown" : (CONDITION_LEVEL_TO_GRADE[conditionLevel] ?? "unknown"),
      confidence: modeConfidence,
      evidenceSufficient: modeEvidenceP >= 0.5,
      ...(curbAlert ? { postingMode: "curb_alert" as const } : {}),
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
      ...(Object.keys(fulfillment).length > 0 ? { fulfillment } : {}),
      ...(Object.keys(audience).length > 0 ? { audience } : {}),
      ...(Object.keys(dependency).length > 0 ? { dependency } : {}),
      ...(Object.keys(evidence).length > 0 ? { evidence } : {}),
      ...(decided(answers["pitched_as_gift"]) === true ? { presentation: { giftPitched: true } } : {}),
      scamSignals,
      // Hazard nouls removed (2026-12-10) — uninformative at ~0.04 on clean
      // listings. junkSignals was re-armed 2026-12-12 for past_usable_life —
      // the stated-fact noul whose only live channel is text ("past the
      // expiration date" never shows in pixels of sealed packages).
      hazardSignals: [],
      junkSignals: decided(answers["past_usable_life"]) === true
        ? ["goods stated past usable life — expired, spoiled, or dead"]
        : [],
      catalog,
      notes: `jev battery: ${noted}`
    };
  }

  private usage(started: number, usage: { inputTokens?: number | undefined; outputTokens?: number | undefined; generationIds?: string[] | undefined; costMicros?: number | undefined }): Tier1BatteryUsage {
    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    return {
      inputTokens,
      outputTokens,
      latencyMs: Math.max(0, this.now() - started),
      // Summed per-call gateway cost when the response stamped it; estimate
      // otherwise (a call missing the stamp contributes its estimate share).
      costMicros: usage.costMicros ?? estimateCostMicros(this.model, inputTokens, outputTokens),
      model: this.model,
      generationIds: usage.generationIds ?? []
    };
  }
}
