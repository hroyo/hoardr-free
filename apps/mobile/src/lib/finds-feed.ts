import { batch, observable, observe } from "@legendapp/state";
import { readCache, writeCache } from "./app-cache";
import { browseListings, type BrowseFilters, type FeedShelf, type ListingWithPhotos } from "./api";
import { primeListingForDetail } from "./listing-handoff";
import { readFeedStrictness, writeFeedStrictness, type FeedStrictness } from "./strictness-store";

export type { FeedStrictness } from "./strictness-store";

/** Finds feed — the canonical "screen state lives in an observable" example.
 * Filter atoms sit on the same observable as the result set: chips call
 * .set(), one observe() in the screen refetches, components read through
 * useValue/Memo/Show. Nothing about the feed lives in useState.
 * Deliberately outside offlineCache$ — lens-filtered subsets must never be
 * persisted into the canonical datasets. */
export const findsFeed$ = observable({
  // "shelves" is a client-side lens: it maps to layout=shelves server-side
  // (universal ordering inside each shelf — shared front page, plan 21 §5).
  lens: "shelves" as "fresh" | "for_you" | "shelves",
  categoryGroup: undefined as string | undefined,
  desireLens: undefined as "deals" | "brands" | "fixers" | "weird" | undefined,
  fitsCar: false,
  maxDistanceKm: undefined as number | undefined,
  area: undefined as { latitude: number; longitude: number } | undefined,
  listings: [] as ListingWithPhotos[],
  /** Shelf composition when lens==="shelves" — the named sections that claim
   * pool items before the chronicle in `listings`. Empty on other lenses. */
  shelves: [] as FeedShelf[],
  /** Ranker that produced the current listing order (for_you lens) — stamped
   * onto `seen` events so last_served_ranker records the serving context. */
  rankerVersion: undefined as string | undefined,
  /** Fresh result set staged behind the new-keepers pill when a background
   *  refresh lands while the user is mid-scroll — applying it would yank
   *  content out from under them. Holds the full refreshed list; the pill
   *  counts the ids that are new. */
  pending: [] as ListingWithPhotos[],
  /** Raccoon strictness dial — 0 Chill / 1 Picky / 2 Full Raccoon. A pure view
   * filter over listings (docs/SLIDER_FILTER.md §8): never refetches, never
   * touches physics_jsonb — persisted silently to device KV instead. */
  strictness: readFeedStrictness() as FeedStrictness,
  loading: true,
  refreshing: false,
  error: undefined as string | undefined
});

// Silent local persist — hydrated once at module load, written on every
// move of the dial. Session-agnostic by design.
observe(() => writeFeedStrictness(findsFeed$.strictness.get()));

/** Composite rung predicate (docs/SLIDER_FILTER.md §8). Picky rejects
 * *positive risk signals* only — a missing facet is sparse data, not a
 * defect. Full Raccoon requires *positive evidence* on the facets the
 * judge actually populates (dev coverage: condition 86%, renovation 75%,
 * cleanability 67%, functional 53%). */
export function passesStrictness(listing: ListingWithPhotos, tier: FeedStrictness): boolean {
  if (tier === 0) return true;
  const attrs = listing.catalogProjection?.attrs;
  if (tier === 1) {
    return (
      listing.conditionGrade !== "poor" &&
      attrs?.functionalStatus !== "not_working" &&
      attrs?.renovationEffort !== "functional_repair" &&
      attrs?.renovationEffort !== "heavy_restoration_or_salvage" &&
      attrs?.cleanability !== "hard_to_sanitize"
    );
  }
  const verifiedCondition =
    listing.conditionGrade === "good" || listing.conditionGrade === "like_new" || listing.conditionGrade === "new";
  const worksOrNonMechanical = attrs?.functionalStatus === "working" || attrs?.mechanicalOrPowered !== true;
  const turnkey = attrs?.renovationEffort === "zero_work" || attrs?.renovationEffort === "light_prep";
  const noBlindSpots = !attrs?.infoGaps?.length && attrs?.wearUndisclosed !== true;
  return verifiedCondition && worksOrNonMechanical && turnkey && noBlindSpots;
}

