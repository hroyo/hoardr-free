import * as SQLite from "expo-sqlite";
import { postExchangeTurn, type ClientExchangeTurnPayload } from "./api";

/** §4c-O5/O6 exchange-message outbox. Only composable text turns belong here;
 * claims, proposals, accepts, reports, and handoff confirmations are race
 * mutations and must fail immediately offline rather than queue. */
export type OutboxExchangeMessage = {
  id: string;
  accountId: string;
  claimId: string;
  payload: ClientExchangeTurnPayload;
  idempotencyKey: string;
  createdAt: string;
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;
function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await SQLite.openDatabaseAsync("hoardr-offline.db");
      await database.execAsync(`CREATE TABLE IF NOT EXISTS exchange_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        accountId TEXT NOT NULL,
        claimId TEXT NOT NULL,
        payloadJson TEXT NOT NULL,
        idempotencyKey TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );`);
      return database;
    })();
  }
  return dbPromise;
}

export async function enqueueExchangeMessage(input: Omit<OutboxExchangeMessage, "createdAt">): Promise<void> {
  const database = await db();
  await database.runAsync(
    "INSERT OR REPLACE INTO exchange_outbox (id, accountId, claimId, payloadJson, idempotencyKey, createdAt) VALUES (?, ?, ?, ?, ?, ?)",
    [input.id, input.accountId, input.claimId, JSON.stringify(input.payload), input.idempotencyKey, new Date().toISOString()]
  );
}

export async function listExchangeOutbox(accountId: string, claimId?: string): Promise<OutboxExchangeMessage[]> {
  try {
    const database = await db();
    const rows = claimId
      ? await database.getAllAsync<Omit<OutboxExchangeMessage, "payload"> & { payloadJson: string }>("SELECT * FROM exchange_outbox WHERE accountId = ? AND claimId = ? ORDER BY createdAt ASC", [accountId, claimId])
      : await database.getAllAsync<Omit<OutboxExchangeMessage, "payload"> & { payloadJson: string }>("SELECT * FROM exchange_outbox WHERE accountId = ? ORDER BY createdAt ASC", [accountId]);
    return rows.map((row) => ({ ...row, payload: JSON.parse(row.payloadJson) as ClientExchangeTurnPayload }));
  } catch {
    return [];
  }
}

export async function removeExchangeOutboxMessage(id: string): Promise<void> {
  const database = await db();
  await database.runAsync("DELETE FROM exchange_outbox WHERE id = ?", [id]);
}

/** Replays in insertion order. The idempotency key was generated at user-action
 * time and survives restart, so server receipt dedupe makes replay exactly-once. */
export async function replayExchangeOutbox(accountId: string): Promise<void> {
  const rows = await listExchangeOutbox(accountId);
  for (const row of rows) {
    try {
      await postExchangeTurn(row.claimId, row.payload, row.idempotencyKey);
      await removeExchangeOutboxMessage(row.id);
    } catch {
      // Stop at the first failure to preserve ordering; the next reconnect retries.
      return;
    }
  }
}
