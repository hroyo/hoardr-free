import { z } from "zod";
import { BundleIdSchema, IdempotencyKeySchema, ListingIdSchema, MatchIdSchema, UserIdSchema, WantIdSchema } from "../ids.js";

export const WantStatusSchema = z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]);
export type WantStatus = z.infer<typeof WantStatusSchema>;

export const MandateSchema = z.object({
  pickupWindows: z.array(z.object({
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime()
  })).default([]),
  maxDistanceMeters: z.number().int().positive().optional(),
  conditionFloor: z.enum(["new", "like_new", "good", "fair", "poor", "unknown"]).optional(),
  autoCommitMaxPriceCents: z.number().int().nonnegative().default(0),
  escalationChannel: z.enum(["push", "email", "webhook", "none"]).default("push"),
  exclusions: z.array(z.string().min(1)).default([])
}).catchall(z.unknown());
export type Mandate = z.infer<typeof MandateSchema>;

export const WantSchema = z.object({
  id: WantIdSchema,
  userId: UserIdSchema,
  query: z.string().min(1),
  category: z.string().min(1).optional(),
  status: WantStatusSchema,
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]),
  maxPriceCents: z.number().int().nonnegative().default(0),
  mandateJson: MandateSchema,
  bundleId: BundleIdSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Want = z.infer<typeof WantSchema>;

export const MatchStatusSchema = z.enum([
  "CANDIDATE",
  "REVALIDATING",
  "ALERTED",
  "DROPPED_STALE",
  "CLAIM_PENDING",
  "PASSED",
  "EXPIRED"
]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const MatchSchema = z.object({
  id: MatchIdSchema,
  wantId: WantIdSchema,
  listingId: ListingIdSchema,
  status: MatchStatusSchema,
  score: z.number().min(0).max(1),
  worthExplanation: z.string().min(1),
  distanceMeters: z.number().int().nonnegative().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Match = z.infer<typeof MatchSchema>;

export const DeclareWantInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  userId: UserIdSchema,
  query: z.string().min(1),
  category: z.string().min(1).optional(),
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).default("picky"),
  maxPriceCents: z.number().int().nonnegative().default(0),
  mandateJson: MandateSchema,
  bundleId: BundleIdSchema.optional()
});
export type DeclareWantInput = z.infer<typeof DeclareWantInputSchema>;

export const DeclareWantResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  want: WantSchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type DeclareWantResult = z.infer<typeof DeclareWantResultSchema>;

// ---- Projects (want bundles) — plan 19: life-chapter demand containers ----

