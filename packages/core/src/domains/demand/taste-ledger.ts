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
/** Browse-side reasons — the match vocabulary plus `lacks_context` ("no fireplace"). */
export type FeedPassReason = PassReason | "lacks_context";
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
  kind: "pile_tap" | "pile_gem" | "match_outcome" | "want_declared" | "agent_edit" | "feed_interaction" | "feed_undo";
  listingId?: string;
  shownListingIds?: string[];
  matchId?: string;
  outcome?: string;
  reason?: string;
  tags?: string[];
  /** feed_interaction replay record — enough to recompute (and undo) the fold */
  feed?: {
    kind: FeedInteractionKind;
    reason?: FeedPassReason | undefined;
    contextTags?: string[] | undefined;
    dependencyClass?: FeedDependencyClass | undefined;
    satEligible?: boolean | undefined;
    undone?: boolean | undefined;
  };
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
  "style", "craft", "color", "silhouette", "finish", "cleanability", "renovation_effort",
  // Desire-mirror taste dims (SERENDIPITY feed Slice 2) — facets of what the
  // item *is like*, so "not my style" may demote them.
  "aesthetic_styles", "craft_tier", "color_mood", "vibe"
]);

export function emptyTasteProfile(): TasteProfileDocument {
  return { physicsJson: {}, tagWeightsJson: {}, constitutionJson: {}, signalsJson: [], updatedSignalCursor: null };
}

/** Re-exported from the shared core-level vocabulary — the single
 * source both `domains/demand` (folds) and `domains/feed` (ranking) count
 * on; keeping it outside a domain avoids a cross-domain import. */
export { countableTags } from "../../read-models/taste-tags.js";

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

/* ------------------------------------------------------------------ */
/* Feed browse interactions — plan 21 Slice 2.                          */
/* ------------------------------------------------------------------ */

export type FeedInteractionKind = "open" | "steer_more" | "save" | "unsave" | "pass" | "claim";
export type FeedDependencyClass = "standalone" | "accessory_of" | "consumable_for";

/**
 * One applied ledger write — the receipt the client renders verbatim. `label`
 * is the server-owned canonical phrasing: clients must never invent lesson
 * copy or leak raw `dimension:value` keys.
 */
export type AppliedFold = {
  kind: "tag" | "fact";
  /** ledger key — tag (`style:mid_century`) or fact path (`physics.lacks:fireplace`) */
  key: string;
  delta?: { pos?: number; neg?: number; sat?: number };
  value?: unknown;
  label: string;
};

export type FeedInteractionInput = {
  kind: FeedInteractionKind;
  listingId: string;
  /** countableTags(listing.attrs) — resolved by the caller */
  tags: string[];
  reason?: FeedPassReason | undefined;
  /** requirement tags the item declares (fireplace, kiln…) — drives lacks/owns */
  contextTags?: string[] | undefined;
  dependencyClass?: FeedDependencyClass | undefined;
  /** caller-resolved: may this category saturate on claim? chairs pluralize; consumables never saturate */
  satEligible?: boolean | undefined;
  at: string;
};

/** Inferred-ownership strength tiers — consumable claims are the strongest
 * inferrable signal (a refill is useless without the parent object). */
const OWNS_STRENGTH: Record<Exclude<FeedDependencyClass, "standalone">, number> = {
  consumable_for: 0.9,
  accessory_of: 0.5
};

const MAX_BIAS = 0.5;
const BIAS_STEP = 0.05;

function humanTagLabel(tag: string): string {
  return tag.slice(tag.indexOf(":") + 1).replace(/_/g, " ");
}

function bumpBias(doc: TasteProfileDocument, key: "logisticsBias" | "conditionBias", delta: number): AppliedFold {
  const current = typeof doc.physicsJson[key] === "number" ? (doc.physicsJson[key] as number) : 0;
  const next = Math.max(0, Math.min(MAX_BIAS, current + delta));
  doc.physicsJson[key] = next;
  const label = key === "logisticsBias" ? "learned: prefers easier pickups" : "learned: stricter about condition";
  return { kind: "fact", key: `physics.${key}`, value: next, label };
}

function setLacks(doc: TasteProfileDocument, tags: string[], value: string | number, verb: "learned" | "suspects"): AppliedFold[] {
  const lacks = { ...((doc.physicsJson.lacks as Record<string, unknown> | undefined) ?? {}) };
  const owns = { ...((doc.physicsJson.owns as Record<string, unknown> | undefined) ?? {}) };
  const folds: AppliedFold[] = [];
  for (const tag of tags) {
    lacks[tag] = value;
    delete owns[tag]; // declared lacks always overrides inferred owns
    folds.push({ kind: "fact", key: `physics.lacks:${tag}`, value, label: `${verb}: no ${humanTagLabel(`x:${tag}`)}` });
  }
  doc.physicsJson.lacks = lacks;
  doc.physicsJson.owns = owns;
  return folds;
}

