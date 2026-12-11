import { observable } from "@legendapp/state";
import type { AppliedFold } from "./api";

/** Per-card reaction state — plan 21 Slice 2. Keyed by listingId (never by row
 * position or component instance) because LegendList recycles row views: a
 * tossed card must keep showing its reason strip when scrolled back, and a
 * kept card keeps its receipt. Not persisted — pass receipts are per-session
 * by design; the server holds the durable milestones. */
export type FeedCardPhase = "card" | "strip" | "receipt" | "gone";

export interface FeedCardReaction {
  phase: FeedCardPhase;
  /** The server's verbatim receipt from the last write — `AppliedFold.label`
   *  strings only, never client-composed copy. */
  folds: AppliedFold[];
  /** A write already landed server-side — undo must call the undo endpoint;
   *  pre-write undo (strip dismissed before the silent pass fires) is free. */
  written: boolean;
}

export const feedCardReactions$ = observable<Record<string, FeedCardReaction>>({});

export function setFeedCardPhase(listingId: string, phase: FeedCardPhase, folds: AppliedFold[] = [], written = false): void {
  feedCardReactions$[listingId].assign({ phase, folds, written });
}

/* Tossed-card hold — cards that left the feed sit in the "trash can"
 * affordance for a little while so undo stays reachable without keeping a
 * receipt row alive in the list. Auto-evicts when the window lapses. */
export interface TossedHoldEntry {
  id: string;
  /** UI echo of the gesture (chip label or "it's junk") — replaced by
   *  `appliedFolds` receipt text once writes are wired. */
  label: string;
}

export const tossedHold$ = observable<TossedHoldEntry[]>([]);

const HOLD_MS = 9000;
const holdTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function pushTossedHold(id: string, label: string): void {
  popTossedHold(id);
  tossedHold$.set([...tossedHold$.peek(), { id, label }]);
  holdTimers.set(id, setTimeout(() => {
    holdTimers.delete(id);
    tossedHold$.set(tossedHold$.peek().filter((entry) => entry.id !== id));
  }, HOLD_MS));
}

export function popTossedHold(id: string): void {
  const timer = holdTimers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    holdTimers.delete(id);
  }
  if (tossedHold$.peek().some((entry) => entry.id === id)) {
    tossedHold$.set(tossedHold$.peek().filter((entry) => entry.id !== id));
  }
}
