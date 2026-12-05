import * as SQLite from "expo-sqlite";

/** §4c-O2 native persistence: custom per-row sqlite sync layer — NOT the
 *  Legend KV persist plugin (thonk's scar: whole-branch serialization per
 *  mutation). Entity datasets are rows keyed by id; writes are per-row
 *  upserts, batched and debounced by the caller. The memory cache remains the
 *  synchronous read interface — this layer is its durable backing, hydrated
 *  at cold start before the splash drops (O4 layer-0). */

const DATASETS = ["listings", "wants", "matches", "notifications", "claims"] as const;
export type Dataset = (typeof DATASETS)[number];

let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;

function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await SQLite.openDatabaseAsync("hoardr-offline.db");
      for (const dataset of DATASETS) {
        await database.execAsync(
          `CREATE TABLE IF NOT EXISTS ${dataset} (id TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL, fetchedAt INTEGER NOT NULL);`
        );
      }
      return database;
    })();
  }
  return dbPromise;
}

function rowId(dataset: Dataset, item: unknown, index: number): string {
  const record = item as Record<string, unknown>;
  // matches/claims wrap their entity: prefer the nested entity id, fall back
  // to the wrapper's own id, then positional (last resort — unstable).
  const nested = (record.match ?? record.claim ?? record) as Record<string, unknown>;
  const id = nested?.id ?? record.id;
  return typeof id === "string" ? id : `row-${index}`;
}

/** Per-row upsert of a full dataset snapshot. Rows absent from the snapshot
 *  are deleted — server-wins semantics, no tombstones in v1. */
export async function persistDataset(dataset: Dataset, items: unknown[]): Promise<void> {
  try {
    const database = await db();
    const now = Date.now();
    await database.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync(`DELETE FROM ${dataset}`);
      for (let index = 0; index < items.length; index++) {
        await txn.runAsync(
          `INSERT OR REPLACE INTO ${dataset} (id, json, fetchedAt) VALUES (?, ?, ?)`,
          [rowId(dataset, items[index], index), JSON.stringify(items[index]), now]
        );
      }
    });
  } catch {
    // Persistence is an optimization — a failed write must never break the
    // render path it backs.
  }
}

/** Hydrate one dataset's rows. Returns undefined when empty so callers can
 *  distinguish "no cache" from "cached empty". */
export async function readPersistedDataset(dataset: Dataset): Promise<unknown[] | undefined> {
  try {
    const database = await db();
    const rows = await database.getAllAsync<{ json: string }>(`SELECT json FROM ${dataset} ORDER BY fetchedAt DESC`);
    if (rows.length === 0) return undefined;
    return rows.map((row) => JSON.parse(row.json) as unknown);
  } catch {
    return undefined;
  }
}

/** Account-scoped wipe on sign-out / account transition (O3 teardown path). */
export async function wipePersistedDatasets(): Promise<void> {
  try {
    const database = await db();
    for (const dataset of DATASETS) {
      await database.execAsync(`DELETE FROM ${dataset}`);
    }
  } catch {
    // best effort — the generation guard in the cache layer covers the rest
  }
}
