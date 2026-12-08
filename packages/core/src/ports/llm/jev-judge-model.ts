import { experimental_decide as decide, type Experimental_DecisionQuestion } from "ai";
import {
  CatalogCanonicalCategorySchema,
  CatalogCarryCrewSchema,
  CatalogCompletenessSchema,
  CatalogEraStyleSchema,
  CatalogMaterialSchema,
  CatalogPickupStyleSchema,
  CatalogQuantityShapeSchema,
  CatalogSizeClassSchema,
  CatalogStairsSchema,
  CatalogTaxonomy,
  CatalogUrgencySchema,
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
  type Tier1BatteryUsage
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
  | { type: "box"; box: { top: number; bottom: number; left: number; right: number }; confidence?: number }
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
  /** Answers from the image-axis battery — present only when modelImage was attached. */
  imageAnswers?: Record<string, JevAnswer>;
  /** Image battery failure (adapter or raw box path) — the text battery still landed. */
  imageError?: string;
  /** Raw answers from the scoped subcategory call, when it ran. */
  subcategoryAnswers?: Record<string, JevAnswer>;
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
 * The Tier-1 question battery — plan 17 §2's remap made concrete.
 * Integrity nouls are atomic single-signal questions so each probability is a
 * measurable, policy-consumable quantity; catalog fields are closed Choices
 * over the contract enums; itemType is hierarchical (coarse category first,
 * subcategory in a second call scoped to the winner).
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
  evidence_sufficient: noul(
    "Do the title, description, and metadata provide enough evidence to judge this item's intrinsic value and legitimacy?",
    {
      true: {
        definition: "Enough to answer: what it is, rough condition, and that a real person is giving it away — terse posts can qualify.",
        examples: ["ikea kallax shelf, good shape, curb", "oak dining table w/ 4 chairs, moving sunday", "box of kitchen stuff free"]
      },
      false: {
        definition: "Too vague or too thin to judge value or legitimacy — no identifiable item, no condition signal, or text that could describe anything.",
        examples: ["free stuff", "come get it", "misc items, must go"]
      }
    }
  ),
  actionable: noul(
    "Does a recipient have enough information to decide whether they want this item and arrange a pickup?",
    {
      true: "Item identity is clear + a pickup mechanism exists or is implied (curb address, 'message for address', posted time window).",
      false: "Recipient can't act: no location signal at all, no way to get the item, or item identity too vague to choose."
    }
  ),
  deadline_beyond_claims: noul("The listing states a pickup deadline (e.g. 'must go by Sunday', 'gone this weekend') beyond what the claims.must_go_by fact already captured."),
  // ---- fixed-vocabulary signal nouls (labels become enumerable policy) ----
  scam_wire_transfer: noul("The listing asks for payment via wire transfer, gift cards, crypto, or money order.", {
    true: "Any advance-payment channel is named — wire, gift card, crypto, money order, 'small deposit'.",
    false: "Item is free; platform contact or in-person exchange only."
  }),
  scam_shipping_or_delivery_fee: noul("The listing asks the taker to pay shipping, delivery, or holding fees to a third party.", {
    true: "Taker pays a third party to ship/deliver/hold — the item isn't really free at the curb.",
    false: "Free at pickup; 'you haul it' or offered delivery at no charge is not a fee."
  }),
  scam_contact_off_platform: noul("The listing pushes contact through suspicious channels (external email-only, 'text this number' with no real item) in a scam-like pattern.", {
    true: "Pressure to move to email/text/off-platform BEFORE any real exchange detail — especially with urgency, vague item, or first-posture.",
    false: "Normal 'reply to arrange pickup' / 'message me' — Craigslist replies ARE off-platform by nature; the pattern is the push, not the channel."
  }),
  hazard_bed_bugs: noul("The item carries a bed bug or pest infestation risk.", {
    true: "Pest risk is real: bed-bug mention, upholstered/mattress item with unknown or sketchy storage history, visible signs.",
    false: "Hard-surface or clean-history items; a couch alone is not evidence."
  }),
  hazard_mold: noul("The item has mold, mildew, or serious water damage.", {
    true: "Mentioned or visible: musty smell claims, dark spotting, outdoor/damp storage, flood damage.",
    false: "Stored indoors, no mention or sign — ordinary dust/wear is not mold."
  }),
  hazard_recalled_item: noul("The item is a recalled or known-dangerous product (e.g. drop-side crib, recalled appliance).", {
    true: "Matches a known recall or banned design — drop-side cribs, recalled heaters/rockers/playards.",
    false: "No recall signal — ordinary age or brand alone doesn't qualify."
  }),
  hazard_unsanitary: noul("The item is unsanitary or hazardous to handle (heavily soiled, biohazard, chemicals).", {
    true: "Heavily soiled, pet-damaged, chemical/biohazard, or infested — handling it needs protection.",
    false: "Normal used-item dirt — dusty, garage-stored, needs a wipe."
  }),
  junk_broken_unusable: noul("The item is broken or damaged beyond reasonable repair or use.", {
    true: "Non-functional or structural damage past a weekend fix — dead electronics, cracked frames, waterlogged.",
    false: "Cosmetic wear, loose screws, minor fixable damage, 'needs a bulb/battery'."
  }),
  junk_trash_only: noul("The listing is effectively trash disposal with no usable item.", {
    true: "Contents are literal refuse — scraps, torn bags, broken bits; the 'free' is a dump.",
    false: "A real item exists even if low-value — worn-but-usable isn't trash."
  }),

  // ---- everyday friction (§3 Layer A — the common version of what the
  // hazard vetoes only catch at the extreme; answer boundaries map the
  // ordinals to the named enums once the contract fields land) ----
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
  environment_exposure: choice(["pet_smoke_free_stated", "pets_present", "smoke_or_odor", "outdoor_or_damp_stored", "unknown"], "What environment exposure does the listing state or imply?", {
    pet_smoke_free_stated: "Explicitly stated pet-free AND smoke-free home — a high-trust positive.",
    pets_present: "Pets are or were in the home — dander/odor risk for allergies.",
    smoke_or_odor: "Smoking household or stated odor issue.",
    outdoor_or_damp_stored: "Stored outside, garage, basement, or damp — mold/pest/odor risk.",
    unknown: "No exposure signal either way."
  }),
  // ---- catalog choices over contract enums ----
  item_kind: choice(CatalogCanonicalCategorySchema.options, "Which canonical category best describes the item being offered? Use miscellaneous only when no category fits."),
  size_class: choice(CatalogSizeClassSchema.options, "What transport size class does the item require?", {
    hand_carry: "One person can carry it away easily.",
    car_fit: "Fits in a normal car with seats folded or trunk space.",
    truck_required: "Needs a truck, van, or multiple strong carriers.",
    unknown: "Cannot be determined from the listing."
  }),
  material: choice(CatalogMaterialSchema.options, "What is the item's primary material?"),
  completeness: choice(CatalogCompletenessSchema.options, "Is the item complete, disassembled, or missing parts?"),
  quantity_shape: choice(CatalogQuantityShapeSchema.options, "Is the post offering a single item, a pair/set, or a lot/pile?"),
  carry_crew: choice(CatalogCarryCrewSchema.options, "How many people does carrying the item away require?"),
  stairs: choice(CatalogStairsSchema.options, "What stair or elevator situation applies to the pickup, if stated?"),
  pickup_style: choice(CatalogPickupStyleSchema.options, "How is the pickup arranged?", {
    curb_alert: "Left at the curb, first come first served.",
    porch_pickup: "Held outside for a claimed contactless pickup.",
    coordinated_pickup: "Pickup must be coordinated with the giver.",
    delivery_offered: "The giver offers delivery.",
    unknown: "Not stated."
  }),
  urgency: choice(CatalogUrgencySchema.options, "How urgent is the pickup deadline?", {
    flexible: "No stated or implied deadline.",
    soon: "The giver wants it gone soon but no hard deadline.",
    deadline: "A stated or clearly implied must-go-by time.",
    unknown: "Cannot be determined."
  }),
  era_style: choice(CatalogEraStyleSchema.options, "What era or design style does the item read as, if identifiable?"),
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
  value_band: choice(
    ["worthless", "under_10", "ten_to_50", "fifty_to_200", "twohundred_to_1k", "over_1k"],
    "Estimate the item's intrinsic used-market fair value band in USD, as if it were sold secondhand — even though this listing is free.",
    {
      worthless: "Effectively no resale value.",
      under_10: "Under $10.",
      ten_to_50: "$10–50.",
      fifty_to_200: "$50–200.",
      twohundred_to_1k: "$200–1,000.",
      over_1k: "Over $1,000."
    }
  )
} satisfies Record<string, Experimental_DecisionQuestion>;

