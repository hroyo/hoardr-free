#!/usr/bin/env tsx
// Plan 16 M1 — live golden replay. Plays every corpus fixture through the real
// GatewayJudgeModelPort on the production prompt path, scores answers against
// human labels, computes calibration (per-band accuracy, Brier, AUROC), and
// attaches the immutable artifact at metrics_json.liveGolden[corpusHash] on
// the PROMOTED judge row. Manual runs only until M5 schedules it.
// Usage: npx tsx scripts/lane/eval-live.ts [--dry-run] [--model provider/id]
import postgres from "postgres";
import { resolveAdminScriptLane } from "./script-lane.js";
import {
  formatLiveReplayReport,
  runLiveGoldenReplay
} from "../../packages/core/src/domains/judge/live-replay.js";
import type { PolicyVersion } from "../../packages/contracts/src/domains/judge.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const modelArg = args.find((a) => a.startsWith("--model="))?.split("=")[1];

const { values, env } = resolveAdminScriptLane();
if (env.AI_GATEWAY_API_KEY) process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;
const sql = postgres(values.DATABASE_URL!, { prepare: false, max: 1 });

const rows = await sql<Array<{ id: string; domain: string; status: string; config_json: Record<string, unknown>; metrics_json: Record<string, unknown> | string; created_at: Date | string }>>`
  select id, domain, status, config_json, metrics_json, created_at
  from policy_versions
  where domain = 'judge' and status = 'PROMOTED'
  order by created_at asc
`;
if (rows.length !== 1) {
  console.error(`expected exactly one PROMOTED judge policy, found ${rows.length}`);
  process.exit(1);
}
const row = rows[0]!;
const policy: PolicyVersion = {
  id: row.id as PolicyVersion["id"],
  domain: row.domain,
  status: row.status as PolicyVersion["status"],
  configJson: typeof row.config_json === "string" ? JSON.parse(row.config_json) : row.config_json,
  createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString()
};

console.log(`replaying corpus through live model on ${policy.id} (${modelArg ?? "default model"})…`);
const { artifact } = await runLiveGoldenReplay({ policy, ...(modelArg ? { model: modelArg } : {}), logger: (level, msg, ctx) => console.error(`[${level}] ${msg}`, ctx ?? "") });
console.log("\n" + formatLiveReplayReport(artifact));

if (dryRun) {
  console.log("\n--dry-run: artifact NOT attached.");
} else {
  const attached = await sql<Array<{ id: string }>>`
    update policy_versions
    set metrics_json = jsonb_set(coalesce(metrics_json, '{}'::jsonb), array['liveGolden', ${artifact.corpusHash}], ${JSON.stringify(artifact)}::jsonb, true)
    where id = ${row.id} and domain = 'judge' and status = 'PROMOTED'
      and coalesce(metrics_json, '{}'::jsonb) #> array['liveGolden', ${artifact.corpusHash}] is null
    returning id
  `;
  if (attached.length === 0) {
    console.log(`\nartifact for corpus ${artifact.corpusHash} already exists on ${row.id} — write-once refused. Bump the corpus or remove the key intentionally.`);
  } else {
    console.log(`\nattached metrics_json.liveGolden["${artifact.corpusHash}"] to ${row.id}`);
  }
}
await sql.end();
