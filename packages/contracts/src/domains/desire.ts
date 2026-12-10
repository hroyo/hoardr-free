import { z } from "zod";

/**
 * SupplyDesireProfile — the "Object of Desire" contract
 * (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §3, schema version 2).
 *
 * Populated by the Tier-1.5 Batch Vision-LLM Taste Curator — NEVER by JEV.
 * Every field was calibrated on live 24-listing probe runs (artifacts/
 * desire-v21-flash-dev.md); the strict closed enums exist because loose
 * z.string() fields measurably invented off-vocabulary strings
 * ("farmhouse_modern", "den", "pop_culture") in probe v2.1.
 *
 * Storage: `listings.desire_profile` jsonb is the source of truth; the
 * countable subset is mirrored into GIN-indexed `listings.attrs` for SQL
 * filtering and Taste Ledger counting.
 */

export const DesireAestheticStyleSchema = z.enum([
  "mid_century", "scandinavian", "minimalist", "modern_contemporary", "industrial",
  "bauhaus_brutalist", "art_deco", "vintage_retro", "antique_ornate", "boho_organic",
  "rustic_farmhouse", "traditional_classic", "japandi_wabi", "eclectic_quirky"
]);
export type DesireAestheticStyle = z.infer<typeof DesireAestheticStyleSchema>;

/** Room vocabulary for the desire layer — superset of the JEV room_context
 * enum plus `personal_carry` (items you carry/wear rather than place). */
export const DesireRoomContextSchema = z.enum([
  "living_room", "dining", "bedroom", "home_office", "kitchen_coffee",
  "entryway", "nursery_kids", "patio_garden", "garage_workshop", "hobby_creative", "personal_carry"
]);
export type DesireRoomContext = z.infer<typeof DesireRoomContextSchema>;

export const DesireCraftTierSchema = z.enum([
  "heirloom_designer",
  "solid_craft",
  "everyday_decent",
  "budget_flatpack",
  "diy_salvage",
  /** Consumables, ephemera, living plants, curb piles — proven 6/6 clean on
   * the probe corpus. Never force a build-quality read onto a pregnancy test. */
  "not_applicable"
]);
export type DesireCraftTier = z.infer<typeof DesireCraftTierSchema>;

export const DesireSupplyModalitySchema = z.enum([
  "physical_object", "curb_pile", "consumable", "digital_perk", "service_or_skill", "experience"
]);
export type DesireSupplyModality = z.infer<typeof DesireSupplyModalitySchema>;

/** Deterministic $0 derivative of sourceKind + supplyModality — can an agent
 * claim this autonomously or does a human have to drive over? */
export const DesireAgentActionableSchema = z.enum([
  "auto_claimable", "human_pickup_required", "external_link_only"
]);
export type DesireAgentActionable = z.infer<typeof DesireAgentActionableSchema>;

/** Code-grounded trust level of the brand extraction — `stated_in_text`
 * means brandGroundedInText() verified the brand string verbatim against the
 * listing text (100% precision); `visible_in_photo` means the vision model
 * read it off a label/tag in pixels only (e.g. the Serta mattress tag). */
export const DesireBrandSourceSchema = z.enum(["stated_in_text", "visible_in_photo", "none"]);
export type DesireBrandSource = z.infer<typeof DesireBrandSourceSchema>;

export const DesireBrandTierSchema = z.enum(["cult_designer", "respected_brand", "mass_market", "unbranded"]);
export type DesireBrandTier = z.infer<typeof DesireBrandTierSchema>;

export const DesireRetailValueBandSchema = z.enum(["under_30", "30_to_150", "150_to_500", "over_500", "unknown"]);
export type DesireRetailValueBand = z.infer<typeof DesireRetailValueBandSchema>;

export const DesireFixPayoffSchema = z.enum([
  "not_applicable",
  "easy_high_roi",
  "weekend_project",
  "parts_harvest",
  "low_roi_junk"
]);
export type DesireFixPayoff = z.infer<typeof DesireFixPayoffSchema>;

export const DesireColorMoodSchema = z.enum(["warm_natural", "cool_monochrome", "earth_organic", "bold_pop", "neutral", "mixed"]);
export type DesireColorMood = z.infer<typeof DesireColorMoodSchema>;

export const DesirePhotoClaritySchema = z.enum(["poor", "legible", "clear"]);
export type DesirePhotoClarity = z.infer<typeof DesirePhotoClaritySchema>;

export const DesireScarcityFeelSchema = z.enum(["commonplace", "uncommon", "rare_find", "one_of_a_kind"]);
export type DesireScarcityFeel = z.infer<typeof DesireScarcityFeelSchema>;

export const DesireAppealBreadthSchema = z.enum(["crowd_pleaser", "taste_specific", "hyper_niche"]);
export type DesireAppealBreadth = z.infer<typeof DesireAppealBreadthSchema>;

export const DesireLifeChapterSchema = z.enum([
  "moving_in", "new_baby", "home_office_upgrade", "hosting",
  "small_space", "weekend_maker", "plant_parent", "pet_owner"
]);
export type DesireLifeChapter = z.infer<typeof DesireLifeChapterSchema>;

