import {
  DESIRE_MIRROR_ATTR_KEYS,
  type CatalogProjectionAttributes,
  type SupplyDesireProfile
} from "@hoardr/contracts";

/**
 * Tier-1.5 desire sweep — pure helpers shared by the API sweep route and the
 * backfill script (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §4.C). SQL, R2 and
 * sharp live in the caller (apps/api); this module owns the deterministic
 * shape logic: what the Curator is told about a listing, what gets mirrored
 * into GIN-indexed attrs, and what the re-embedding text looks like.
 */

/** Compact JEV/Inspector facts the Taste Curator calibrates against — the
 * exact probe-proven key set (cat/cond/mat/func/mech/qty/size/curbAlert/gaps).
 * The Curator never re-judges these; they are the Inspector's verified ground
 * truth (in particular func/gaps drive the function-honesty copy guardrail). */
export function desireJevFacts(input: {
  canonicalCategory?: string | null | undefined;
  verdict?: string | null | undefined;
  conditionGrade?: string | null | undefined;
  attrs: Record<string, unknown> | null | undefined;
}): Record<string, unknown> {
  const attrs = input.attrs ?? {};
  return {
    cat: input.canonicalCategory ?? null,
    verdict: input.verdict ?? null,
    cond: input.conditionGrade ?? null,
    mat: attrs["material"] ?? null,
    func: attrs["functionalStatus"] ?? null,
    mech: attrs["mechanicalOrPowered"] ?? null,
    qty: attrs["quantityShape"] ?? null,
    size: attrs["sizeClass"] ?? null,
    curbAlert: attrs["curbAlert"] ?? false,
    gaps: attrs["infoGaps"] ?? []
  };
}

/** The countable mirror written into GIN-indexed `listings.attrs` — every
 * feed filter and Taste Ledger count reads these keys. photoClarity also
 * repopulates attrs.photoQuality (the slot JEV's dropped photo_quality
 * question vacated — same vocabulary, better calibrated source). Prose
 * fields (pickerHook/whyNotable/visualSummary/pairingTags) deliberately stay
 * column-only: they are presentation text, not filterable facets. */
export function desireMirrorAttrs(profile: SupplyDesireProfile): Partial<CatalogProjectionAttributes> {
  const mirror: Record<string, unknown> = {};
  for (const key of DESIRE_MIRROR_ATTR_KEYS) {
    const value = profile[key as keyof SupplyDesireProfile];
    if (value === null || value === undefined) continue;
    // Empty arrays carry no filter/count signal — leave the key absent.
    if (Array.isArray(value) && value.length === 0) continue;
    mirror[key] = value;
  }
  mirror["photoQuality"] = profile.photoClarity;
  // brand: null means unbranded — the absence of the key IS the signal.
  if (!profile.brand) delete mirror["brand"];
  return mirror as Partial<CatalogProjectionAttributes>;
}

/** Clean re-embedding text (SERENDIPITY v2 §5) — what `listing_embeddings`
 * should index instead of raw Craigslist boilerplate: the Curator's crisp
 * structured read of what the object IS and why someone would want it. */
export function desireEmbeddingText(profile: SupplyDesireProfile): string {
  return [
    profile.pickerHook,
    profile.visualSummary,
    profile.brand ? [profile.brand, profile.brandModel].filter(Boolean).join(" ") : undefined,
    profile.craftTier !== "not_applicable" ? profile.craftTier.replaceAll("_", " ") : undefined,
    ...profile.aestheticStyles.map((style) => style.replaceAll("_", " ")),
    ...profile.vibeTags.map((tag) => tag.replaceAll("_", " ")),
    ...profile.roomContexts.map((room) => room.replaceAll("_", " "))
  ].filter((part): part is string => typeof part === "string" && part.length > 0).join(" · ");
}

/** Sweep row eligibility — the curb-alert exclusion is empirically justified
 * (SERENDIPITY v2 §1 edge-case scorecard): mystery piles scored dealShock=0/
 * scrollStopper=0/visualAppeal=0 — pure noise over JEV+photos. Identifiable
 * curb drops (curbAlert=false) stay IN and shine (the Article table case). */
export function desireSweepEligible(attrs: Record<string, unknown> | null | undefined): boolean {
  return attrs?.["curbAlert"] !== true;
}
