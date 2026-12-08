import { Storage } from "expo-sqlite/kv-store";
import { MAX_TASTE_EVENTS, summarizeTaste, type PileTapMeta, type TasteEvent, type TasteSummary } from "./taste-signals.shared";

// Native local store: expo-sqlite kv-store (same primitive Thonk uses for
// pre-auth local state). Anonymous and device-local; the log only aggregates
// into want suggestions if the guest converts.
const key = "hoardr:taste-signals";

function readEvents(): TasteEvent[] {
  try {
    const raw = Storage.getItemSync(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TasteEvent[]) : [];
  } catch {
    return [];
  }
}

function writeEvents(events: TasteEvent[]): void {
  try {
    Storage.setItemSync(key, JSON.stringify(events.slice(-MAX_TASTE_EVENTS)));
  } catch {
    /* best effort — taste capture must never break sign-in */
  }
}

export function recordPileTap(category?: string, meta?: PileTapMeta): void {
  const shown = meta?.shownListingIds?.filter((id) => id && id !== meta.listingId);
  writeEvents([
    ...readEvents(),
    {
      ...(meta?.listingId ? { listingId: meta.listingId } : {}),
      ...(shown && shown.length > 0 ? { shownListingIds: [...new Set(shown)].slice(0, 18) } : {}),
      ...(category ? { category } : {}),
      ts: Date.now()
    }
  ]);
}

export function recordPileGem(): void {
  writeEvents([...readEvents(), { gem: true, ts: Date.now() }]);
}

/** Raw log for the one-shot post-conversion flush — read, POST, then clear. */
export function readTasteEvents(): TasteEvent[] {
  return readEvents();
}

export function readTasteSummary(): TasteSummary {
  return summarizeTaste(readEvents());
}

export function clearTasteSignals(): void {
  try {
    Storage.removeItemSync(key);
  } catch {
    /* best effort */
  }
}