function setOwns(doc: TasteProfileDocument, tags: string[], strength: number, at: string): AppliedFold[] {
  const lacks = (doc.physicsJson.lacks as Record<string, unknown> | undefined) ?? {};
  const owns = { ...((doc.physicsJson.owns as Record<string, unknown> | undefined) ?? {}) };
  const folds: AppliedFold[] = [];
  for (const tag of tags) {
    if (tag in lacks) continue; // a declared lack vetoes the inference outright
    owns[tag] = strength;
    folds.push({ kind: "fact", key: `physics.owns:${tag}`, value: strength, label: `suspects: you have ${humanTagLabel(`x:${tag}`)}` });
  }
  doc.physicsJson.owns = owns;
  return folds;
}

/**
 * Compute the fold spec for a browse interaction — shared by apply and undo so
 * the inverse is always the routing's exact mirror. `invert` negates.
 */
function feedFoldSpec(doc: TasteProfileDocument, input: FeedInteractionInput): { tagDelta: { pos?: number; neg?: number; sat?: number }; tags: string[]; facts: AppliedFold[] } {
  const facts: AppliedFold[] = [];
  let tags: string[] = [];
  let tagDelta: { pos?: number; neg?: number; sat?: number } = {};
  switch (input.kind) {
    case "open":
      tags = input.tags; tagDelta = { pos: 2 }; break;
    case "steer_more":
      tags = input.tags; tagDelta = { pos: 1 }; break;
    case "save":
      tags = input.tags; tagDelta = { pos: 3 }; break;
    case "unsave":
      break; // milestone only — reconsidering isn't a lesson either way
    case "claim": {
      tags = input.tags; tagDelta = { pos: 6 };
      if (input.satEligible !== false) {
        tagDelta.sat = 1; // applied to category/subcategory tags below
      }
      break;
    }
    case "pass":
      if (input.reason === "not_my_style") { tags = styleTags(input.tags); tagDelta = { neg: 3 }; }
      else if (input.reason === "other") { tags = styleTags(input.tags); tagDelta = { neg: 1 }; }
      else if (input.reason === "already_have") { tags = input.tags.filter((t) => dimensionOf(t) === "canonical_category" || dimensionOf(t) === "subcategory"); tagDelta = { sat: 1 }; }
      break; // too_far_or_heavy / bad_condition / lacks_context are facts; silent pass folds nothing
  }
  return { tagDelta, tags, facts };
}

/**
 * Fold one browse-side interaction into the ledger. Routing mirrors the match
 * vocabulary with two additions: `lacks_context` writes declared facts into
 * `physicsJson.lacks`, and claims on dependent items write *suspected* owns
 * (`physicsJson.owns`, strength-tiered — declared lacks always override).
 * A silent pass folds nothing: "not this one" is not "less like this."
 * Returns the applied folds — the response's receipt.
 */
export function applyFeedInteraction(doc: TasteProfileDocument, input: FeedInteractionInput): AppliedFold[] {
  const folds: AppliedFold[] = [];
  const spec = feedFoldSpec(doc, input);

  if (input.kind === "claim") {
    const CLAIM_POS = 6;
    const satTags = input.satEligible !== false
      ? input.tags.filter((t) => dimensionOf(t) === "canonical_category" || dimensionOf(t) === "subcategory")
      : [];
    const satSet = new Set(satTags);
    const plainTags = input.tags.filter((t) => !satSet.has(t));
    if (plainTags.length > 0) foldTags(doc, plainTags, { pos: CLAIM_POS }, input.at, input.listingId);
    if (satTags.length > 0) foldTags(doc, satTags, { pos: CLAIM_POS, sat: 1 }, input.at, input.listingId);
    for (const t of plainTags) folds.push({ kind: "tag", key: t, delta: { pos: CLAIM_POS }, label: `+${CLAIM_POS} ${humanTagLabel(t)}` });
    for (const t of satTags) folds.push({ kind: "tag", key: t, delta: { pos: CLAIM_POS, sat: 1 }, label: `knows: you have one of these (${humanTagLabel(t)})` });
    if (input.dependencyClass && input.dependencyClass !== "standalone" && input.contextTags?.length) {
      folds.push(...setOwns(doc, input.contextTags, OWNS_STRENGTH[input.dependencyClass], input.at));
    }
  } else if (input.kind === "pass" && input.reason === "too_far_or_heavy") {
    folds.push(bumpBias(doc, "logisticsBias", BIAS_STEP));
  } else if (input.kind === "pass" && input.reason === "bad_condition") {
    folds.push(bumpBias(doc, "conditionBias", BIAS_STEP));
  } else if (input.kind === "pass" && input.reason === "lacks_context" && input.contextTags?.length) {
    folds.push(...setLacks(doc, input.contextTags, input.at, "learned"));
  } else if (spec.tags.length > 0) {
    foldTags(doc, spec.tags, spec.tagDelta, input.at, input.listingId);
    for (const t of spec.tags) folds.push({ kind: "tag", key: t, delta: spec.tagDelta, label: foldLabel(spec.tagDelta, t) });
  }

  appendSignal(doc, {
    kind: "feed_interaction",
    listingId: input.listingId,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.tags.length > 0 ? { tags: input.tags } : {}),
    feed: {
      kind: input.kind,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.contextTags?.length ? { contextTags: input.contextTags } : {}),
      ...(input.dependencyClass ? { dependencyClass: input.dependencyClass } : {}),
      ...(input.satEligible !== undefined ? { satEligible: input.satEligible } : {})
    },
    ts: input.at
  });
  return folds;
}

