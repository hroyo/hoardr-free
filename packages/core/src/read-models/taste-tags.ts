import { classifyCatalogItemType, type CatalogItemType } from "@hoardr/contracts";

/** Shared taste-tag vocabulary — pure projection from catalog `attrs` (or
 * full `catalog_projection.attrs`) to the enumerable tag keys the ledger
 * counts and the feed ranks on. Unknown/absent facets contribute nothing —
 * the ledger only counts what extraction evidenced. Lives at core level
 * (not inside a domain) so both `domains/demand` (folds) and `domains/feed`
 * (ranking) consume the single source without a cross-domain import. */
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
  // Fulfillment facets (JEV audit §8) — produced since the 2026-12 battery
  // trim: handoff/environment compose from the stated-fact nouls.
  scalar("handoff", "handoffSetting");
  scalar("environment", "environmentExposure");
  scalar("photo_quality", "photoQuality");
  // Functional facets (functional-split graduation 2026-12-12) — the
  // decomposed renovation axes. not_specified counts: powered items whose
  // ads never say whether they work are a real retrieval cohort.
  scalar("functional_status", "functionalStatus");
  scalar("cosmetic_effort", "cosmeticEffort");
  // Tier-B JEV promotions (SERENDIPITY v2 §2) — room/fragility/setup context
  // now lands as first-class attrs.
  scalar("room_context", "roomContext");
  scalar("setup_hidden_cost", "setupHiddenCost");
  scalar("fragility", "fragility");
  if (Array.isArray(attrs.secondaryRoomContexts)) {
    for (const room of attrs.secondaryRoomContexts) {
      if (typeof room === "string" && room.length > 0) tags.add(`room_context:${room}`);
    }
  }
  for (const key of ["style", "craft", "color", "silhouette", "finish"]) {
    const value = attrs[key];
    if (typeof value === "string" && value.length > 0 && value !== "unknown") tags.add(`${key}:${value}`);
  }
  // Boolean facets — true-votes only; absent = not claimed.
  const booleanTag = (dimension: string, key: string) => {
    if (attrs[key] === true) tags.add(`${dimension}:true`);
  };
  booleanTag("item_outdoors", "itemOutdoors");
  booleanTag("gift_pitched", "giftPitched");
  booleanTag("mechanical_or_powered", "mechanicalOrPowered");
  booleanTag("wear_undisclosed", "wearUndisclosed");
  // Secondary kinds — runner-up canonical categories ≥ the floor; each
  // lands as its own tag so retrieval can union on them.
  if (Array.isArray(attrs.secondaryKinds)) {
    for (const kind of attrs.secondaryKinds) {
      if (typeof kind === "string" && kind.length > 0) tags.add(`secondary_kind:${kind}`);
    }
  }
  // Tier-1.5 desire mirror (feed Slice 2) — the countable facets of "what the
  // item is like": taste dims fold into weights, scoreable dims count so taps
  // can disentangle "high-value" from "my style."
  scalar("craft_tier", "craftTier");
  scalar("color_mood", "colorMood");
  scalar("fix_payoff", "fixPayoff");
  if (Array.isArray(attrs.aestheticStyles)) {
    for (const style of attrs.aestheticStyles) {
      if (typeof style === "string" && style.length > 0) tags.add(`aesthetic_styles:${style}`);
    }
  }
  if (Array.isArray(attrs.vibeTags)) {
    for (const vibe of attrs.vibeTags) {
      if (typeof vibe === "string" && vibe.length > 0) tags.add(`vibe:${vibe}`);
    }
  }
  for (const [key, dimension] of [["dealShock", "deal_shock"], ["scrollStopper", "scroll_stopper"]] as const) {
    const value = attrs[key];
    if (typeof value === "number" && value > 0) tags.add(`${dimension}:${value}`);
  }
  // Verified requirement tags (Curator requiresContext → Jev verification →
  // attrs.requires {tag: probability}). Taps on requirement-gated items are
  // taste evidence on the tag itself; the ≥0.5 cutoff matches the owns floor.
  const requires = attrs.requires;
  if (requires && typeof requires === "object" && !Array.isArray(requires)) {
    for (const [tag, prob] of Object.entries(requires)) {
      if (typeof prob === "number" && prob >= 0.5) tags.add(`requires:${tag}`);
    }
  }
  // Audience — who the item is FOR (searchable facet; any user can look for
  // senior/kids/collector gear, no demographic match to the searcher).
  for (const [key, tag] of [
    ["audienceInfantChild", "infant_child"], ["audienceCollector", "collector"],
    ["audienceProfessional", "professional"], ["audienceSenior", "senior"],
    ["audienceTeen", "teen"], ["audiencePet", "pet"]
  ] as const) {
    if (attrs[key] === true) tags.add(`audience:${tag}`);
  }
  return [...tags];
}
