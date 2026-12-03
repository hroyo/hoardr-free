#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const NEON_CLI = ["npx", ["--yes", "neonctl@9.12.1"]];

function neon(args, options = {}) {
  return execFileSync(NEON_CLI[0], [...NEON_CLI[1], ...args], {
    encoding: "utf8",
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    ...options
  }).trim();
}

function requiredEnv(key) {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function usage() {
  console.error("Usage: node scripts/lane/neon-ci-branch.mjs <create|delete> --output <state.json>");
  process.exit(2);
}

const [action, ...rest] = process.argv.slice(2);
const outputIndex = rest.indexOf("--output");
const outputPath = outputIndex >= 0 ? rest[outputIndex + 1] : undefined;
if (!action || !outputPath) usage();

const projectId = process.env.NEON_DEV_PROJECT_ID ?? requiredEnv("NEON_PROJECT_ID");
// neonctl uses NEON_API_KEY automatically in CI and the authenticated local CLI context outside CI.
const database = process.env.NEON_DEV_DATABASE ?? process.env.NEON_DATABASE ?? "hoardr";
const role = process.env.NEON_DEV_ROLE ?? process.env.NEON_ROLE ?? "hoardr_owner";
const parent = process.env.NEON_DEV_PARENT_BRANCH ?? process.env.NEON_BRANCH ?? "main";

if (action === "create") {
  const suffix = `${process.env.GITHUB_RUN_ID ?? "local"}-${Date.now()}`.replace(/[^a-zA-Z0-9-]/g, "-").toLowerCase();
  const name = `ci-${suffix}`.slice(0, 120);
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const createdRaw = neon(["branches", "create", "--project-id", projectId, "--name", name, "--parent", parent, "--schema-only", "--expires-at", expiresAt, "--no-secrets", "-o", "json"]);
  const created = JSON.parse(createdRaw);
  const branch = created.branch ?? created;
  const databaseUrl = neon(["connection-string", name, "--project-id", projectId, "--database-name", database, "--role-name", role]);
  const databaseUrlPooled = neon(["connection-string", name, "--project-id", projectId, "--database-name", database, "--role-name", role, "--pooled"]);
  writeFileSync(outputPath, JSON.stringify({
    branchId: branch.id,
    branchName: branch.name ?? name,
    projectId,
    database,
    role,
    databaseUrl,
    databaseUrlPooled,
    expiresAt
  }, null, 2));
  console.log(`created ephemeral Neon branch ${branch.name ?? name}`);
} else if (action === "delete") {
  const state = JSON.parse(readFileSync(outputPath, "utf8"));
  neon(["branches", "delete", state.branchId ?? state.branchName, "--project-id", projectId]);
  console.log(`deleted ephemeral Neon branch ${state.branchName}`);
} else {
  usage();
}