/** Selector for useValue — tracks listings + strictness together so the
 * list re-derives per drag tick without any fetch. */
export function filteredListings(): ListingWithPhotos[] {
  const tier = findsFeed$.strictness.get();
  const listings = findsFeed$.listings.get();
  return tier === 0 ? listings : listings.filter((listing) => passesStrictness(listing, tier));
}

/** Strictness applies inside shelves too — same pure view filter per item.
 * A shelf the dial empties out drops its header with it. */
export function filteredShelves(): FeedShelf[] {
  const tier = findsFeed$.strictness.get();
  const shelves = findsFeed$.shelves.get();
  if (tier === 0) return shelves;
  return shelves
    .map((shelf) => ({ ...shelf, items: shelf.items.filter((listing) => passesStrictness(listing, tier)) }))
    .filter((shelf) => shelf.items.length > 0);
}

function activeFilters(): BrowseFilters {
  // peek() — callers may sit inside tracking contexts (observe/Memo); filter
  // reads must never become reactive dependencies of whoever invoked us.
  const { lens, categoryGroup, desireLens, fitsCar, maxDistanceKm, area } = findsFeed$.peek();
  return {
    lens: lens === "shelves" ? "fresh" : lens,
    ...(lens === "shelves" ? { layout: "shelves" as const } : {}),
    ...(categoryGroup ? { categoryGroup } : {}),
    ...(desireLens ? { desireLens } : {}),
    ...(fitsCar ? { maxSizeClass: "car_fit" } : {}),
    ...(maxDistanceKm !== undefined && area ? { maxDistanceKm, ...area } : {})
  };
}

export async function refreshFinds(search?: string, options?: { stage?: boolean }): Promise<void> {
  findsFeed$.error.set(undefined);
  // Warm paint — the persisted snapshot of the last browse result renders
  // instantly on cold start; the fetch below always overwrites it.
  if (findsFeed$.listings.peek().length === 0) {
    const warm = readCache("findsFeed");
    if (warm !== undefined && warm.length > 0) findsFeed$.listings.set(warm);
  }
  try {
    const { lens } = findsFeed$.peek();
    // Free-text search stays on the raw endpoint; the faceted browse path is
    // the keeper-only read model. Chips + lens always win over the text box.
    const { listings: next, rankerVersion, shelves } = search
      ? { listings: await browseListings({ lens: lens === "shelves" ? "fresh" : lens }).then((r) => r.listings), rankerVersion: undefined, shelves: undefined }
      : await browseListings(activeFilters());
    batch(() => {
      next.forEach(primeListingForDetail);
      (shelves ?? []).forEach((shelf) => shelf.items.forEach(primeListingForDetail));
      findsFeed$.shelves.set(shelves ?? []);
      findsFeed$.rankerVersion.set(rankerVersion);
      const current = findsFeed$.listings.peek();
      const known = new Set(current.map((listing) => listing.id));
      // A staged refresh (app foregrounded mid-scroll) parks the result set in
      // pending instead of replacing listings under the user's thumb. Only
      // stage when something actually arrived — pure removals/edits aren't
      // worth a pill, and the next full refresh settles them anyway.
      if (options?.stage && current.length > 0 && next.some((listing) => !known.has(listing.id))) {
        findsFeed$.pending.set(next);
      } else {
        findsFeed$.listings.set(next);
        findsFeed$.pending.set([]);
      }
      findsFeed$.loading.set(false);
      findsFeed$.refreshing.set(false);
      // The warm-paint snapshot holds the last canonical browse result only —
      // a text-search subset is a session view, not last-known feed state.
      if (!search) writeCache("findsFeed", next);
    });
  } catch (cause) {
    batch(() => {
      findsFeed$.error.set(cause instanceof Error ? cause.message : "Could not load finds.");
      findsFeed$.loading.set(false);
      findsFeed$.refreshing.set(false);
    });
  }
}

/** Pill tap: swap the staged result set in and let the screen scroll to top. */
export function applyPendingFinds(): void {
  batch(() => {
    const next = findsFeed$.pending.peek();
    if (next.length > 0) findsFeed$.listings.set(next);
    findsFeed$.pending.set([]);
  });
}
