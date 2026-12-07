#!/usr/bin/env tsx
import postgres from "postgres";
import { isSeedJudgePolicyDecisionConfig, parseJudgePolicyConfigJson, seedJudgePolicyConfigJson, seedJudgePolicyVersionId } from "../../packages/core/src/domains/judge/service.js";
import { resolveAdminScriptLane } from "./script-lane.js";

type PolicyRow = {
  id: string;
  domain: string;
  version: number;
  status: string;
  config_json: Record<string, unknown> | string;
  promoted_at: Date | null;
};

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

const { lane, values } = resolveAdminScriptLane();
const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) {
  throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env. Never run schema seeds over a pooled or ambient connection.`);
}

const generatedSeedId = seedJudgePolicyVersionId();
const seedConfig = seedJudgePolicyConfigJson();
const sql = postgres(connectionString, { prepare: false, max: 1 });

try {
  const indexRows = await sql<Array<{ indexdef: string }>>`
    select indexdef from pg_indexes
    where schemaname = 'public' and tablename = 'policy_versions' and indexname = 'policy_versions_one_promoted_per_domain'
  `;
  if (indexRows.length !== 1 || !indexRows[0]!.indexdef.includes("WHERE")) {
    throw new Error(`policy_versions_one_promoted_per_domain is missing in the ${lane} lane. Run pnpm db:push:${lane} first; the seed refuses to create data without the structural guard.`);
  }

  const rows = await sql<PolicyRow[]>`
    select id, domain, version, status, config_json, promoted_at
    from policy_versions
    where domain = 'judge'
  `;

  const versionOne = rows.find((row) => row.version === 1);
  const targetId = versionOne?.id ?? generatedSeedId;
  const otherPromoted = rows.filter((row) => row.status === "PROMOTED" && row.id !== targetId);
  if (otherPromoted.length > 0) {
    throw new Error(`Refusing to seed over existing promoted judge policy rows: ${otherPromoted.map((row) => row.id).join(", ")}. Policy migration is a human decision.`);
  }
  if (!versionOne) {
    const seedIdRow = rows.find((row) => row.id === generatedSeedId);
    if (seedIdRow) throw new Error(`Seed id ${generatedSeedId} is already attached to version ${seedIdRow.version}; refusing to rewrite history.`);
  }
  if (versionOne && !isSeedJudgePolicyDecisionConfig(jsonObject(versionOne.config_json))) {
    throw new Error("Existing judge policy version 1 does not match ORIGINAL_JUDGE_POLICY_V1_CONFIG; refusing to overwrite operator-authored policy state.");
  }

  const now = new Date().toISOString();
  await sql`
    insert into policy_versions (id, domain, version, status, config_json, metrics_json, promoted_at)
    values (${targetId}, 'judge', 1, 'PROMOTED', ${sql.json(seedConfig)}::jsonb, '{}'::jsonb, ${now})
    on conflict (domain, version) do update
    set status = 'PROMOTED',
        config_json = excluded.config_json,
        promoted_at = coalesce(policy_versions.promoted_at, excluded.promoted_at)
  `;

  const verification = await sql<Array<{ config_json: Record<string, unknown> | string }>>`
    select config_json from policy_versions
    where domain = 'judge' and status = 'PROMOTED' and id = ${targetId} and version = 1
  `;
  const totalPromoted = await sql<Array<{ count: string | number }>>`
    select count(*) as count from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  const verifiedConfigJson = verification[0]?.config_json == null ? undefined : jsonObject(verification[0].config_json);
  const parsedVerifiedConfig = verifiedConfigJson ? parseJudgePolicyConfigJson(verifiedConfigJson) : { error: "missing config_json" };
  if (
    verification.length !== 1
    || Number(totalPromoted[0]?.count ?? 0) !== 1
    || "error" in parsedVerifiedConfig
    || !verifiedConfigJson
    || typeof verification[0]?.config_json === "string"
    || !isSeedJudgePolicyDecisionConfig(verifiedConfigJson)
  ) {
    throw new Error(`Seed write completed but verification did not observe exactly one promoted judge policy at the seed id with a valid seeded config${"error" in parsedVerifiedConfig ? `: ${parsedVerifiedConfig.error}` : "."}`);
  }

  console.log(JSON.stringify({
    lane,
    seeded: { id: targetId, domain: "judge", version: 1, status: "PROMOTED", configJson: seedConfig },
    structuralGuard: indexRows[0]!.indexdef,
    promotedCount: Number(totalPromoted[0]!.count)
  }, null, 2));
} finally {
  await sql.end({ timeout: 5 });
}
