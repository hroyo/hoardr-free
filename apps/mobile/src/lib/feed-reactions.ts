import { observable } from "@legendapp/state";
import type { AppliedFold } from "./api";

/** Per-card reaction state — plan 21 Slice 2. Keyed by listingId (never by row
 * position or component instance) because LegendList recycles row views: a
 * tossed card must keep showing its reason strip when scrolled back, and a
 * kept card keeps its receipt. Not persisted — pass receipts are per-session
 * by design; the server holds the durable milestones. */
export type FeedCardPhase = "card" | "strip" | "receipt";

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
