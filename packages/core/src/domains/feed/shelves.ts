/**
 * Slice 4 — shelf composition (plan 21): the sectioned front page over the
 * desire mirror. Fixed shelf names for everyone — personalization re-orders
 * *within* shelves later, it never invents personal shelves. Membership is a
 * pure function of the served pool: each listing claims at most one shelf
 * (first match in shelf order wins), shelf items are removed from the
 * chronicle, and a shelf hides when it can't fill its minimum.
 */

export type ShelfCandidate = {
  id: string;
  createdAt?: unknown;
  desire?: Record<string, unknown> | undefined;
};

export type Shelf<T extends ShelfCandidate = ShelfCandidate> = {
  id: string;
  title: string;
  items: T[];
};

export type ShelfComposition<T extends ShelfCandidate = ShelfCandidate> = {
  shelves: Shelf<T>[];
  /** Everything the shelves didn't claim, in the pool's original order. */
  chronicle: T[];
};

/** A shelf hides rather than render a sad half-empty section. */
export const SHELF_MIN_ITEMS = 3;
/** Rail cap — a shelf is a sample, not the whole pool. */
export const SHELF_MAX_ITEMS = 8;
/** "Just dropped" leads the page and gets a slightly smaller rail. */
const JUST_DROPPED_MAX = 6;

const FIX_PAYOFF_VALUES = new Set(["easy_high_roi", "weekend_project"]);

function desireNum(candidate: ShelfCandidate, key: string): number {
  const value = candidate.desire?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function desireString(candidate: ShelfCandidate, key: string): string | undefined {
  const value = candidate.desire?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function createdAtMs(candidate: ShelfCandidate): number {
  const ms = Date.parse(String(candidate.createdAt ?? ""));
  return Number.isFinite(ms) ? ms : 0;
}

type ShelfPredicate = (candidate: ShelfCandidate) => boolean;

/** Display order = claim priority: just_dropped leads (the freshest aisle is
 * the entrance table), then the specialty shelves in legibility order. */
const SHELVES: Array<{ id: string; title: string; max: number; predicate: ShelfPredicate }> = [
  { id: "just_dropped", title: "Just dropped", max: JUST_DROPPED_MAX, predicate: () => true },
  { id: "deals", title: "Deals", max: SHELF_MAX_ITEMS, predicate: (c) => desireNum(c, "dealShock") >= 2 },
  { id: "brands", title: "Name brands", max: SHELF_MAX_ITEMS, predicate: (c) => desireString(c, "brand") !== undefined },
  { id: "fixers", title: "Worth fixing", max: SHELF_MAX_ITEMS, predicate: (c) => FIX_PAYOFF_VALUES.has(desireString(c, "fixPayoff") ?? "") },
  { id: "weird", title: "Weird finds", max: SHELF_MAX_ITEMS, predicate: (c) => desireNum(c, "scrollStopper") >= 2 }
];

/** Compose the front page: named shelves over the served pool + the leftover
 * chronicle. `just_dropped` claims the literal newest items first so the top
 * shelf is always honest recency; specialty shelves then claim from what's
 * left — an item never appears twice on the same page. */
export function composeShelves<T extends ShelfCandidate>(pool: T[]): ShelfComposition<T> {
  const remaining = [...pool];
  const shelves: Shelf<T>[] = [];

  for (const definition of SHELVES) {
    let candidates = remaining.filter(definition.predicate);
    // "Just dropped" means literal recency, not pool order — the pool order
    // is the universal score, which re-ranks old-but-great items upward.
    if (definition.id === "just_dropped") {
      candidates = [...candidates].sort((a, b) => createdAtMs(b) - createdAtMs(a));
    }
    candidates = candidates.slice(0, definition.max);
    if (candidates.length < SHELF_MIN_ITEMS) continue;
    const claimed = new Set(candidates.map((candidate) => candidate.id));
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      if (claimed.has(remaining[i]!.id)) remaining.splice(i, 1);
    }
    shelves.push({ id: definition.id, title: definition.title, items: candidates });
  }

  return { shelves, chronicle: remaining };
}