export const ProjectStatusSchema = z.enum(["ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const StrictnessTierSchema = z.enum(["chill", "picky", "full_raccoon"]);
export type StrictnessTier = z.infer<typeof StrictnessTierSchema>;

export const ProjectConstraintsSchema = z.object({
  styleNotes: z.string().max(500).optional(),
  exclusions: z.array(z.string().min(1).max(120)).max(20).default([]),
  maxSizeClass: z.string().min(1).optional(),
  targetDate: z.iso.date().optional()
}).catchall(z.unknown());
export type ProjectConstraints = z.infer<typeof ProjectConstraintsSchema>;

export const WantBundleSchema = z.object({
  id: BundleIdSchema,
  userId: UserIdSchema,
  title: z.string().min(1),
  goalPrompt: z.string().default(""),
  status: ProjectStatusSchema,
  areaLabel: z.string().min(1).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).default(15),
  strictnessTier: StrictnessTierSchema,
  constraintsJson: ProjectConstraintsSchema,
  threadId: z.string().min(1).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type WantBundle = z.infer<typeof WantBundleSchema>;
export { WantBundleSchema as ProjectSchema };
export type Project = WantBundle;

export const ProjectBlueprintItemSchema = z.object({
  query: z.string().min(1).max(200),
  category: z.string().min(1).max(80).optional(),
  note: z.string().max(300).optional(),
  selected: z.boolean().default(true)
});
export type ProjectBlueprintItem = z.infer<typeof ProjectBlueprintItemSchema>;

export const ProjectBlueprintSchema = z.object({
  title: z.string().min(1).max(120),
  areaLabel: z.string().min(1).max(160).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).optional(),
  strictnessTier: StrictnessTierSchema.default("picky"),
  constraints: ProjectConstraintsSchema,
  items: z.array(ProjectBlueprintItemSchema).min(1).max(24)
});
export type ProjectBlueprint = z.infer<typeof ProjectBlueprintSchema>;

export const CreateProjectInputSchema = z.object({
  // Optional — the API derives its own idempotency key from the header when
  // the caller does not supply one; embedded in the schema only so MCP/agent
  // callers can make retries safe end-to-end.
  idempotencyKey: IdempotencyKeySchema.optional(),
  title: z.string().min(1).max(120),
  goalPrompt: z.string().max(4_000).default(""),
  areaLabel: z.string().min(1).max(160).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).optional(),
  strictnessTier: StrictnessTierSchema.default("picky"),
  constraintsJson: ProjectConstraintsSchema.optional(),
  threadId: z.string().min(1).optional(),
  items: z.array(ProjectBlueprintItemSchema.omit({ selected: true })).max(24).default([])
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateProjectInputSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  status: ProjectStatusSchema.optional(),
  areaLabel: z.string().min(1).max(160).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).optional(),
  strictnessTier: StrictnessTierSchema.optional(),
  constraintsJson: ProjectConstraintsSchema.optional(),
  propagateToWants: z.boolean().default(false)
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>;

/** Tab-2 index card summary — project + progress + live pick previews. */
export const ProjectSummaryViewSchema = z.object({
  project: WantBundleSchema,
  totalItems: z.number().int().nonnegative(),
  filledItems: z.number().int().nonnegative(),
  watchingItems: z.number().int().nonnegative(),
  activeMatchCount: z.number().int().nonnegative(),
  previewPhotos: z.array(z.string().url()).max(3).default([])
});
export type ProjectSummaryView = z.infer<typeof ProjectSummaryViewSchema>;

// ---- Taste profile read/write surface — plan 19 Tab 4 Settings ----

/** Mirrors the ledger keys consumed by `userLedgerFor` in the demand service —
 * the settings UI writes the exact vocabulary the scorer reads. */
export const TastePhysicsSchema = z.object({
  vehicle: z.enum(["walk", "bike", "compact_car", "suv", "truck"]).optional(),
  carryCrew: z.enum(["solo", "partner", "helpers"]).optional(),
  stairsTolerance: z.enum(["none", "few_flights", "any"]).optional(),
  minCleanability: z.enum(["wipe_or_dishwasher", "machine_washable", "spot_or_steam_clean", "any"]).optional(),
  maxRenovationEffort: z.enum(["zero_work", "light_prep", "cosmetic_refresh", "functional_repair", "any"]).optional(),
  allowInsideHomeEntry: z.boolean().optional()
}).catchall(z.unknown());
export type TastePhysics = z.infer<typeof TastePhysicsSchema>;

export const TasteHomeAreaSchema = z.object({
  areaLabel: z.string().min(1).max(160).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(500).optional()
});
export type TasteHomeArea = z.infer<typeof TasteHomeAreaSchema>;

export const TasteConstitutionRuleSchema = z.object({
  key: z.string().min(1).max(80),
  value: z.string().min(1).max(300),
  provenance: z.string().max(80).optional()
});
export type TasteConstitutionRule = z.infer<typeof TasteConstitutionRuleSchema>;

export const TasteLedgerTagViewSchema = z.object({
  tag: z.string().min(1),
  pos: z.number().nonnegative(),
  neg: z.number().nonnegative()
});
export type TasteLedgerTagView = z.infer<typeof TasteLedgerTagViewSchema>;

export const TasteProfileViewSchema = z.object({
  strictnessTier: StrictnessTierSchema.default("picky"),
  physics: TastePhysicsSchema,
  homeArea: TasteHomeAreaSchema,
  constitutionRules: z.array(TasteConstitutionRuleSchema).default([]),
  topTags: z.array(TasteLedgerTagViewSchema).max(24).default([]),
  hasProfile: z.boolean()
});
export type TasteProfileView = z.infer<typeof TasteProfileViewSchema>;

export const UpdateTasteProfileInputSchema = z.object({
  strictnessTier: StrictnessTierSchema.optional(),
  physics: TastePhysicsSchema.optional(),
  homeArea: TasteHomeAreaSchema.optional(),
  setConstitutionRule: TasteConstitutionRuleSchema.optional(),
  removeConstitutionRuleKey: z.string().min(1).max(80).optional()
});
export type UpdateTasteProfileInput = z.infer<typeof UpdateTasteProfileInputSchema>;
