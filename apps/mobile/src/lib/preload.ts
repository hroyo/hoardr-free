import { fetchClaims, fetchListings, fetchMatches, fetchNotifications, fetchProjects, fetchWants } from "./api";
import { clearAppCache, writeCache } from "./app-cache";

/** Authenticated preload pipeline (plan 11 §4b). Fired once per app boot in
 *  parallel with font loading behind the splash; the splash gate waits on it
 *  only up to a hard timeout — preload is an optimization, never a gate that
 *  can trap the user. allSettled semantics: a failed dataset degrades to a
 *  cold load on its screen rather than poisoning the others. */

const PRELOAD_TIMEOUT_MS = 4000;

let preloadPromise: Promise<void> | undefined;

async function runPreload(): Promise<void> {
  const results = await Promise.allSettled([
    fetchListings().then((listings) => writeCache("listings", listings)),
    fetchWants().then((wants) => writeCache("wants", wants)),
    fetchProjects().then((projects) => writeCache("projects", projects)),
    fetchMatches().then((matches) => writeCache("matches", matches)),
    fetchNotifications().then((notifications) => writeCache("notifications", notifications)),
    fetchClaims().then((claims) => writeCache("claims", claims))
  ]);
  void results;
}

/** Idempotent: one preload per boot, latched. Callers invoke it only after
 *  the canonical auth authority reports a signed-in session. */
export function startAppPreload(): Promise<void> {
  if (!preloadPromise) {
    preloadPromise = runPreload().catch(() => undefined);
  }
  return preloadPromise;
}

/** Resolves when the preload settles or the hard timeout fires — whichever
 *  comes first. Signed-out boots resolve immediately. */
export function preloadGate(): Promise<void> {
  return Promise.race([
    startAppPreload(),
    new Promise<void>((resolve) => setTimeout(resolve, PRELOAD_TIMEOUT_MS))
  ]).then(() => undefined);
}

/** Called on true sign-out transitions (Thonk semantics): the next session —
 *  even the same user's — rehydrates from zero. Also resets the latch so a
 *  sign-in within the same boot preloads fresh. */
export function resetPreloadForSignOut(): void {
  clearAppCache();
  preloadPromise = undefined;
}
