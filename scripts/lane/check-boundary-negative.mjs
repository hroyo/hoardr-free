import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const fixtureRoot = path.join(root, "packages/core/src/domains");
const fixtureRootExisted = existsSync(fixtureRoot);
const fixtures = [
  {
    file: "packages/contracts/src/__boundary-negative__.ts",
    source: 'import { createApp } from "@hoardr/api";\nconsole.log(createApp);\n',
    label: "contracts -> api"
  },
  {
    file: "apps/worker/src/__boundary-negative__.ts",
    source: 'import { createDbClient } from "@hoardr/db";\nconsole.log(createDbClient);\n',
    label: "worker -> db"
  },
  {
    file: "packages/core/src/domains/identity/__boundary-cross-domain__.ts",
    source: 'import { ledgerNegativeExport } from "../ledger/__boundary-cross-domain-target";\nconsole.log(ledgerNegativeExport);\n',
    label: "cross-domain identity -> ledger"
  },
  {
    file: "packages/core/src/domains/ledger/__boundary-cross-domain-target.ts",
    source: 'export const ledgerNegativeExport = "ledger";\n',
    label: "cross-domain fixture target",
    targetOnly: true
  },
  {
    file: "packages/core/src/domains/identity/__boundary-vendor__.ts",
    source: 'import Stripe from "stripe";\nconsole.log(Stripe);\n',
    label: "direct vendor import in domain"
  }
];

function run(command, args) {
  return spawnSync(command, args, { cwd: root, encoding: "utf8", shell: false });
}

let failures = 0;
try {
  for (const fixture of fixtures) {
    const absolute = path.join(root, fixture.file);
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, fixture.source);
  }

  for (const fixture of fixtures.filter((item) => !item.targetOnly)) {
    const eslint = run("pnpm", ["exec", "eslint", fixture.file]);
    if (eslint.status === 0) {
      console.error(`eslint boundary negative-test failed: ${fixture.label} was allowed`);
      failures += 1;
    }

    const cruise = run("pnpm", ["exec", "dependency-cruiser", fixture.file, "--config", ".dependency-cruiser.cjs"]);
    if (cruise.status === 0) {
      console.error(`dependency-cruiser boundary negative-test failed: ${fixture.label} was allowed`);
      failures += 1;
    }
  }
} finally {
  for (const fixture of fixtures) rmSync(path.join(root, fixture.file), { force: true });
  if (!fixtureRootExisted) rmSync(fixtureRoot, { recursive: true, force: true });
}

if (failures > 0) process.exit(1);
console.log("boundary negative-tests passed: reverse-DAG, worker->db, cross-domain, and direct-vendor imports are rejected by both eslint-plugin-boundaries and dependency-cruiser");
