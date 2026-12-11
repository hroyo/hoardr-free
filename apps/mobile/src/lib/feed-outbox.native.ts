import * as SQLite from "expo-sqlite";
import { sendFeedInteraction, type AppliedFold, type FeedInteractionKind, type FeedPassReason } from "./api";

/** Feed-interaction outbox — the offline-write half of sendFeedInteraction.
 * Only idempotent fold-writes belong here: pass/save/unsave/steer_more replay
 * safely (server milestone dedupe + the preserved idempotency key makes
 * exactly-once). `open` is a stat, `claim` is a race mutation — both must
 * fail fast offline rather than queue (same boundary as exchange_outbox). */
export type FeedInteractionInput = {
  kind: FeedInteractionKind;
  listingId: string;
  reason?: FeedPassReason;
  contextTag?: string;
  wildcard?: boolean;
};

export type OutboxFeedInteraction = {
  id: string;
  accountId: string;
  listingId: string;
  input: FeedInteractionInput;
  idempotencyKey: string;
  createdAt: string;
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;
function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await SQLite.openDatabaseAsync("hoardr-offline.db");
      await database.execAsync(`CREATE TABLE IF NOT EXISTS feed_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        accountId TEXT NOT NULL,
        listingId TEXT NOT NULL,
        inputJson TEXT NOT NULL,
        idempotencyKey TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );`);
      return database;
    })();
  }
  return dbPromise;
}

export async function enqueueFeedInteraction(row: Omit<OutboxFeedInteraction, "createdAt">): Promise<void> {
  const database = await db();
  await database.runAsync(
    "INSERT OR REPLACE INTO feed_outbox (id, accountId, listingId, inputJson, idempotencyKey, createdAt) VALUES (?, ?, ?, ?, ?, ?)",
    [row.id, row.accountId, row.listingId, JSON.stringify(row.input), row.idempotencyKey, new Date().toISOString()]
  );
}

export async function listFeedOutbox(accountId: string): Promise<OutboxFeedInteraction[]> {
  try {
    const database = await db();
    const rows = await database.getAllAsync<Omit<OutboxFeedInteraction, "input"> & { inputJson: string }>(
      "SELECT * FROM feed_outbox WHERE accountId = ? ORDER BY createdAt ASC",
      [accountId]
    );
    return rows.map((row) => ({ ...row, input: JSON.parse(row.inputJson) as FeedInteractionInput }));
  } catch {
    return [];
  }
}

export async function removeFeedOutboxMessage(id: string): Promise<void> {
  const database = await db();
  await database.runAsync("DELETE FROM feed_outbox WHERE id = ?", [id]);
}

/** Undo on a not-yet-flushed write: drop the queued rows for that listing —
 * the gesture never reaches the server, no reversal needed. */
export async function removeFeedOutboxForListing(accountId: string, listingId: string): Promise<void> {
  const database = await db();
  await database.runAsync("DELETE FROM feed_outbox WHERE accountId = ? AND listingId = ?", [accountId, listingId]);
}

/** sendFeedInteraction with an offline fallback: on failure the gesture is
 * queued with its idempotency key and resolves [] — callers render as
 * written (queued writes flush on the next hydrate). A queue write failure
 * rethrows so callers still see a real error. */
export async function sendFeedInteractionOrQueue(input: FeedInteractionInput, accountId: string | undefined): Promise<AppliedFold[]> {
  const idempotencyKey = `feed-react-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    return await sendFeedInteraction({ ...input, idempotencyKey });
  } catch (cause) {
    if (!accountId) throw cause;
    await enqueueFeedInteraction({ id: idempotencyKey, accountId, listingId: input.listingId, input, idempotencyKey });
    return [];
  }
}

/** Replays in insertion order, stop at the first failure to preserve ordering
 * — the next hydrate retries. Same contract as replayExchangeOutbox. */
export async function replayFeedOutbox(accountId: string): Promise<void> {
  const rows = await listFeedOutbox(accountId);
  for (const row of rows) {
    try {
      await sendFeedInteraction({ ...row.input, idempotencyKey: row.idempotencyKey });
      await removeFeedOutboxMessage(row.id);
    } catch {
      return;
    }
  }
}
