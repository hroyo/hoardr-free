#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { laneCommandMatrix, renderLaneMatrix } from "./matrix.js";
import { assertNoImplicitDotenv, controlledInheritedEnv, loadLaneEnv, validateLaneDistinction, validateLaneValues, validateRequiredKeys } from "./env.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mobileRoot = join(root, "apps", "mobile");
const [lane, command, ...passthrough] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane) || !command || !(command in laneCommandMatrix)) {
  console.error(renderLaneMatrix(command));
  process.exit(2);
}

function commandNodeEnv(selectedCommand) {
  return selectedCommand === "start" ? "development" : "production";
}

let cachedRuntimeIdentity;
function runtimeIdentity() {
  if (cachedRuntimeIdentity) return cachedRuntimeIdentity;
  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const inheritedRevision = process.env.HOARDR_REVISION ?? process.env.GITHUB_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA;
  let revision = inheritedRevision;
  if (!revision) {
    const git = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", shell: false });
    if (git.status === 0) revision = git.stdout.trim();
  }
  if (!revision) {
    throw new Error("Could not prove the git revision for lane runtime identity. Run lane commands from a git checkout or provide GITHUB_SHA/VERCEL_GIT_COMMIT_SHA.");
  }
  cachedRuntimeIdentity = {
    HOARDR_VERSION: process.env.HOARDR_VERSION ?? packageJson.version,
    HOARDR_REVISION: revision
  };
  return cachedRuntimeIdentity;
}

function baseChildEnv(values, selectedLane, files, selectedCommand) {
  return {
    ...controlledInheritedEnv(),
    ...values,
    ...runtimeIdentity(),
    HOARDR_LANE: selectedLane,
    HOARDR_LANE_ENV_FILES: files.join(":"),
    HOARDR_ALLOW_LOCAL_LANE_CROSSING: selectedCommand === "start" ? "1" : "0",
    EXPO_NO_DOTENV: "1",
    NODE_ENV: commandNodeEnv(selectedCommand)
  };
}

function mobileChildEnv(values, selectedLane, files, selectedCommand) {
  const env = controlledInheritedEnv();
  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith("EXPO_PUBLIC_") || key.startsWith("EXPO_") || key.startsWith("EAS_") || key === "HOARDR_NATIVE_PROFILE") {
      env[key] = value;
    }
  }
  env.HOARDR_LANE = selectedLane;
  env.HOARDR_LANE_ENV_FILES = files.join(":");
  env.EXPO_NO_DOTENV = "1";
  env.NODE_ENV = commandNodeEnv(selectedCommand);
  return env;
}

function assertMobileProfile(selectedLane, args) {
  const profileIndex = args.indexOf("--profile");
  const profile = profileIndex >= 0 ? args[profileIndex + 1] : undefined;
  if (!profile) {
    throw new Error("build:mobile requires an explicit --profile. Use pnpm build:mobile:dev, pnpm build:mobile:preview, or pnpm build:mobile:prod.");
  }
  if (selectedLane === "prod" && profile !== "production") {
    throw new Error(`Prod lane mobile builds must use the production profile, not '${profile}'.`);
  }
  if (selectedLane === "dev" && !["development", "preview"].includes(profile)) {
    throw new Error(`Dev lane mobile builds must use the development or preview profile, not '${profile}'.`);
  }
  return profile;
}

function assertEasProfileMatchesLane(selectedLane, profile, values) {
  const easPath = join(mobileRoot, "eas.json");
  const eas = JSON.parse(readFileSync(easPath, "utf8"));
  const profileEnv = eas.build?.[profile]?.env ?? {};
  if (profileEnv.HOARDR_NATIVE_PROFILE !== profile) {
    throw new Error(`eas.json profile '${profile}' must set HOARDR_NATIVE_PROFILE=${profile}.`);
  }

  for (const key of ["EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"]) {
    if (profileEnv[key] !== values[key]) {
      throw new Error(`eas.json profile '${profile}' value for ${key} does not match env/${selectedLane}.env. Update the lane env example/profile pair together rather than letting mobile and server lane config drift.`);
    }
  }
}

function assertHostedApiConfig(values) {
  if (values.API_BASE_URL !== values.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error("API_BASE_URL and EXPO_PUBLIC_API_BASE_URL must match for a hosted lane deploy. Refusing to let server and mobile lane config drift.");
  }

  let url;
  try {
    url = new URL(values.API_BASE_URL);
  } catch {
    throw new Error("API_BASE_URL must be a valid URL for a hosted lane deploy.");
  }
  if (url.protocol !== "https:" || ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname)) {
    throw new Error("Hosted lane deploys require a non-local https API_BASE_URL. Localhost is valid for start/build development mode, never for deploy.");
  }
  if (url.host !== values.EXPO_PUBLIC_EXPECTED_API_HOST) {
    throw new Error(`API_BASE_URL host '${url.host}' does not exactly match EXPO_PUBLIC_EXPECTED_API_HOST '${values.EXPO_PUBLIC_EXPECTED_API_HOST}'.`);
  }
}

function deploymentUrlFromOutput(output) {
  const matches = [...output.matchAll(/https:\/\/[a-zA-Z0-9.-]+\.vercel\.app/g)].map((match) => match[0]);
  return matches.at(-1);
}

