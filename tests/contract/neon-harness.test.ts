import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

function parseEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  return Object.fromEntries(readFileSync(path, "utf8").split(/\r?\n/).flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return [];
    const index = trimmed.indexOf("=");
    return index > 0 ? [[trimmed.slice(0, index), trimmed.slice(index + 1)]] : [];
  }));
}

const root = process.cwd();
const env = {
  ...parseEnv(join(root, "env/dev.env")),
  ...parseEnv(join(root, "env/dev.local.env")),
  ...process.env
};

const statePath = join(root, ".neon-ci-contract-state.json");
let createdBranch = false;
let sql: postgres.Sql | undefined;

beforeAll(async () => {
  if (!env.NEON_PROJECT_ID || env.NEON_PROJECT_ID.includes("replace-")) {
    throw new Error("NEON_PROJECT_ID is required for the contract test; run with dev lane env or CI secrets.");
  }

  execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "create", "--output", statePath], {
    cwd: root,
    env: env as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  createdBranch = true;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  sql = postgres(state.databaseUrl, { prepare: false, max: 1 });
}, 60_000);

afterAll(async () => {
  if (sql) await sql.end({ timeout: 5 });
  if (createdBranch && existsSync(statePath)) {
    try {
      execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "delete", "--output", statePath], {
        cwd: root,
        env: env as NodeJS.ProcessEnv,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } finally {
      rmSync(statePath, { force: true });
    }
  }
}, 60_000);

describe("live ephemeral Neon dev branch", () => {
  it("creates an isolated branch with pgvector and postgis, executes SQL, and tears down", async () => {
    expect(sql).toBeDefined();
    const extensions = await sql!<{ extname: string; extversion: string }[]>`
      select extname, extversion from pg_extension where extname in ('vector', 'postgis') order by extname
    `;
    expect(Object.fromEntries(extensions.map((row) => [row.extname, row.extversion]))).toMatchObject({
      postgis: expect.any(String),
      vector: expect.any(String)
    });

    await sql!`create table wave0_contract_smoke (id text primary key, created_at timestamptz not null default now())`;
    await sql!`insert into wave0_contract_smoke (id) values ('contract-smoke')`;
    const rows = await sql!`select id from wave0_contract_smoke where id = 'contract-smoke'`;
    expect(rows).toHaveLength(1);
  }, 30_000);
});