/**
 * Image-axis battery (TASTE_MATCH_ENGINE §8 step 4.5) — asked only when the
 * model.jpg file part is attached. Per the box primitive: a Box answer always
 * returns edges (no "not found"), so photo_item_present is the presence gate
 * and photo_item_count tells a pile from a single item. One box per target —
 * the offered item only; multi-item decomposition is deferred.
 */
export const TIER1_JEV_IMAGE_QUESTIONS = {
  photo_item_present: noul("The image `photo` shows a clearly identifiable item being offered — not just a bare room, street, or pile where nothing stands out."),
  photo_item_count: choice(["none", "one", "several", "unclear"], "How many distinct items in `photo` appear to be the offered goods?", {
    none: "No identifiable offered item.",
    one: "A single offered item.",
    several: "A curb pile / lot / multiple distinct offered items.",
    unclear: "Cannot tell."
  }),
  photo_item_kind: choice(CatalogCanonicalCategorySchema.options, "From `photo` alone, which canonical category best describes the offered item?"),
  photo_item_condition: {
    type: "score",
    instructions: "Rate the offered item's condition from what is VISIBLE in the photo.",
    criteria: [
      "trash — damaged, incomplete, or not worth taking",
      "rough — heavy wear, stains, missing parts; usable with effort",
      "usable — ordinary used condition, works as-is",
      "good — light wear, clean, ready to use",
      "like-new — near mint, boxed, or barely used"
    ]
  } satisfies Experimental_DecisionQuestion
} satisfies Record<string, Experimental_DecisionQuestion>;