function assertDeploymentSpecificUrl(deploymentUrl, projectName, scope) {
  const host = new URL(deploymentUrl).host;
  const obviousAliases = new Set([`${projectName}.vercel.app`, `${projectName}-${scope}.vercel.app`]);
  if (obviousAliases.has(host)) {
    throw new Error(`Vercel output pointed at project alias ${host}, not an immutable deployment-specific URL. Refusing to verify a potentially stale alias.`);
  }
}

function runOrExit(bin, args, options) {
  const result = spawnSync(bin, args, { stdio: "inherit", shell: false, ...options });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

try {
  assertNoImplicitDotenv(root);
  const { values, files } = loadLaneEnv(root, lane);
  validateLaneValues(values, lane);
  validateLaneDistinction(root, values, lane);

  const required = {
    start: ["DATABASE_URL", "NEON_DATABASE_HOST", "API_BASE_URL", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    build: ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    deploy: ["DATABASE_URL", "NEON_DATABASE_HOST", "VERCEL_PROJECT_NAME", "VERCEL_SCOPE", "VERCEL_REGIONS", "API_BASE_URL", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    "db:push": ["DATABASE_URL", "DATABASE_URL_DIRECT", "NEON_DATABASE_HOST", "NEON_DATABASE_DIRECT_HOST", "NEON_PROJECT_ID", "NEON_DATABASE", "NEON_ROLE"],
    "db:migrate": ["DATABASE_URL", "DATABASE_URL_DIRECT", "NEON_DATABASE_HOST", "NEON_DATABASE_DIRECT_HOST", "NEON_PROJECT_ID", "NEON_DATABASE", "NEON_ROLE"],
    "build:mobile": ["EAS_PROJECT_OWNER", "EAS_PROJECT_ID", "EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"]
  }[command] ?? [];
  validateRequiredKeys(values, required, lane);

  const identity = runtimeIdentity();
  const runtimeIdentityDeployArgs = [
    "--env", `HOARDR_VERSION=${identity.HOARDR_VERSION}`,
    "--env", `HOARDR_REVISION=${identity.HOARDR_REVISION}`
  ];
  const commands = {
    start: {
      bin: "pnpm",
      args: ["turbo", "run", "dev", "--parallel", "--filter=@hoardr/api", "--filter=@hoardr/web", "--filter=@hoardr/mobile", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    build: {
      bin: "pnpm",
      args: ["turbo", "run", "build", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    deploy: {
      bin: "vercel",
      args: ["deploy", "--yes", "--prebuilt", "--prod", "--project", values.VERCEL_PROJECT_NAME, "--scope", values.VERCEL_SCOPE, "--regions", values.VERCEL_REGIONS, ...runtimeIdentityDeployArgs, ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    "db:push": {
      bin: "pnpm",
      args: ["--filter", "@hoardr/db", "db:push", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    "db:migrate": {
      bin: "pnpm",
      args: ["--filter", "@hoardr/db", "db:migrate", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    "build:mobile": {
      bin: "npx",
      args: ["--yes", "eas-cli@latest", "build", ...passthrough],
      cwd: mobileRoot,
      env: mobileChildEnv(values, lane, files, command)
    }
  };

  const selected = commands[command];
  if (command === "build:mobile") {
    const profile = assertMobileProfile(lane, passthrough);
    assertEasProfileMatchesLane(lane, profile, values);
  }
  if (command === "deploy") {
    assertHostedApiConfig(values);
  }

  console.log(`lane=${lane} command=${command} envFiles=${files.map((file) => file.replace(`${root}/`, "")).join(",") || "none"}`);
  if (command === "build" || command === "deploy") {
    const buildArgs = command === "build" ? selected.args : ["turbo", "run", "build"];
    const build = spawnSync("pnpm", buildArgs, { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    if (build.status !== 0) process.exit(build.status ?? 1);

    const audit = spawnSync(process.execPath, ["scripts/lane/audit-artifacts.js", lane], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    if (audit.status !== 0) process.exit(audit.status ?? 1);
    if (command === "build") process.exit(0);

    runOrExit("vercel", ["pull", "--yes", "--environment", "production", "--project", values.VERCEL_PROJECT_NAME, "--scope", values.VERCEL_SCOPE], { cwd: root, env: selected.env });
    runOrExit("vercel", ["build", "--yes", "--prod", "--project", values.VERCEL_PROJECT_NAME, "--scope", values.VERCEL_SCOPE], { cwd: root, env: selected.env });

    const prebuiltAudit = spawnSync(process.execPath, ["scripts/lane/audit-artifacts.js", lane], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    if (prebuiltAudit.status !== 0) process.exit(prebuiltAudit.status ?? 1);
  }
  if (command === "deploy") {
    const result = spawnSync(selected.bin, selected.args, { cwd: selected.cwd, env: selected.env, encoding: "utf8", shell: false, maxBuffer: 10 * 1024 * 1024 });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.status !== 0) process.exit(result.status ?? 1);

    const deploymentUrl = deploymentUrlFromOutput(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
    if (!deploymentUrl) {
      throw new Error("Vercel deploy completed but no deployment URL could be proven from CLI output. Refusing to treat the deploy as verified.");
    }
    assertDeploymentSpecificUrl(deploymentUrl, values.VERCEL_PROJECT_NAME, values.VERCEL_SCOPE);

    const verify = spawnSync(process.execPath, ["scripts/lane/verify-deployment.js", lane, deploymentUrl], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    process.exit(verify.status ?? 1);
  }

  const result = spawnSync(selected.bin, selected.args, { cwd: selected.cwd, env: selected.env, stdio: "inherit", shell: false });
  process.exit(result.status ?? 1);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
