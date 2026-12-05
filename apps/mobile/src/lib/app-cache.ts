import type { Want } from "@hoardr/contracts";
import type { ListingWithPhotos, MatchWithContext, NotificationView, ParticipantClaimView } from "./api";

/** Session-scoped warm cache behind the preload pipeline (plan 11 §4b).
 *  Entries are written by the splash-coupled preload and by screens after
 *  every successful revalidate; reads are synchronous so a warm first frame
 *  never shows a spinner. Cleared wholesale on true sign-out transitions so
 *  no session — even the same user's — ever inherits stale state. */

type CacheShape = {
  listings: ListingWithPhotos[];
  wants: Want[];
  matches: MatchWithContext[];
  notifications: NotificationView[];
  claims: ParticipantClaimView[];
};

const entries = new Map<keyof CacheShape, unknown>();

export function readCache<K extends keyof CacheShape>(key: K): CacheShape[K] | undefined {
  return entries.get(key) as CacheShape[K] | undefined;
}

export function writeCache<K extends keyof CacheShape>(key: K, value: CacheShape[K]): void {
  entries.set(key, value);
}

export function clearAppCache(): void {
  entries.clear();
}