function foldLabel(delta: { pos?: number; neg?: number; sat?: number }, tag: string): string {
  const name = humanTagLabel(tag);
  if (delta.sat) return `knows: you have one of these (${name})`;
  const sign = delta.neg ? `−${delta.neg}` : `+${delta.pos ?? 0}`;
  return `${sign} ${name}`;
}

/**
 * Reverse the most recent un-undone feed interaction for a listing — the
 * strip's undo. Recomputes the original fold spec from the logged signal and
 * negates it; facts written (lacks/owns) are deleted. Returns the reversal
 * record — empty when nothing applied, so the honest receipt is "already
 * forgot" rather than a phantom −1.
 */
export function applyFeedUndo(doc: TasteProfileDocument, input: { listingId: string; at: string }): AppliedFold[] {
  const signal = [...doc.signalsJson].reverse().find((s) => s.kind === "feed_interaction" && s.listingId === input.listingId && s.feed && !s.feed.undone);
  if (!signal?.feed) return [];
  signal.feed.undone = true;
  const folds: AppliedFold[] = [];
  const spec = feedFoldSpec(doc, {
    kind: signal.feed.kind,
    listingId: input.listingId,
    tags: signal.tags ?? [],
    reason: signal.feed.reason,
    contextTags: signal.feed.contextTags,
    dependencyClass: signal.feed.dependencyClass,
    satEligible: signal.feed.satEligible,
    at: input.at
  });
  // Inverse tag folds
  const inverse = (d: { pos?: number; neg?: number; sat?: number }) => ({ ...(d.pos ? { pos: -d.pos } : {}), ...(d.neg ? { neg: -d.neg } : {}), ...(d.sat ? { sat: -d.sat } : {}) });
  if (spec.tags.length > 0) {
    const satTags = signal.feed.kind === "claim" && signal.feed.satEligible !== false
      ? spec.tags.filter((t) => dimensionOf(t) === "canonical_category" || dimensionOf(t) === "subcategory")
      : [];
    const satSet = new Set(satTags);
    const plainTags = spec.tags.filter((t) => !satSet.has(t));
    const invPos = { ...(spec.tagDelta.pos ? { pos: -spec.tagDelta.pos } : {}), ...(spec.tagDelta.neg ? { neg: -spec.tagDelta.neg } : {}) };
    if (plainTags.length > 0) foldTags(doc, plainTags, invPos, input.at);
    if (satTags.length > 0) foldTags(doc, satTags, { ...invPos, ...(spec.tagDelta.sat ? { sat: -spec.tagDelta.sat } : {}) }, input.at);
    for (const t of spec.tags) {
      const base = { ...(spec.tagDelta.pos ? { pos: -spec.tagDelta.pos } : {}), ...(spec.tagDelta.neg ? { neg: -spec.tagDelta.neg } : {}) };
      folds.push({ kind: "tag", key: t, delta: satSet.has(t) && spec.tagDelta.sat ? { ...base, sat: -spec.tagDelta.sat } : base, label: `unlearned: ${humanTagLabel(t)}` });
    }
  }
  // Inverse facts — delete the keys the interaction wrote
  const phys = doc.physicsJson;
  if (signal.feed.reason === "too_far_or_heavy") {
    const cur = typeof phys.logisticsBias === "number" ? (phys.logisticsBias as number) : 0;
    phys.logisticsBias = Math.max(0, cur - BIAS_STEP);
    folds.push({ kind: "fact", key: "physics.logisticsBias", value: phys.logisticsBias, label: "forgot that" });
  } else if (signal.feed.reason === "bad_condition") {
    const cur = typeof phys.conditionBias === "number" ? (phys.conditionBias as number) : 0;
    phys.conditionBias = Math.max(0, cur - BIAS_STEP);
    folds.push({ kind: "fact", key: "physics.conditionBias", value: phys.conditionBias, label: "forgot that" });
  } else if (signal.feed.reason === "lacks_context") {
    const lacks = { ...((phys.lacks as Record<string, unknown> | undefined) ?? {}) };
    for (const tag of signal.feed.contextTags ?? []) { delete lacks[tag]; folds.push({ kind: "fact", key: `physics.lacks:${tag}`, label: `forgot: ${humanTagLabel(`x:${tag}`)}` }); }
    phys.lacks = lacks;
  }
  if (signal.feed.kind === "claim" && (signal.feed.dependencyClass === "accessory_of" || signal.feed.dependencyClass === "consumable_for")) {
    const owns = { ...((phys.owns as Record<string, unknown> | undefined) ?? {}) };
    for (const tag of signal.feed.contextTags ?? []) { delete owns[tag]; folds.push({ kind: "fact", key: `physics.owns:${tag}`, label: `forgot: ${humanTagLabel(`x:${tag}`)}` }); }
    phys.owns = owns;
  }
  appendSignal(doc, { kind: "feed_undo", listingId: input.listingId, ts: input.at });
  return folds;
}
