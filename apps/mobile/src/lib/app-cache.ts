import type { Want } from "@hoardr/contracts";
import { persistDataset, readPersistedDataset, wipePersistedDatasets } from "./persist";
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

export function writeCache<K extends keyof CacheShape>(key: K, value: CacheShape[K], options: { persist?: boolean } = {}): void {
  entries.set(key, value);
  if (options.persist !== false) {
    void persistDataset(key, value);
  }
}

/** §4c-O4 hydration-before-write: cold start restores last-known server data
 *  into the memory cache before the splash drops, so the first visible frame
 *  renders honest staleness instead of spinner-traps — the subway test. */
export async function hydrateOfflineCache(): Promise<void> {
  const keys = ["listings", "wants", "matches", "notifications", "claims"] as const;
  await Promise.all(
    keys.map(async (key) => {
      const rows = await readPersistedDataset(key);
      if (rows !== undefined) {
        writeCache(key, rows as never, { persist: false });
      }
    })
  );
}

export function clearAppCache(): void {
  entries.clear();
  void wipePersistedDatasets();
}
