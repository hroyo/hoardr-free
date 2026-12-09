import { classifyCatalogItemType, type CatalogItemType } from "@hoardr/contracts";

/**
 * Countable Taste Ledger — pure document logic for `taste_profiles`.
 *
 * The ledger only counts enumerable tags ("dimension:value") so taste signals
 * accumulate instead of diffusing through free text. Tag dimensions come from
 * the catalog spine (canonical_category/subcategory derived from itemType,
 * era_style, material, brand) plus additive extraction fields when they exist
 * (style/craft/color/silhouette/finish/cleanability/renovation_effort). All folds are
 * deterministic — the model extracts tags upstream; the ledger never interprets.
 */

export type PassReason = "not_my_style" | "too_far_or_heavy" | "bad_condition" | "already_have" | "other";
export type MatchOutcomeKind = "passed" | "claimed" | "dropped_stale" | "expired";

export type TasteTagWeight = {
  pos: number;
  neg: number;
  lastSeenAt: string;
  exemplarListingIds: string[];
  /** already_have saturation — recorded without penalizing taste */
  sat?: number;
};

export type TasteSignal = {
  kind: "pile_tap" | "pile_gem" | "match_outcome" | "want_declared" | "agent_edit";
  listingId?: string;
  shownListingIds?: string[];
  matchId?: string;
  outcome?: string;
  reason?: string;
  tags?: string[];
  /** agent_edit audit — which keys were set/deleted and the human's stated reason */
  changedKeys?: string[];
  note?: string;
  ts: string;
};

export type TasteProfileDocument = {
  physicsJson: Record<string, unknown>;
  tagWeightsJson: Record<string, TasteTagWeight>;
  constitutionJson: Record<string, unknown>;
  signalsJson: TasteSignal[];
  /** max processed pile-event timestamp (epoch ms, stringified) — flush idempotency */
  updatedSignalCursor: string | null;
};

export const MAX_TASTE_SIGNALS = 200;
const MAX_TAG_EXEMPLARS = 8;

/** Dimensions a style-reasoned pass may penalize — never the coarse category. */
const STYLE_TAG_DIMENSIONS = new Set([
  "subcategory", "era_style", "material", "brand",
  "style", "craft", "color", "silhouette", "finish", "cleanability", "renovation_effort"
]);

export function emptyTasteProfile(): TasteProfileDocument {
  return { physicsJson: {}, tagWeightsJson: {}, constitutionJson: {}, signalsJson: [], updatedSignalCursor: null };
}

/**
 * Map a listing's catalog `attrs` (or full `catalog_projection.attrs`) to its
 * enumerable tag keys. Unknown/absent facets contribute nothing — the ledger
 * only counts what extraction evidenced.
 */
export function countableTags(attrs: Record<string, unknown> | null | undefined): string[] {
  if (!attrs || typeof attrs !== "object") return [];
  const tags = new Set<string>();
  const itemType = typeof attrs.itemType === "string" ? attrs.itemType : undefined;
  if (itemType && itemType !== "miscellaneous") {
    const { canonicalCategory, subcategory } = classifyCatalogItemType(itemType as CatalogItemType);
    tags.add(`canonical_category:${canonicalCategory}`);
    if (subcategory) tags.add(`subcategory:${subcategory}`);
  }
  const scalar = (dimension: string, key: string) => {
    const value = attrs[key];
    if (typeof value === "string" && value.length > 0 && value !== "unknown") tags.add(`${dimension}:${value}`);
  };
  scalar("material", "material");
  scalar("cleanability", "cleanability");
  scalar("renovation_effort", "renovationEffort");
  // Dormant open-vocabulary facets — nothing in the closed-spine projection
  // emits these yet. They are producer-pass-owned future vocabulary
  // (TASTE_MATCH_ENGINE §8); eval corpora inject them deliberately to exercise
  // the open surface, so the readers stay wired for when the producer lands.
  scalar("era_style", "eraStyle");
  scalar("brand", "brand");
  for (const key of ["style", "craft", "color", "silhouette", "finish"]) {
    const value = attrs[key];
    if (typeof value === "string" && value.length > 0 && value !== "unknown") tags.add(`${key}:${value}`);
  }
  return [...tags];
}

function dimensionOf(tag: string): string {
  return tag.slice(0, tag.indexOf(":"));
}

function foldTags(
  doc: TasteProfileDocument,
  tags: string[],
  delta: { pos?: number; neg?: number; sat?: number },
  at: string,
  exemplarListingId?: string
): void {
  for (const tag of tags) {
    const weight = doc.tagWeightsJson[tag] ?? { pos: 0, neg: 0, lastSeenAt: at, exemplarListingIds: [] };
    weight.pos += delta.pos ?? 0;
    weight.neg += delta.neg ?? 0;
    weight.sat = (weight.sat ?? 0) + (delta.sat ?? 0);
    weight.lastSeenAt = at;
    if (exemplarListingId && !weight.exemplarListingIds.includes(exemplarListingId)) {
      weight.exemplarListingIds = [...weight.exemplarListingIds.slice(-(MAX_TAG_EXEMPLARS - 1)), exemplarListingId];
    }
    doc.tagWeightsJson[tag] = weight;
  }
}

function appendSignal(doc: TasteProfileDocument, signal: TasteSignal): void {
  doc.signalsJson = [...doc.signalsJson.slice(-(MAX_TASTE_SIGNALS - 1)), signal];
}

function styleTags(tags: string[]): string[] {
  return tags.filter((tag) => STYLE_TAG_DIMENSIONS.has(dimensionOf(tag)));
}