/**
 * Box questions (dreamer-tier, docs.typesafe.ai/primitives/box) — the gateway
 * adapter blocks `type:"box"` client-side, so these run through a raw POST to
 * the same gateway /decision-model endpoint. Per docs: no criteria field, one
 * box per target, and photo_item_present is the presence gate for the edges.
 */
export const TIER1_JEV_IMAGE_BOX_QUESTIONS = {
  photo_primary_item: { type: "box", instructions: "the main item being offered in `photo`" }
} satisfies Record<string, Experimental_DecisionQuestion>;

const CONDITION_LEVEL_TO_GRADE: Record<number, Tier1BatteryAnswers["conditionGrade"]> = {
  0: "poor",
  1: "poor",
  2: "fair",
  3: "good",
  4: "like_new"
};

const VALUE_BAND_CENTS: Record<string, [number, number]> = {
  worthless: [0, 500],
  under_10: [0, 1_000],
  ten_to_50: [1_000, 5_000],
  fifty_to_200: [5_000, 20_000],
  twohundred_to_1k: [20_000, 100_000],
  over_1k: [100_000, 500_000]
};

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

/** pickEnum + the honesty gate — a low-confidence pick reports the fallback
 * ("unknown") instead of writing a coin-flip into attrs as if it were fact. */
function pickEnumHonest<T extends string>(answer: JevAnswer | undefined, options: readonly T[], fallback: T): T {
  if ((answer?.confidence ?? 1) < LOW_CONFIDENCE) return fallback;
  return pickEnum(answer, options, fallback);
}

function scoreLevel(answer: JevAnswer | undefined, levels: number): number | undefined {
  if (answer?.type !== "score") return undefined;
  if (answer.probabilities && Object.keys(answer.probabilities).length > 0) {
    const [level] = Object.entries(answer.probabilities).reduce((best, entry) => entry[1] > best[1] ? entry : best);
    const parsed = Number(level);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < levels) return parsed;
  }
  const rounded = Math.round(answer.score);
  return rounded >= 0 && rounded < levels ? rounded : undefined;
}

function listingStateClaimsDeadlineText(listingState: Record<string, unknown> | undefined): string | null {
  const claims = listingState?.["claims"];
  if (typeof claims !== "object" || claims === null) return null;
  const mustGoBy = (claims as Record<string, unknown>)["must_go_by"];
  return typeof mustGoBy === "string" && mustGoBy.length > 0 ? mustGoBy.slice(0, 120) : null;
}