export const DesireApartmentFootprintSchema = z.enum(["shelf_or_drawer", "small_space_friendly", "standard", "oversized_statement"]);
export type DesireApartmentFootprint = z.infer<typeof DesireApartmentFootprintSchema>;

/** Soft quality signals — soft-demote in feed ranking and feed the JEV
 * capability corpus; NEVER a rejection or verdict alteration. */
export const DesireQualityFlagSchema = z.enum(["expired_or_disposal", "stock_photo_only", "mostly_trash_lot"]);
export type DesireQualityFlag = z.infer<typeof DesireQualityFlagSchema>;

export const DesireEscalationFlagSchema = z.enum(["brand_comp_check"]);
export type DesireEscalationFlag = z.infer<typeof DesireEscalationFlagSchema>;

export const SupplyDesireProfileSchema = z.strictObject({
  schemaVersion: z.literal(2),

  // 0. Supply modality & agent actionability — isolates consumables/ephemera
  // today (no "does a pregnancy test work") and pre-wires "everything free".
  supplyModality: DesireSupplyModalitySchema,
  agentActionable: DesireAgentActionableSchema,

  // 1. Craft & maker — replaces JEV's modal-collapsed craft_tier.
  craftTier: DesireCraftTierSchema,
  brand: z.string().max(80).nullable(),
  brandModel: z.string().max(80).nullable(),
  brandSource: DesireBrandSourceSchema,
  brandTier: DesireBrandTierSchema,

  // 2. Value & arbitrage — "Deal Shock" + fixer ROI.
  retailValueBand: DesireRetailValueBandSchema,
  /** 0 = ordinary, 1 = nice score, 2 = major find, 3 = holy grail. Live
   * calibration: only Bose/65" TV/Leesa/Pottery Barn hit 3 in the corpus. */
  dealShock: z.number().int().min(0).max(3),
  fixPayoff: DesireFixPayoffSchema,

  // 3. Aesthetic & visual — the dims JEV was offloaded from.
  /** EMPTY for purely utilitarian items (~67-83% of listings) — never force
   * modern_contemporary onto tools/electronics/mattresses. Max 2. */
  aestheticStyles: z.array(DesireAestheticStyleSchema).max(2),
  colorMood: DesireColorMoodSchema,
  /** Editorial attractiveness 0–3 — distinct from photo legibility. */
  visualAppeal: z.number().int().min(0).max(3),
  photoClarity: DesirePhotoClaritySchema,
  /** Real cover pick from the 2x2 contact sheet (0..photoCount-1). */
  heroPhotoIndex: z.number().int().min(0).max(3).default(0),
  /** 3–5 concise snake_case descriptors. */
  vibeTags: z.array(z.string().max(40)).max(5),
  /** 15–20 word literal visual description — the eyes for future LLM lenses. */
  visualSummary: z.string().max(220),

  // 4. Serendipity & delight.
  /** Novelty/surprise/conversation-piece score 0–3. Live calibration: only
   * the 1960s traffic light and the 65" TV hit 3. */
  scrollStopper: z.number().int().min(0).max(3),
  scarcityFeel: DesireScarcityFeelSchema,
  appealBreadth: DesireAppealBreadthSchema,

  // 5. Space & pairing context.
  roomContexts: z.array(DesireRoomContextSchema).max(3),
  lifeChapters: z.array(DesireLifeChapterSchema).max(3),
  apartmentFootprint: DesireApartmentFootprintSchema,
  pairingTags: z.array(z.string().max(50)).max(2),

  // 6. Editorial micro-copy, soft quality flags & optional escalation.
  /** 6–10 word crisp card subtitle. NEVER claims "working"/"functioning"
   * when JEV reports function_unstated — the probe caught this hallucination. */
  pickerHook: z.string().max(110),
  /** null when dealShock=0 && scrollStopper=0 && visualAppeal<=1 (conditional
   * verbosity — measured ~25% output-token saving on the dull half). */
  whyNotable: z.string().max(220).nullable(),
  qualityFlags: z.array(DesireQualityFlagSchema).max(2),
  escalationFlags: z.array(DesireEscalationFlagSchema).max(1),

  // 7. Optional Specialist Appraiser enrichment (auto Tier 2, top ~10-15%).
  escalation: z.strictObject({
    modelName: z.string().max(120).optional(),
    verifiedRetailLowCents: z.number().int().nonnegative().optional(),
    verifiedRetailHighCents: z.number().int().nonnegative().optional(),
    dealShockConfirmed: z.boolean().optional(),
    escalatedAt: z.iso.datetime()
  }).optional()
});
export type SupplyDesireProfile = z.infer<typeof SupplyDesireProfileSchema>;

/** The countable subset mirrored into GIN-indexed `listings.attrs` —
 * everything feed filters and the Taste Ledger count on. Prose fields
 * (pickerHook/whyNotable/visualSummary/pairingTags) stay column-only. */
export const DESIRE_MIRROR_ATTR_KEYS = [
  "supplyModality", "craftTier", "brand", "brandSource", "brandTier",
  "retailValueBand", "dealShock", "fixPayoff", "aestheticStyles", "colorMood",
  "visualAppeal", "scrollStopper", "scarcityFeel", "appealBreadth",
  "roomContexts", "lifeChapters", "apartmentFootprint", "vibeTags",
  "qualityFlags", "heroPhotoIndex"
] as const;
