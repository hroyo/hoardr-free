#!/usr/bin/env tsx
// Throwaway audit: replay the deterministic pre-filter over every dev listing
// and dump the survivors (what would reach the model) for human review of
// "things we don't want that a gate could kill."
import postgres from "postgres";
import { deterministicTypedAnswers, evaluatePreFilterGates, parseJudgePolicyConfigJson } from "../../packages/core/src/domains/judge/service.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { values } = resolveAdminScriptLane();
const sql = postgres(values.DATABASE_URL!, { prepare: false, max: 1 });

const policies = await sql<Array<{ config_json: Record<string, unknown> }>>`
  select config_json from policy_versions where domain = 'judge' and status = 'PROMOTED' limit 1
`;
const parsed = parseJudgePolicyConfigJson(policies[0]!.config_json);
if ("error" in parsed) throw new Error(parsed.error);
const config = parsed.config;

const rows = await sql<Array<{
  id: string; title: string; description: string; status: string;
  neighborhood: string | null; latitude: number | null; longitude: number | null;
  image_keys: string[]; attributes_json: Record<string, unknown>; created_at: string;
}>>`
  select id, title, description, status, neighborhood, latitude, longitude,
         image_keys, attributes_json, created_at::text
  from listings order by created_at asc
`;

const pass: Array<{ id: string; title: string; description: string; ageH: number | undefined }> = [];
const fireCounts = new Map<string, number>();
for (const row of rows) {
  const listing = {
    ...row,
    imageKeys: Array.isArray(row.image_keys) ? row.image_keys : [],
    attributesJson: row.attributes_json ?? {},
    createdAt: row.created_at
  };
  const answers = deterministicTypedAnswers(listing as never);
  const gates = evaluatePreFilterGates(answers, config);
  for (const g of gates.fired) fireCounts.set(g.key, (fireCounts.get(g.key) ?? 0) + 1);
  if (gates.outcome === "pass") {
    pass.push({ id: row.id, title: row.title, description: row.description.slice(0, 400), ageH: answers.postAgeHours });
  }
}

console.log(`total=${rows.length} pass=${pass.length} fired=${[...fireCounts.entries()].map(([k, n]) => `${k}:${n}`).join(",")}`);
console.log("=== SURVIVORS ===");
for (const p of pass) {
  console.log(`${p.id}\tage=${p.ageH}h\t${p.title.replace(/\s+/g, " ").slice(0, 80)}\t${p.description.replace(/\s+/g, " ").slice(0, 160)}`);
}
await sql.end();