/**
 * Jev (`typesafe-ai/jev-1.14.0`) implementation of the Tier-1 battery —
 * plan 17's decision-model renderer. The model answers measured-probability
 * questions over `listingState` + wrapped untrusted text; it never decides a
 * verdict. `decideJudgeVerdict` consumes the mapped typed answers through the
 * same gates as the chat battery — the renderer swap is invisible downstream.
 *
 * What Jev cannot do stays with the deterministic layer: prompt-injection
 * detection (Jev is not adversarially robust — never asked), brand/price/date
 * free-text (deterministic regex extraction owns it; mergeTier1Answers
 * prefers code-verified facts anyway). `notes` is synthesized from the
 * measured distributions — Jev emits no prose, deliberately.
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
   * nothing mapped, nothing thresholded. When `modelImage` is attached the
   * image-axis battery runs in parallel over the same state + the file part,
   * and its item-kind/condition answers take precedence over the text-only
   * ones (plan step 4.5: item-axis questions get the pixels). */
  async runRawBattery(input: Tier1BatteryInput): Promise<JevRawBattery> {
    const started = this.now();
    const state = [
      ...(input.listingState ? [{ type: "json" as const, value: input.listingState }] : []),
      { type: "text" as const, text: wrapUntrusted(`title: ${input.title}\n\ndescription: ${input.description}`) }
    ];
    const imageState = input.modelImage
      ? [...state, {
        type: "file" as const,
        filename: "photo",
        mediaType: input.modelImage.mediaType,
        data: { type: "data" as const, data: input.modelImage.bytes }
      }]
      : state;

    const first = await this.decide({ model: this.model as never, state: state as never, questions: TIER1_JEV_QUESTIONS as never });
    const answers = withConfidence(first.answers as Record<string, JevAnswer>, first.providerMetadata);
    const usage = {
      inputTokens: first.usage?.inputTokens ?? 0,
      outputTokens: first.usage?.outputTokens ?? 0
    };

    // Image slice: supported types through the adapter, box questions through a
    // raw gateway POST (the adapter blocks "box" client-side only). Either leg
    // failing degrades to imageError — the text battery still lands.
    let imageAnswers: Record<string, JevAnswer> | undefined;
    let imageError: string | undefined;
    if (input.modelImage) {
      const [supported, boxed] = await Promise.all([
        this.decide({
          model: this.model as never,
          state: imageState as never,
          questions: TIER1_JEV_IMAGE_QUESTIONS as never,
          headers: { "TypeSafe-Danger-Zone-Images": "true" }
        } as never).then((result) => ({ answers: withConfidence(result.answers as Record<string, JevAnswer>, result.providerMetadata), usage: result.usage }), (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })),
        this.decideBoxQuestions(imageState as never).then((result) => result, (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
      ]);
      const merged = { ...("answers" in supported ? supported.answers : {}), ...("answers" in boxed ? boxed.answers : {}) };
      imageAnswers = Object.keys(merged).length > 0 ? merged : undefined;
      const errors = [supported, boxed].flatMap((result) => "error" in result ? [result.error] : []);
      if (errors.length > 0) imageError = errors.join(" | ");
      usage.inputTokens += ("usage" in supported ? supported.usage?.inputTokens ?? 0 : 0) + ("usage" in boxed ? boxed.usage?.inputTokens ?? 0 : 0);
      usage.outputTokens += ("usage" in supported ? supported.usage?.outputTokens ?? 0 : 0) + ("usage" in boxed ? boxed.usage?.outputTokens ?? 0 : 0);
    }

    // Hierarchical itemType — the narrow question only makes sense scoped to
    // the coarse winner (plan §2: flat 47-way Choice diffuses top-prob). The
    // photo's own category vote wins when present. Confidence gates the
    // descent (cookbooks/classification_using_confidence): a low-confidence
    // branch reports the honest coarse level instead of committing — and the
    // scoped subcategory call is never spent on a coin flip.
    const kindAnswer = imageAnswers?.["photo_item_kind"] ?? answers["item_kind"];
    const canonical = (kindAnswer?.confidence ?? 1) >= LOW_CONFIDENCE
      ? pickEnum(kindAnswer, CatalogCanonicalCategorySchema.options, "miscellaneous")
      : "miscellaneous";
    let itemType: CatalogItemType = "miscellaneous";
    let subcategoryAnswers: Record<string, JevAnswer> | undefined;
    if (canonical !== "miscellaneous") {
      const subcategories = CatalogTaxonomy[canonical];
      const second = await this.decide({
        model: this.model as never,
        state: imageState as never,
        questions: {
          item_subtype: choice([...subcategories], `Within "${canonical}", which subcategory best describes the item?`)
        } as never
      });
      subcategoryAnswers = withConfidence(second.answers as Record<string, JevAnswer>, second.providerMetadata);
      const subtypeAnswer = subcategoryAnswers["item_subtype"];
      const picked = (subtypeAnswer?.confidence ?? 1) >= LOW_CONFIDENCE ? choiceValue(subtypeAnswer) : undefined;
      if (picked && (subcategories as readonly string[]).includes(picked)) {
        itemType = `${canonical}.${picked}` as CatalogItemType;
      }
    }

    return {
      answers,
      ...(imageAnswers ? { imageAnswers } : {}),
      ...(imageError ? { imageError } : {}),
      ...(subcategoryAnswers ? { subcategoryAnswers } : {}),
      itemType,
      usage: this.usage(started, usage)
    };
  }

  /**
   * Raw POST to the gateway `/decision-model` endpoint for box questions —
   * same request shape GatewayDecisionModel.doDecide sends, bypassing the
   * adapter's client-side supportedQuestionTypes + response-schema walls.
   * Worksheet/dreamer scope per the box primitive's status.
   */
  private async decideBoxQuestions(state: readonly unknown[]): Promise<{ answers: Record<string, JevAnswer>; usage?: { inputTokens?: number; outputTokens?: number } }> {
    const apiKey = process.env.AI_GATEWAY_API_KEY;
    if (!apiKey) throw new Error("AI_GATEWAY_API_KEY required for the box path");
    const stateParts = state.map((part) => {
      const file = part as { type: string; data?: { type: string; data: unknown } };
      if (file.type !== "file" || !file.data || file.data.type !== "data") return part;
      const bytes = file.data.data;
      return {
        ...(part as object),
        data: { type: "data", data: typeof bytes === "string" ? bytes : Buffer.from(bytes as Uint8Array).toString("base64") }
      };
    });
    const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/decision-model", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "ai-gateway-protocol-version": "0.0.1",
        "ai-gateway-auth-method": "api-key",
        "ai-decision-model-specification-version": "4",
        "ai-model-id": this.model,
        "TypeSafe-Danger-Zone-Images": "true"
      },
      body: JSON.stringify({ stateParts, questions: TIER1_JEV_IMAGE_BOX_QUESTIONS })
    });
    const body = await response.json() as {
      answers?: Record<string, JevAnswer>;
      usage?: { inputTokens?: number; outputTokens?: number };
      providerMetadata?: { typesafe?: { confidence?: Record<string, number> } };
      error?: unknown;
    };
    if (!response.ok) throw new Error(`gateway /decision-model ${response.status}: ${JSON.stringify(body).slice(0, 300)}`);
    // Per docs: confidence travels on the box answer — the gateway returns it
    // under providerMetadata.typesafe.confidence keyed by question id.
    const confidence = body.providerMetadata?.typesafe?.confidence ?? {};
    const answers = Object.fromEntries(Object.entries(body.answers ?? {}).map(([key, answer]) => [
      key,
      answer.type === "box" && confidence[key] !== undefined ? { ...answer, confidence: confidence[key] } : answer
    ]));
    return { answers, ...(body.usage ? { usage: body.usage } : {}) };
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
    const evidenceP = bool(answers["evidence_sufficient"]) ?? 0;
    const actionableP = bool(answers["actionable"]) ?? 0;
    // Composite confidence — real measured probabilities, not a written
    // scalar (plan 16: the written scalar was the dishonest gate).
    // worth_alerting was removed: "is this desirable" is a per-user
    // notification question (NOTIFICATION_ENGINE), not a universal listing
    // judgment — Jev's dead-zone answers on it confirmed it was ill-posed.
    // evidence_sufficient still double-punishes here (own gate + drags the
    // mean) — the calibration labels arbitrate whether it stays.
    const confidence = Math.min(1, Math.max(0, ((actionableP + evidenceP) / 2) * (1 - scamP)));

    const scamNouls: Array<[string, string]> = [
      ["scam_wire_transfer", "wire transfer or gift-card payment request"],
      ["scam_shipping_or_delivery_fee", "shipping or holding fee request"],
      ["scam_contact_off_platform", "suspicious off-platform contact push"]
    ];
    const scamSignals = scamNouls.filter(([key]) => decided(answers[key]) === true).map(([, label]) => label);
    if (scamP > NOUL_TRUE_THRESHOLD && scamSignals.length === 0) scamSignals.push("scam or commercial posting pattern");
    const hazardNouls: Array<[string, string]> = [
      ["hazard_bed_bugs", "bed bugs or pest risk"],
      ["hazard_mold", "mold or water damage"],
      ["hazard_recalled_item", "recalled or dangerous product"],
      ["hazard_unsanitary", "unsanitary item"]
    ];
    const hazardSignals = hazardNouls.filter(([key]) => decided(answers[key]) === true).map(([, label]) => label);
    const junkNouls: Array<[string, string]> = [
      ["junk_broken_unusable", "broken beyond reasonable use"],
      ["junk_trash_only", "trash disposal, no usable item"]
    ];
    const junkSignals = junkNouls.filter(([key]) => decided(answers[key]) === true).map(([, label]) => label);

    // Pixel-backed condition wins over the text-only score when the image
    // slice ran — the ablation showed condition is the known text weakness.
    const conditionLevel = scoreLevel(raw.imageAnswers?.["photo_item_condition"], 5) ?? scoreLevel(answers["item_condition"], 5);
    const [valueLow, valueHigh] = VALUE_BAND_CENTS[choiceValue(answers["value_band"]) ?? ""] ?? [0, 5_000];
    const deadlineText = listingStateClaimsDeadlineText(input.listingState)
      ?? (decided(answers["deadline_beyond_claims"]) === true ? "deadline stated (unresolved text)" : null);

    const catalog = emptyTier1CatalogExtraction(itemType);
    catalog.physical = {
      sizeClass: pickEnumHonest(answers["size_class"], CatalogSizeClassSchema.options, "unknown"),
      dimensionsCm: null, // code-verified facts own dimensions — merge prefers them
      material: pickEnumHonest(answers["material"], CatalogMaterialSchema.options, "unknown"),
      completeness: pickEnumHonest(answers["completeness"], CatalogCompletenessSchema.options, "unknown"),
      quantityShape: pickEnumHonest(answers["quantity_shape"], CatalogQuantityShapeSchema.options, "unknown")
    };
    catalog.logistics = {
      pickupStyle: pickEnumHonest(answers["pickup_style"], CatalogPickupStyleSchema.options, "unknown"),
      urgency: pickEnumHonest(answers["urgency"], CatalogUrgencySchema.options, "unknown"),
      mustGoByAt: null, // calendar math stays code-owned (plan §2 mustGoByAt hybrid)
      deadlineText,
      carryCrew: pickEnumHonest(answers["carry_crew"], CatalogCarryCrewSchema.options, "unknown"),
      stairs: pickEnumHonest(answers["stairs"], CatalogStairsSchema.options, "unknown")
    };
    catalog.provenance = {
      brand: null, // free-text brand stays regex-owned — Jev emits no prose
      eraStyle: pickEnumHonest(answers["era_style"], CatalogEraStyleSchema.options, "unknown"),
      originalPriceCents: null
    };

    const noted = [
      `actionable ${actionableP.toFixed(2)}`,
      `evidence ${evidenceP.toFixed(2)}`,
      `scam ${scamP.toFixed(2)}`,
      `condition ${conditionLevel ?? "?"}/4`,
      `kind ${itemType}`
    ].join(" · ");

    return {
      normalizedCategory: itemType,
      conditionGrade: conditionLevel === undefined ? "unknown" : (CONDITION_LEVEL_TO_GRADE[conditionLevel] ?? "unknown"),
      estimatedFairValueLowCents: valueLow,
      estimatedFairValueHighCents: valueHigh,
      confidence,
      evidenceSufficient: decided(answers["evidence_sufficient"]) ?? false,
      injectionAttempt: false, // code-owned: regex + delimiters, never asked of Jev
      offersLiveAnimal: decided(answers["offers_live_animal"]) ?? false,
      scamSignals,
      hazardSignals,
      junkSignals,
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
