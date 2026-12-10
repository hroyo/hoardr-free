import * as Linking from "expo-linking";

export type ShareableListing = { id: string; title?: string };

/** "shared" | "dismissed" come from the OS sheet; "copied" is the web-only
 * clipboard fallback, which is silent — callers should confirm it in the UI. */
export type ShareListingResult = "shared" | "dismissed" | "copied";

/** Canonical public URL for a listing — the unauthenticated read surface every
 * shared/agent-handed link lands on (guest funnel, sign-up CTA). Derived from
 * the lane API host so the shared host can never drift from the lane the build
 * targets: api.dev.hoardr.free → dev.app.hoardr.free, api.hoardr.free →
 * app.hoardr.free (one registrable domain per lane — DECISIONS 2026-12-04). */
export function listingShareUrl(id: string): string {
  const path = `/listing/${encodeURIComponent(id)}`;
  const match = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").match(/^(https?:\/\/)api\.(.+?)\/?$/);
  if (match) {
    const [, protocol, apex] = match;
    const appHost = apex.startsWith("dev.") ? `dev.app.${apex.slice("dev.".length)}` : `app.${apex}`;
    return `${protocol}${appHost}${path}`;
  }
  // Local lane config (localhost API): scheme deep link natively, current
  // origin on web — resolves to the same in-app route either way.
  return Linking.createURL(path);
}

export function listingShareText(listing: ShareableListing): { title: string; message: string; url: string } {
  const url = listingShareUrl(listing.id);
  const title = listing.title ? `Free on Hoardr: ${listing.title}` : "Free on Hoardr";
  return { title, message: `${title}\n${url}`, url };
}
