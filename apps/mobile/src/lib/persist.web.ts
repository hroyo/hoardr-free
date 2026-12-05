/** Web persistence shim: localStorage envelopes scoped by account id. */
const PREFIX = "hoardr.persist.";

export async function persistDataset(dataset: string, items: unknown[], accountId: string): Promise<void> {
  try { localStorage.setItem(`${PREFIX}${accountId}.${dataset}`, JSON.stringify({ items, fetchedAt: Date.now() })); } catch { /* best effort */ }
}
export async function readPersistedDataset(dataset: string, accountId: string): Promise<unknown[] | undefined> {
  try {
    const raw = localStorage.getItem(`${PREFIX}${accountId}.${dataset}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { items?: unknown[] };
    return parsed.items && parsed.items.length > 0 ? parsed.items : undefined;
  } catch { return undefined; }
}
export async function wipePersistedDatasets(): Promise<void> {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch { /* best effort */ }
}
