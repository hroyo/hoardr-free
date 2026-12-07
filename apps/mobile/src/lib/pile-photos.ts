import { Image } from "expo-image";
import { fetchPilePhotoSample, type PilePhotoSample } from "@/lib/api";

// Decorative pre-auth content: the splash gate may wait on this briefly, but
// the cap below guarantees it can never hold startup. A failed or slow fetch
// leaves the pile on its emoji fallback; a late success swaps photos in live.

const PRELOAD_CAP_MS = 1200;

const listeners = new Set<() => void>();
let items: PilePhotoSample[] = [];
let preloadPromise: Promise<void> | null = null;

export function getPilePhotoItems(): PilePhotoSample[] {
  return items;
}

export function subscribePilePhotos(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function preloadPilePhotos(): Promise<void> {
  if (!preloadPromise) {
    const fetcher = fetchPilePhotoSample()
      .then((next) => {
        if (next.length === 0) return;
        items = next;
        for (const listener of listeners) listener();
        void Image.prefetch(next.map((item) => item.url)).catch(() => undefined);
      })
      .catch(() => undefined);
    preloadPromise = Promise.race([
      fetcher,
      new Promise<void>((resolve) => setTimeout(resolve, PRELOAD_CAP_MS))
    ]).then(() => undefined);
  }
  return preloadPromise;
}
