import * as SQLite from "expo-sqlite";

/** §4c-O2 native persistence: custom per-row sqlite sync layer — NOT the
 * Legend KV persist plugin. Entity datasets are rows keyed by account+id;
 * writes are snapshot upserts because these datasets are server-wins list
 * reads, not conflict-resolved user documents. */
const DATASETS = ["listings", "wants", "projects", "matches", "notifications", "claims", "findsFeed"] as const;
export type Dataset = (typeof DATASETS)[number];

let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;

function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await SQLite.openDatabaseAsync("hoardr-offline.db");
      for (const dataset of DATASETS) {
        await database.execAsync(
          `CREATE TABLE IF NOT EXISTS ${dataset} (id TEXT PRIMARY KEY NOT NULL, accountId TEXT NOT NULL DEFAULT '', json TEXT NOT NULL, fetchedAt INTEGER NOT NULL);`
        );
        try { await database.execAsync(`ALTER TABLE ${dataset} ADD COLUMN accountId TEXT NOT NULL DEFAULT ''`); } catch { /* column exists */ }
      }
      return database;
    })();
  }
  return dbPromise;
}

function rowId(item: unknown, index: number): string {
  const record = item as Record<string, unknown>;
  const nested = (record.match ?? record.claim ?? record.project ?? record) as Record<string, unknown>;
  const id = nested?.id ?? record.id;
  return typeof id === "string" ? id : `row-${index}`;
}

export async function persistDataset(dataset: Dataset, items: unknown[], accountId: string): Promise<void> {
  try {
    const database = await db();
    const now = Date.now();
    await database.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync(`DELETE FROM ${dataset} WHERE accountId = ?`, [accountId]);
      for (let index = 0; index < items.length; index++) {
        await txn.runAsync(
          `INSERT OR REPLACE INTO ${dataset} (id, accountId, json, fetchedAt) VALUES (?, ?, ?, ?)`,
          [`${accountId}:${rowId(items[index], index)}`, accountId, JSON.stringify(items[index]), now]
        );
      }
    });
  } catch {
    // persistence is an optimization, never a render-path failure
  }
}

export async function readPersistedDataset(dataset: Dataset, accountId: string): Promise<unknown[] | undefined> {
  try {
    const database = await db();
    const rows = await database.getAllAsync<{ json: string }>(`SELECT json FROM ${dataset} WHERE accountId = ? ORDER BY fetchedAt DESC`, [accountId]);
    if (rows.length === 0) return undefined;
    return rows.map((row) => JSON.parse(row.json) as unknown);
  } catch {
    return undefined;
  }
}

export async function wipePersistedDatasets(): Promise<void> {
  try {
    const database = await db();
    for (const dataset of DATASETS) await database.execAsync(`DELETE FROM ${dataset}`);
  } catch {
    // best effort; memory/generation isolation still prevents leakage
  }
}
