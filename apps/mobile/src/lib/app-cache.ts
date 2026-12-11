import type { Want } from "@hoardr/contracts";
import { batch, observable } from "@legendapp/state";
import { useValue } from "@legendapp/state/react";
import { persistDataset, readPersistedDataset, wipePersistedDatasets } from "./persist";
import type { ListingWithPhotos, MatchWithContext, NotificationView, ParticipantClaimView, ProjectSummaryView } from "./api";

/** Session-scoped warm cache behind the preload pipeline (plan 11 §4b/§4c).
 * Legend State is the client authority: every server dataset is an observable
 * entity map keyed by id. The array accessors below are compatibility reads
 * for the current screens; new screen bindings should subscribe directly to
 * these observables rather than fetch-into-useState. */

type CacheShape = {
  listings: ListingWithPhotos[];
  wants: Want[];
  projects: ProjectSummaryView[];
  matches: MatchWithContext[];
  notifications: NotificationView[];
  claims: ParticipantClaimView[];
  /** Warm-paint snapshot of the last browse result — seeds findsFeed$ on cold
   * start so the feed paints last-known keepers while the refresh is in
   * flight. Display-only; the server response always overwrites it. */
  findsFeed: ListingWithPhotos[];
};
type CacheKey = keyof CacheShape;
type EntityMaps = Record<CacheKey, Record<string, unknown>>;

function emptyMaps(): EntityMaps {
  return { listings: {}, wants: {}, projects: {}, matches: {}, notifications: {}, claims: {}, findsFeed: {} };
}

export const offlineCache$ = observable<EntityMaps>(emptyMaps());

let activeUserId: string | undefined;
let generation = 0;
const hydratedBranches = new Set<CacheKey>();

function entityId(item: unknown, index: number): string {
  const record = item as Record<string, unknown>;
  const nested = (record.match ?? record.claim ?? record.project ?? record) as Record<string, unknown>;
  const id = nested?.id ?? record.id;
  return typeof id === "string" ? id : `row-${index}`;
}

function entityMap(items: unknown[]): Record<string, unknown> {
  return Object.fromEntries(items.map((item, index) => [entityId(item, index), item]));
}

export function readCache<K extends CacheKey>(key: K): CacheShape[K] | undefined {
  const values = Object.values(offlineCache$[key].peek() ?? {}) as CacheShape[K];
  return values.length > 0 ? values : undefined;
}

export function useCacheValues<K extends CacheKey>(key: K): CacheShape[K] | undefined {
  return useValue(() => Object.values(offlineCache$[key].get() ?? {}) as CacheShape[K]);
}

export function writeCache<K extends CacheKey>(key: K, value: CacheShape[K], options: { persist?: boolean } = {}): void {
  // O4 hydration-before-write: revalidation/preload writes are accepted only
  // after the account-scoped persisted branch has hydrated. Hydration itself
  // passes persist:false and is exempt.
  if (options.persist !== false && !hydratedBranches.has(key)) return;
  offlineCache$[key].set(entityMap(value));
  if (options.persist !== false && activeUserId) {
    const userId = activeUserId;
    const writeGeneration = generation;
    void persistDataset(key, value, userId).then(() => {
      // Generation guard: a stale account transition must never resurrect rows.
      if (writeGeneration !== generation) return;
    });
  }
}

/** O3/O4 account-scoped cold start. The generation increments before async
 * SQLite reads; stale completions bail rather than clobbering the new account.
 * Memory branches are reset before hydration so A→B can never visually leak. */
export async function hydrateOfflineCache(userId: string): Promise<void> {
  generation += 1;
  const hydrateGeneration = generation;
  activeUserId = userId;
  hydratedBranches.clear();
  batch(() => {
    for (const key of Object.keys(offlineCache$.peek()) as CacheKey[]) offlineCache$[key].set({});
  });

  const keys = ["listings", "wants", "projects", "matches", "notifications", "claims", "findsFeed"] as const;
  const rows = await Promise.all(keys.map(async (key) => [key, await readPersistedDataset(key, userId)] as const));
  if (hydrateGeneration !== generation || activeUserId !== userId) return;
  batch(() => {
    for (const [key, value] of rows) {
      if (value !== undefined) offlineCache$[key].set(entityMap(value));
      hydratedBranches.add(key);
    }
  });
}

/** True sign-out/account-transition teardown: bump generation first, reset
 * branches, then wipe account-scoped durable rows. Protected device-scoped
 * onboarding state is deliberately untouched. */
export function clearAppCache(): void {
  generation += 1;
  activeUserId = undefined;
  hydratedBranches.clear();
  batch(() => {
    for (const key of Object.keys(offlineCache$.peek()) as CacheKey[]) offlineCache$[key].set({});
  });
  void wipePersistedDatasets();
}