/** Same match outcome must never fold twice — guard on an identical logged signal. */
function alreadyLoggedOutcome(doc: TasteProfileDocument, matchId: string, outcome: string): boolean {
  return doc.signalsJson.some((signal) => signal.kind === "match_outcome" && signal.matchId === matchId && signal.outcome === outcome);
}

export type PileSignalInput = {
  listingId?: string | undefined;
  shownListingIds?: string[] | undefined;
  category?: string | undefined;
  gem?: boolean | undefined;
  /** epoch ms from the device */
  ts: number;
};

/**
 * Fold one device pile event. Positive-only learning: a tap is +1 on the
 * tapped listing's tags (+2 for a 💎). shownListingIds are logged as
 * context (seen-but-not-dug contrast evidence), never folded negatively —
 * a skipped card is weak evidence the user may simply not have seen.
 * Returns false when the event is at/before the cursor (replay-safe).
 */
export function applyPileSignal(doc: TasteProfileDocument, event: PileSignalInput, tags: string[]): boolean {
  const cursor = doc.updatedSignalCursor === null ? 0 : Number(doc.updatedSignalCursor);
  if (event.ts <= cursor) return false;
  const at = new Date(event.ts).toISOString();
  if (event.listingId && tags.length > 0) {
    foldTags(doc, tags, { pos: event.gem ? 2 : 1 }, at, event.listingId);
  } else if (event.gem && event.category) {
    foldTags(doc, [`canonical_category:${event.category}`], { pos: 2 }, at);
  }
  appendSignal(doc, {
    kind: event.gem ? "pile_gem" : "pile_tap",
    ...(event.listingId ? { listingId: event.listingId } : {}),
    ...(event.shownListingIds?.length ? { shownListingIds: event.shownListingIds } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ts: at
  });
  doc.updatedSignalCursor = String(event.ts);
  return true;
}

/**
 * Fold a reasoned match outcome into the ledger. Reason routing is the whole
 * point: style reasons touch style/leaf tags only, physics reasons tighten
 * physics dials only, saturation records without penalizing, and stale/expired
 * writes nothing but the signal log.
 */
export function applyMatchOutcome(
  doc: TasteProfileDocument,
  input: { matchId: string; outcome: MatchOutcomeKind; reason?: PassReason | undefined; listingId: string; tags: string[]; at: string }
): boolean {
  if (alreadyLoggedOutcome(doc, input.matchId, input.outcome)) return false;
  const { outcome, reason } = input;
  if (outcome === "claimed") {
    foldTags(doc, input.tags, { pos: 6 }, input.at, input.listingId);
  } else if (outcome === "passed") {
    if (reason === "not_my_style" || reason === "other") {
      foldTags(doc, styleTags(input.tags), { neg: 3 }, input.at, input.listingId);
    } else if (reason === "too_far_or_heavy") {
      const bias = typeof doc.physicsJson.logisticsBias === "number" ? doc.physicsJson.logisticsBias : 0;
      doc.physicsJson.logisticsBias = Math.min(0.5, bias + 0.05);
    } else if (reason === "bad_condition") {
      const bias = typeof doc.physicsJson.conditionBias === "number" ? doc.physicsJson.conditionBias : 0;
      doc.physicsJson.conditionBias = Math.min(0.5, bias + 0.05);
    } else if (reason === "already_have") {
      foldTags(doc, input.tags.filter((tag) => dimensionOf(tag) === "canonical_category"), { sat: 1 }, input.at, input.listingId);
    } else {
      foldTags(doc, styleTags(input.tags), { neg: 1 }, input.at, input.listingId);
    }
  }
  appendSignal(doc, {
    kind: "match_outcome",
    matchId: input.matchId,
    outcome,
    ...(reason ? { reason } : {}),
    listingId: input.listingId,
    ...(input.tags.length > 0 ? { tags: input.tags } : {}),
    ts: input.at
  });
  return true;
}

/** A declared want is explicit positive evidence on its taxonomy tag. */
export function applyWantDeclared(doc: TasteProfileDocument, input: { category?: string | undefined; at: string }): void {
  if (input.category) {
    foldTags(doc, [`canonical_category:${input.category.toLowerCase()}`], { pos: 2 }, input.at);
  }
  appendSignal(doc, { kind: "want_declared", ...(input.category ? { tags: [`canonical_category:${input.category.toLowerCase()}`] } : {}), ts: input.at });
}

/**
 * Direct agent/human profile correction ("I only have a Honda Fit",
 * "no IKEA flatpack"). Shallow-merges into physicsJson / constitutionJson —
 * `null` deletes a key — and logs an auditable signal so taste changes are
 * never buried in chat history. Returns false when nothing changed.
 */
export function applyAgentEdit(
  doc: TasteProfileDocument,
  input: {
    physics?: Record<string, unknown> | undefined;
    constitution?: Record<string, unknown> | undefined;
    note?: string | undefined;
    at: string;
  }
): boolean {
  const changedKeys: string[] = [];
  for (const [section, patch] of [["physics", input.physics], ["constitution", input.constitution]] as const) {
    if (!patch) continue;
    const target = section === "physics" ? doc.physicsJson : doc.constitutionJson;
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        if (key in target) { delete target[key]; changedKeys.push(`-${section}.${key}`); }
      } else if (target[key] !== value) {
        target[key] = value;
        changedKeys.push(`${section}.${key}`);
      }
    }
  }
  if (changedKeys.length === 0 && !input.note) return false;
  appendSignal(doc, {
    kind: "agent_edit",
    ...(changedKeys.length > 0 ? { changedKeys } : {}),
    ...(input.note ? { note: input.note.slice(0, 500) } : {}),
    ts: input.at
  });
  return changedKeys.length > 0;
}
