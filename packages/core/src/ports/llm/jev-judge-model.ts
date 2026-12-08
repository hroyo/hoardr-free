import { experimental_decide as decide, type Experimental_DecisionQuestion } from "ai";
import {
  CatalogCanonicalCategorySchema,
  CatalogMaterialSchema,
  CatalogQuantityShapeSchema,
  CatalogCarryCrewSchema,
  CatalogSizeClassSchema,
  CatalogTaxonomy,
  CatalogWeightClassSchema,
  type CatalogCanonicalCategory,
  type CatalogItemType
} from "@hoardr/contracts";
import {
  emptyTier1CatalogExtraction,
  estimateCostMicros,
  wrapUntrusted,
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
  /** Brand-shaped spans the regex proposed as `brand` options — the choice answer is one of these copied verbatim. */
  brandCandidates?: string[];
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
const CARRY_CREW_OPTIONS = CatalogCarryCrewSchema.options.filter((o) => o !== "unknown");
const WEIGHT_CLASS_OPTIONS = CatalogWeightClassSchema.options.filter((o) => o !== "unknown");
const PHOTO_ITEM_COUNT_OPTIONS = ["none", "one", "several"] as const;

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
    "Is this listing a scam, spam, or commercial advertising rather than an individual giving away household goods?",
    {
      true: {
        definition: "Any of: payment/fee requested, contact pushed off-platform, business promotion or lead-gen, bait/lure post with no real item, or bulk commercial dumping presented as personal giveaway.",
        examples: ["free couch — just cover the delivery fee", "text me at 415-xxx for pickup", "clearing showroom samples, dealers welcome", "FREE!! click link for address"]
      },
      false: {
        definition: "An individual's personal declutter, moving-out, or curb giveaway — terse, pile-like, or oddly-worded posts still count; low effort is not commercial shape.",
        examples: ["moving sale leftovers on the curb", "free dresser, first come first serve", "garage cleanout, take it all"]
      }
    }
  ),
  offers_live_animal: noul("The listing offers a living animal.", {
    true: "A live creature changes hands — pet, livestock, aquarium fish, insect colonies.",
    false: "Pet supplies, taxidermy, plants, or animal-themed objects."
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
  scam_shipping_or_delivery_fee: noul("The listing requires payment to the poster or a party they designate (their shipper, their holding service) before the item changes hands.", {
    true: "Money flows to the poster or a poster-chosen party first — 'send $45 to my moving company', 'deposit to hold it'. The item is bait for the fee.",
    false: "Taker arranges and pays their own logistics (their movers, uShip, their truck) — or no fee at all. 'Free, you haul it' and 'free, hire your own movers' are not this pattern."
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
  crew_determinable: noul("The number of people needed to carry the item can be judged from item type, size, or stated weight."),
  weight_estimable: noul("The item's approximate weight can be judged from materials, item type, or stated weight cues ('needs four people', 'solid oak')."),
  // ---- catalog choices over contract enums (catch-alls stripped; the
  // companion nouls above own the "cannot tell" exit) ----
  item_kind: choice(ITEM_KIND_OPTIONS, "Which canonical category best describes the item being offered?"),
  size_class: choice(SIZE_CLASS_OPTIONS, "What transport size class does the item require?", {
    hand_carry: "One person can carry it away easily.",
    car_fit: "Fits in a normal car with seats folded or trunk space.",
    truck_required: "Needs a truck, van, or multiple strong carriers."
  }),
  material: choice(MATERIAL_OPTIONS, "What is the item's primary material?"),
  // `completeness` removed (2026-12-10): needs reasoning about what an item
  // *should* contain vs what the listing shows — Jev answered unknown 0.94
  // honestly and earned nothing. Missing-parts signal lives in
  // item_condition + renovation_effort.
  quantity_shape: choice(QUANTITY_SHAPE_OPTIONS, "Is the post offering a single item, a pair/set, or a lot/pile?"),
  carry_crew: choice(CARRY_CREW_OPTIONS, "How many people are needed to carry the item to the vehicle or curb?", {
    one_person: "One person can move it alone.",
    two_person: "Two people — heavy, bulky, or awkward for one.",
    crew_or_movers: "A crew or professional movers — piano, safe, heavy appliance."
  }),
  // `carry_crew` removed (2026-12-10): derivable — weight carries the muscle
  // signal, size covers bulk (a light mattress still needs two). Explicit
  // stated crew ("needs 3 people") still wins via inferCarryCrew's regex.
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

/** Recall-tuned brand-shaped spans — runs of capitalized tokens that could
 * name a maker ("IKEA", "Pottery Barn", "La-Z-Boy"). Over-inclusive by
 * design (cookbooks/pre_parsed_value_extraction): the model picks the real
 * span or reports none; code only proposes, never judges. */
const BRAND_CANDIDATE_PATTERN = /\b(?:[A-Z][A-Za-z0-9'.\-]*|&)(?:\s+(?:[A-Z][A-Za-z0-9'.\-]*|&))*\b/g;
const MAX_BRAND_CANDIDATES = 8;

function findBrandCandidates(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of text.matchAll(BRAND_CANDIDATE_PATTERN)) {
    const span = match[0].trim();
    if (span.length < 2 || seen.has(span)) continue;
    seen.add(span);
    out.push(span);
    if (out.length >= MAX_BRAND_CANDIDATES) break;
  }
  return out;
}

/** The brand pick is honest only when the gate noul says a brand is named,
 * the choice is confident, and the picked span is one of the candidates the
 * regex proposed — the model chooses a span; it never types one. */
function brandHonest(answers: Record<string, JevAnswer>, candidates: string[] | undefined): string | null {
  if (!candidates || decided(answers["brand_stated"]) !== true) return null;
  if ((answers["brand"]?.confidence ?? 1) < LOW_CONFIDENCE) return null;
  const picked = choiceValue(answers["brand"]);
  return picked && candidates.includes(picked) ? picked.toLowerCase() : null;
}

/** pickEnum + the honesty gate — a low-confidence pick reports the fallback
 * ("unknown") instead of writing a coin-flip into attrs as if it were fact. */
function pickEnumHonest<T extends string>(answer: JevAnswer | undefined, options: readonly T[], fallback: T): T {
  if ((answer?.confidence ?? 1) < LOW_CONFIDENCE) return fallback;
  return pickEnum(answer, options, fallback);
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
 * numeric capture (unit conversion is arithmetic, not judgment). Verbatim
 * strings like brand are pre-parsed extraction (cookbooks/
 * pre_parsed_value_extraction): code finds candidate spans, a Choice
 * question picks among them, and the answer is a span copied verbatim —
 * the model chooses, it never types prose. `notes` is synthesized from the
 * measured distributions — the decision answers emit no prose, deliberately.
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

    // Brand is a verbatim string — outside the choice/score/noul vocabulary
    // but reachable through the pre-parsed-value pattern (cookbooks/
    // pre_parsed_value_extraction): a recall-tuned regex proposes
    // brand-shaped spans and a per-request Choice picks among them — the
    // options ARE the spans, so the answer is a verbatim copy, gated by the
    // brand_stated noul. Zero candidates → no question, honest null.
    const brandCandidates = findBrandCandidates(`${input.title}\n${input.description}`);
    const questions: Record<string, Experimental_DecisionQuestion> = brandCandidates.length > 0
      ? {
        ...TIER1_JEV_QUESTIONS,
        brand_stated: noul("The listing names a specific brand or maker for the item itself (e.g. 'IKEA', 'Trek', 'KitchenAid') — not a store, delivery service, or unrelated mention."),
        brand: choice(brandCandidates, "Which span is the item's brand or maker name?")
      }
      : TIER1_JEV_QUESTIONS;

    const first = await this.decide({ model: this.model as never, state: state as never, questions: questions as never });
    const answers = withConfidence(first.answers as Record<string, JevAnswer>, first.providerMetadata);
    const usage = {
      inputTokens: first.usage?.inputTokens ?? 0,
      outputTokens: first.usage?.outputTokens ?? 0
    };

    // Image slice: supported types through the adapter. A failure degrades
    // to imageError — the text battery still lands.
    let imageAnswers: Record<string, JevAnswer> | undefined;
    let imageError: string | undefined;
    if (input.modelImages?.length) {
      const supported = await this.decide({
        model: this.model as never,
        state: imageState as never,
        questions: TIER1_JEV_IMAGE_QUESTIONS as never,
        headers: { "TypeSafe-Danger-Zone-Images": "true" }
      } as never).then((result) => ({ answers: withConfidence(result.answers as Record<string, JevAnswer>, result.providerMetadata), usage: result.usage }), (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
      if ("answers" in supported) {
        imageAnswers = Object.keys(supported.answers).length > 0 ? supported.answers : undefined;
        usage.inputTokens += supported.usage?.inputTokens ?? 0;
        usage.outputTokens += supported.usage?.outputTokens ?? 0;
      } else {
        imageError = supported.error;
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
    const canonical = identifiable && (kindAnswer?.confidence ?? 1) >= LOW_CONFIDENCE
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
      const second = await this.decide({
        model: this.model as never,
        state: imageState as never,
        questions: Object.fromEntries(candidates.map((c) => [
          subtypeKey(c),
          choice([...CatalogTaxonomy[c]], `Within "${c}", which subcategory best describes the item?`)
        ])) as never
      });
      subcategoryAnswers = withConfidence(second.answers as Record<string, JevAnswer>, second.providerMetadata);
      let best: { itemType: CatalogItemType; pathScore: number } | undefined;
      for (const c of candidates) {
        const subtypeAnswer = subcategoryAnswers[subtypeKey(c)];
        const picked = (subtypeAnswer?.confidence ?? 1) >= LOW_CONFIDENCE ? choiceValue(subtypeAnswer) : undefined;
        if (!picked || !(CatalogTaxonomy[c] as readonly string[]).includes(picked)) continue;
        const pKind = kindProbs[c] ?? 0;
        const pSub = (subtypeAnswer?.type === "choice" ? subtypeAnswer.probabilities?.[picked] : undefined) ?? 0;
        const pathScore = Math.sqrt(pKind * pSub);
        if (!best || pathScore > best.pathScore) best = { itemType: `${c}.${picked}` as CatalogItemType, pathScore };
      }
      if (best) itemType = best.itemType;
    }

    return {
      answers,
      ...(imageAnswers ? { imageAnswers } : {}),
      ...(imageError ? { imageError } : {}),
      ...(subcategoryAnswers ? { subcategoryAnswers } : {}),
      ...(brandCandidates.length > 0 ? { brandCandidates } : {}),
      itemType,
      usage: this.usage(started, usage)
    };
  }

  async runTier1Battery(input: Tier1BatteryInput): Promise<Tier1BatteryResult> {
    const raw = await this.runRawBattery(input);
    return {
      answers: this.mapAnswers(input, raw),
      usage: raw.usage
    };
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
    const spineIds = [
      "item_kind", "item_condition",
      "cleanability", "renovation_effort",
      "size_class", "material", "weight_class"
    ];
    const evidenceP = spineIds.reduce((sum, id) => sum + (answers[id]?.confidence ?? 0.5), 0) / spineIds.length;
    const confidence = Math.min(1, Math.max(0, evidenceP * (1 - scamP)));

    const scamNouls: Array<[string, string]> = [
      ["scam_wire_transfer", "wire transfer or gift-card payment request"],
      ["scam_shipping_or_delivery_fee", "shipping or holding fee request"],
    ];
    const scamSignals = scamNouls.filter(([key]) => decided(answers[key]) === true).map(([, label]) => label);
    if (scamP > NOUL_TRUE_THRESHOLD && scamSignals.length === 0) scamSignals.push("scam or commercial posting pattern");

    // Pixel-backed condition wins over the text-only score when the image
    // slice ran — the ablation showed condition is the known text weakness.
    const conditionLevel = scoreLevel(raw.imageAnswers?.["photo_item_condition"], CONDITION_LABELS) ?? scoreLevel(answers["item_condition"], CONDITION_LABELS);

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
    catalog.physical = {
      sizeClass,
      dimensionsCm: null, // code-verified facts own dimensions — merge prefers them
      material: determinable("material_identifiable")
        ? pickEnumHonest(answers["material"], CatalogMaterialSchema.options, "unknown") : "unknown",
      quantityShape: determinable("quantity_determinable")
        ? pickEnumHonest(answers["quantity_shape"], CatalogQuantityShapeSchema.options, "unknown") : "unknown"
    };
    catalog.logistics = {
      carryCrew: determinable("crew_determinable")
        ? pickEnumHonest(answers["carry_crew"], CatalogCarryCrewSchema.options, "unknown") : "unknown",
      weightClass
    };
    catalog.provenance = {
      brand: brandHonest(answers, raw.brandCandidates)
    };
    catalog.friction = {
      cleanability: scoreEnumHonest(answers["cleanability"], CLEANABILITY_LABELS, CLEANABILITY_LEVELS),
      renovationEffort: scoreEnumHonest(answers["renovation_effort"], RENOVATION_LABELS, RENOVATION_LEVELS)
    };

    const noted = [
      `evidence ${evidenceP.toFixed(2)}`,
      `scam ${scamP.toFixed(2)}`,
      `condition ${conditionLevel ?? "?"}/4`,
      `kind ${itemType}`
    ].join(" · ");

    return {
      normalizedCategory: itemType,
      conditionGrade: conditionLevel === undefined ? "unknown" : (CONDITION_LEVEL_TO_GRADE[conditionLevel] ?? "unknown"),
      confidence,
      evidenceSufficient: evidenceP >= 0.5,
      injectionAttempt: false, // code-owned: regex + delimiters, never asked of Jev
      offersLiveAnimal: decided(answers["offers_live_animal"]) ?? false,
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
