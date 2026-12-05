/** Web persistence shim (§4c-O2): localStorage envelopes. The web lane never
 *  touches sqlite/wasm; per-row semantics collapse into per-dataset envelopes,
 *  acceptable because web's storage is synchronous and cheap at this scale. */

const PREFIX = "hoardr.persist.";

export async function persistDataset(dataset: string, items: unknown[]): Promise<void> {
  try {
    localStorage.setItem(`${PREFIX}${dataset}`, JSON.stringify({ items, fetchedAt: Date.now() }));
  } catch {
    // quota or privacy-mode failures must never break rendering
  }
}

export async function readPersistedDataset(dataset: string): Promise<unknown[] | undefined> {
  try {
    const raw = localStorage.getItem(`${PREFIX}${dataset}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { items?: unknown[] };
    return parsed.items && parsed.items.length > 0 ? parsed.items : undefined;
  } catch {
    return undefined;
  }
}

export async function wipePersistedDatasets(): Promise<void> {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // best effort
  }
}
