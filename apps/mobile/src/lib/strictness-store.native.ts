import { Storage } from "expo-sqlite/kv-store";

/** Feed strictness dial — Chill / Picky / Full Raccoon rungs
 * (docs/SLIDER_FILTER.md §8). */
export type FeedStrictness = 0 | 1 | 2;

const key = "hoardr:feed-strictness";

/** Silent local persist — remembered next visit, deliberately never written
 * to `physics_jsonb`: browse mood must not mutate the alert gate. */
export function readFeedStrictness(): FeedStrictness {
  try {
    const raw = Storage.getItemSync(key);
    const value = raw === null ? 0 : Number(JSON.parse(raw));
    return value === 1 || value === 2 ? value : 0;
  } catch {
    return 0;
  }
}

export function writeFeedStrictness(tier: FeedStrictness): void {
  try {
    Storage.setItemSync(key, JSON.stringify(tier));
  } catch {
    /* browse preference — best effort, never a render-path failure */
  }
}
