#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLaneEnv, parseEnvFile } from "./env.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [lane, artifactScope = "all"] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane ?? "")) {
  console.error("Usage: node scripts/lane/audit-artifacts.js <dev|prod>");
  process.exit(2);
}

const artifactRootSets = {
  all: [
    "apps/web/.next",
    "apps/api/dist",
    "apps/worker/dist",
    "apps/actors/dist",
    "apps/mobile/dist",
    ".vercel/output",
    "apps/web/.vercel/output",
    "apps/api/.vercel/output"
  ],
  api: [
    "apps/api/dist",
    "apps/api/.vercel/output"
  ]
};
if (!(artifactScope in artifactRootSets)) {
  console.error(`Unknown artifact audit scope '${artifactScope}'. Expected one of: ${Object.keys(artifactRootSets).join(", ")}`);
  process.exit(2);
}
const artifactRoots = artifactRootSets[artifactScope].map((path) => join(root, path)).filter(existsSync);

if (artifactRoots.length === 0) {
  console.error("No build artifacts found to audit. Run the explicit lane build first.");
  process.exit(1);
}

const otherLane = lane === "dev" ? "prod" : "dev";
const laneValues = {
  ...parseEnvFile(join(root, "env", `${lane}.example.env`)),
  ...parseEnvFile(join(root, "env", `${lane}.env`))
};
const otherLaneValues = {
  ...parseEnvFile(join(root, "env", `${otherLane}.example.env`)),
  ...parseEnvFile(join(root, "env", `${otherLane}.env`))
};

function isPlaceholder(value) {
  return !value || value.includes("replace-") || value.includes("user:password@host");
}

function hostOf(value) {
  if (!value) return undefined;
  try {
    return new URL(value).host;
  } catch {
    return undefined;
  }
}

function addSignal(signals, value, label) {
  if (!value || isPlaceholder(value)) return;
  if (value.length < 8) return;
  signals.set(value, label);
}

const foreignSignals = new Map();
for (const value of [hostOf(otherLaneValues.EXPO_PUBLIC_API_BASE_URL), hostOf(otherLaneValues.API_BASE_URL), otherLaneValues.EXPO_PUBLIC_EXPECTED_API_HOST]) {
  addSignal(foreignSignals, value, "foreign-lane API host");
}
for (const [key, label] of [
  ["NEON_PROJECT_ID", "foreign-lane Neon project id"],
  ["NEON_DATABASE_HOST", "foreign-lane Neon host"],
  ["NEON_DATABASE_DIRECT_HOST", "foreign-lane Neon direct host"],
  ["R2_BUCKET", "foreign-lane R2 bucket"]
]) {
  addSignal(foreignSignals, otherLaneValues[key], label);
}

for (const marker of lane === "dev" ? ["hoardr-prod"] : ["hoardr-dev", "localhost:8787", "127.0.0.1:8787", "10.0.2.2:8787"]) {
  foreignSignals.set(marker, "built-in foreign-lane marker");
}

const embeddedSecretSignals = new Map();
for (const values of [laneValues, otherLaneValues]) {
  for (const key of ["DATABASE_URL", "DATABASE_URL_DIRECT"]) {
    addSignal(embeddedSecretSignals, values[key], "embedded database credential");
  }
}

const files = [];
const skippedDirectories = new Set(["cache", "node_modules"]);
function visit(path) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    if (!skippedDirectories.has(path.split("/").pop())) {
      for (const entry of readdirSync(path)) visit(join(path, entry));
    }
    return;
  }
  if (stat.isFile() && stat.size <= 8 * 1024 * 1024) files.push(path);
}
for (const artifactRoot of artifactRoots) visit(artifactRoot);

if (files.length === 0) {
  console.error(`Build artifacts exist but no auditable files were found under ${artifactRoots.map((path) => relative(root, path)).join(", ")}.`);
  process.exit(1);
}

const findings = [];
for (const file of files) {
  const content = readFileSync(file, "utf8");
  for (const [needle, label] of embeddedSecretSignals) {
    if (content.includes(needle)) findings.push({ file, label, secret: true });
  }
  for (const [needle, label] of foreignSignals) {
    if (content.includes(needle)) findings.push({ file, label, needle });
  }
}

if (findings.length > 0) {
  console.error(`Artifact lane audit failed for lane=${lane}:`);
  for (const finding of findings.slice(0, 20)) {
    console.error(`- ${relative(root, finding.file)} contains ${finding.label}${finding.needle ? ` '${finding.needle}'` : ""}`);
  }
  if (findings.length > 20) console.error(`- ...and ${findings.length - 20} more`);
  process.exit(1);
}

console.log(`artifact lane audit passed lane=${lane} scope=${artifactScope} files=${files.length} roots=${artifactRoots.map((path) => relative(root, path)).join(",")}`);
