import postgres from "postgres";
import { getWritable } from "workflow";
import { scanStats, type AgentScanStats } from "../realtime/agent-reads.js";
import type { HelloScanStreamEvent } from "./hello-scan.js";

const scanStatsFixtureKey = "__HOARDR_WORKFLOW_SCAN_STATS_FIXTURE__";

type WorkflowTestGlobal = typeof globalThis & {
  [scanStatsFixtureKey]?: AgentScanStats;
};

/**
 * Writes one event to the run's durable stream. Stream operations are only
 * legal in steps; workflow functions orchestrate the calls.
 */
export async function writeHelloScanProgress(event: HelloScanStreamEvent): Promise<void> {
  "use step";

  const writer = getWritable<HelloScanStreamEvent>().getWriter();
  try {
    await writer.write(event);
  } finally {
    writer.releaseLock();
  }
}

export async function closeHelloScanProgress(): Promise<void> {
  "use step";

  await getWritable<HelloScanStreamEvent>().close();
}

/**
 * Read-only domain projection used by the scaffolding workflow. Production
 * uses a narrow one-query SQL client rather than instantiating every API
 * service inside the step bundle; tests install an in-process fixture so
 * workflow integration tests remain deterministic and offline.
 */
export async function readHelloScanStats(): Promise<AgentScanStats> {
  "use step";

  if (process.env.NODE_ENV === "test") {
    const fixture = (globalThis as WorkflowTestGlobal)[scanStatsFixtureKey];
    if (fixture) return fixture;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || databaseUrl.includes("replace-")) {
    throw new Error("DATABASE_URL must be configured before hello-scan workflow stats are read.");
  }

  // scanStats only uses `.sql`; keep this scaffold narrow and read-only rather
  // than instantiating the whole API composition root inside a step bundle.
  const sql = postgres(databaseUrl, { prepare: false });
  try {
    return await scanStats({ sql, db: undefined as never });
  } finally {
    await sql.end({ timeout: 1 });
  }

}
