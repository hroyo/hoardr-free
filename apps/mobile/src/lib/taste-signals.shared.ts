/** Anonymous pre-auth taste signals from the sign-in pile. Device-local only —
 * nothing leaves the phone until the user converts, at which point the
 * aggregate seeds want suggestions and the log is cleared. Platform storage
 * lives in taste-signals.{native,web}.ts (expo-sqlite kv-store / localStorage),
 * the same split as the onboarding flag. */

export type TasteEvent = {
  listingId?: string;
  shownListingIds?: string[];
  category?: string;
  gem?: boolean;
  ts: number;
};

export type PileTapMeta = {
  listingId?: string;
  shownListingIds?: string[];
};

export type TasteSummary = {
  /** Categories by tap count, most-dug first. */
  categories: { category: string; count: number }[];
  /** 💎 taps — deliberate "this one" moments. */
  gemCount: number;
  totalTaps: number;
};

export const MAX_TASTE_EVENTS = 60;

export function summarizeTaste(events: TasteEvent[]): TasteSummary {
  const counts = new Map<string, number>();
  let gemCount = 0;
  for (const event of events) {
    if (event.gem) gemCount += 1;
    if (event.category) counts.set(event.category, (counts.get(event.category) ?? 0) + 1);
  }
  return {
    categories: [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    gemCount,
    totalTaps: events.length
  };
}
