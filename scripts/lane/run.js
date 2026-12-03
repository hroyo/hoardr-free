#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { laneCommandMatrix, renderLaneMatrix } from "./matrix.js";
import { assertNoImplicitDotenv, loadLaneEnv, validateRequiredKeys } from "./env.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [lane, command, ...passthrough] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane) || !command || !(command in laneCommandMatrix)) {
  console.error(renderLaneMatrix(command));
  process.exit(2);
}

try {
  assertNoImplicitDotenv(root);
  const { values, files } = loadLaneEnv(root, lane);
  if (values.HOARDR_LANE && values.HOARDR_LANE !== lane) {
    throw new Error(`Lane env mismatch: HOARDR_LANE=${values.HOARDR_LANE} but command requested ${lane}.`);
  }

  const required = {
    start: [],
    build: [],
    deploy: ["VERCEL_PROJECT_NAME", "VERCEL_SCOPE", "VERCEL_REGIONS"],
    "db:push": ["DATABASE_URL_DIRECT", "NEON_PROJECT_ID", "NEON_DATABASE", "NEON_ROLE"]
  }[command] ?? [];
  validateRequiredKeys(values, required);

  const childEnv = {
    ...process.env,
    ...values,
    HOARDR_LANE: lane,
    HOARDR_LANE_ENV_FILES: files.join(":"),
    EXPO_NO_DOTENV: "1",
    NODE_ENV: lane === "prod" ? "production" : "development"
  };

  const commands = {
    start: ["pnpm", ["turbo", "run", "dev", "--parallel", "--filter=@hoardr/api", "--filter=@hoardr/web", "--filter=@hoardr/mobile", ...passthrough]],
    build: ["pnpm", ["turbo", "run", "build", ...passthrough]],
    deploy: ["vercel", ["deploy", "--yes", "--prod", "--project", values.VERCEL_PROJECT_NAME, "--scope", values.VERCEL_SCOPE, "--regions", values.VERCEL_REGIONS, ...passthrough]],
    "db:push": ["pnpm", ["--filter", "@hoardr/db", "db:push", ...passthrough]]
  };

  const [bin, args] = commands[command];
  console.log(`lane=${lane} command=${command} envFiles=${files.map((file) => file.replace(`${root}/`, "")).join(",") || "none"}`);
  if (command === "deploy") {
    const build = spawnSync("pnpm", ["turbo", "run", "build"], { cwd: root, env: childEnv, stdio: "inherit", shell: false });
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  const result = spawnSync(bin, args, { cwd: root, env: childEnv, stdio: "inherit", shell: false });
  process.exit(result.status ?? 1);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
