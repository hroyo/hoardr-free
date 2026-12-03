import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export type HoardrDbClient = {
  db: PostgresJsDatabase;
  sql: postgres.Sql;
};

export function createDbClient(connectionString: string): HoardrDbClient {
  const sql = postgres(connectionString, { prepare: false });
  return { db: drizzle(sql), sql };
}

export async function closeDbClient(client: HoardrDbClient): Promise<void> {
  await client.sql.end({ timeout: 5 });
}
