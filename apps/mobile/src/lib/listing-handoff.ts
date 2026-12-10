import type { ListingWithPhotos } from "./api";

/** Volatile handoff between list surfaces and the listing detail route.
 * Rows a feed already fetched are primed here so the detail screen paints
 * instantly; fetchListing then overlays the authoritative record (version,
 * live status). Deliberately not the persisted offline cache — feed results
 * are lens-filtered subsets and must never clobber the canonical dataset. */
const PRIMED_LIMIT = 60;
const primed = new Map<string, ListingWithPhotos>();

export function primeListingForDetail(listing: ListingWithPhotos): void {
  primed.delete(listing.id);
  primed.set(listing.id, listing);
  if (primed.size > PRIMED_LIMIT) {
    const oldest = primed.keys().next().value;
    if (oldest) primed.delete(oldest);
  }
}

export function readPrimedListing(id: string): ListingWithPhotos | undefined {
  return primed.get(id);
}
