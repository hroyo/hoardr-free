import { MAX_TASTE_EVENTS, summarizeTaste, type TasteEvent, type TasteSummary } from "./taste-signals.shared";

// Web mirror: localStorage is already durable device storage.
const key = "hoardr:taste-signals";

function readEvents(): TasteEvent[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TasteEvent[]) : [];
  } catch {
    return [];
  }
}

function writeEvents(events: TasteEvent[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(events.slice(-MAX_TASTE_EVENTS)));
  } catch {
    /* best effort */
  }
}

export function recordPileTap(category?: string): void {
  writeEvents([...readEvents(), { ...(category ? { category } : {}), ts: Date.now() }]);
}

export function recordPileGem(): void {
  writeEvents([...readEvents(), { gem: true, ts: Date.now() }]);
}

export function readTasteSummary(): TasteSummary {
  return summarizeTaste(readEvents());
}

export function clearTasteSignals(): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* best effort */
  }
}
