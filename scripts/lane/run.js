#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { laneCommandMatrix, renderLaneMatrix } from "./matrix.js";
import { assertNoImplicitDotenv, controlledInheritedEnv, loadLaneEnv, validateLaneDistinction, validateLaneValues, validateRequiredKeys } from "./env.js";

const EAS_HOSTING_PREVIEW_SUBDOMAIN = "hoardr-free";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mobileRoot = join(root, "apps", "mobile");
const [lane, command, ...passthrough] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane) || !command || !(command in laneCommandMatrix)) {
  console.error(renderLaneMatrix(command));
  process.exit(2);
}

function commandNodeEnv(selectedCommand) {
  return selectedCommand.startsWith("start") ? "development" : "production";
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
    throw new Error("build:mobile requires an explicit --profile. Use pnpm build:mobile:dev or pnpm build:mobile:prod.");
  }
  if (selectedLane === "prod" && profile !== "production") {
    throw new Error(`Prod lane mobile builds must use the production profile, not '${profile}'.`);
  }
  if (selectedLane === "dev" && !["development", "development-simulator"].includes(profile)) {
    throw new Error(`Dev lane mobile builds must use the development profile or its development-simulator target variant, not '${profile}'.`);
  }
  return profile;
}

function nativeProfileForBuildProfile(profile) {
  return profile === "development-simulator" ? "development" : profile;
}

function assertEasProfileMatchesLane(selectedLane, profile, values) {
  const easPath = join(mobileRoot, "eas.json");
  const eas = JSON.parse(readFileSync(easPath, "utf8"));
  const buildProfile = eas.build?.[profile] ?? {};
  const profileEnv = buildProfile.env ?? {};
  const nativeProfile = nativeProfileForBuildProfile(profile);
  if (profileEnv.HOARDR_NATIVE_PROFILE !== nativeProfile) {
    throw new Error(`eas.json profile '${profile}' must set HOARDR_NATIVE_PROFILE=${nativeProfile}.`);
  }

  const isSimulatorVariant = buildProfile.ios?.simulator === true;
  if (profile === "development-simulator" && !isSimulatorVariant) {
    throw new Error("eas.json profile 'development-simulator' must set ios.simulator=true.");
  }
  if (profile !== "development-simulator" && isSimulatorVariant) {
    throw new Error(`eas.json profile '${profile}' must not set ios.simulator=true; use development-simulator for simulator artifacts.`);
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
  const productionMatches = [...output.matchAll(/^\s*Production\s+(https:\/\/[a-zA-Z0-9.-]+\.vercel\.app)\s*$/gm)].map((match) => match[1]);
  if (productionMatches.length > 0) return productionMatches.at(-1);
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

function webChildEnv(values, selectedLane, files, selectedCommand) {
  const env = mobileChildEnv(values, selectedLane, files, selectedCommand);
  env.HOARDR_NATIVE_PROFILE = selectedLane === "prod" ? "production" : "development";
  return env;
}

function assertWebDeployApiConfig(values, selectedLane) {
  let url;
  try {
    url = new URL(values.EXPO_PUBLIC_API_BASE_URL);
  } catch {
    throw new Error("EXPO_PUBLIC_API_BASE_URL must be a valid URL for a web deploy.");
  }
  const isLocal = ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname);
  if (selectedLane === "prod" && (url.protocol !== "https:" || isLocal)) {
    throw new Error("Prod web deploys require a non-local https API base URL. The export bakes this value into the client bundle.");
  }
  if (selectedLane === "dev" && isLocal) {
    console.warn("warning: dev web export will point at a localhost API. The hosted page is a pipeline/subdomain proof until apps/api gains a deployment shape; the app cannot reach the API from other devices.");
  }
}

function expoDeploymentUrlFromOutput(output) {
  const jsonUrl = output.match(/"url"\s*:\s*"(https:\/\/[a-zA-Z0-9.-]+\.expo\.app)"/);
  if (jsonUrl) {
    return jsonUrl[1];
  }
  const matches = [...output.matchAll(/https:\/\/[a-zA-Z0-9.-]+\.expo\.app\/?/g)].map((match) => match[0]);
  return matches.at(-1);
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
    start: ["DATABASE_URL", "NEON_DATABASE_HOST", "API_BASE_URL", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST", "NEXT_PUBLIC_WEB_APP_URL"],
    "start:mobile": ["EAS_PROJECT_ID", "EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    build: ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST", "NEXT_PUBLIC_WEB_APP_URL"],
    deploy: ["DATABASE_URL", "NEON_DATABASE_HOST", "VERCEL_PROJECT_NAME", "VERCEL_API_PROJECT_NAME", "VERCEL_SCOPE", "VERCEL_REGIONS", "API_BASE_URL", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST", "NEXT_PUBLIC_WEB_APP_URL"],
    "deploy:api": ["DATABASE_URL", "NEON_DATABASE_HOST", "VERCEL_API_PROJECT_NAME", "VERCEL_SCOPE", "VERCEL_REGIONS", "API_BASE_URL", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    "db:push": ["DATABASE_URL", "DATABASE_URL_DIRECT", "NEON_DATABASE_HOST", "NEON_DATABASE_DIRECT_HOST", "NEON_PROJECT_ID", "NEON_DATABASE", "NEON_ROLE"],
    "db:migrate": ["DATABASE_URL", "DATABASE_URL_DIRECT", "NEON_DATABASE_HOST", "NEON_DATABASE_DIRECT_HOST", "NEON_PROJECT_ID", "NEON_DATABASE", "NEON_ROLE"],
    "build:mobile": ["EAS_PROJECT_OWNER", "EAS_PROJECT_ID", "EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    "export:web": ["EAS_PROJECT_OWNER", "EAS_PROJECT_ID", "EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    "deploy:web": ["EAS_PROJECT_OWNER", "EAS_PROJECT_ID", "EXPO_PUBLIC_HOARDR_LANE", "EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_EXPECTED_API_HOST"],
    "ingest:craigslist": ["API_BASE_URL", "R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]
  }[command] ?? [];
  validateRequiredKeys(values, required, lane);

  const identity = runtimeIdentity();
  const runtimeIdentityDeployArgs = [
    "--env", `HOARDR_VERSION=${identity.HOARDR_VERSION}`,
    "--env", `HOARDR_REVISION=${identity.HOARDR_REVISION}`
  ];
  const mobileStartEnv = mobileChildEnv(values, lane, files, command);
  if (passthrough.includes("--tunnel")) {
    mobileStartEnv.EXPO_UNSTABLE_TUNNEL_V2 = "1";
  }
  const commands = {
    start: {
      bin: "pnpm",
      args: ["turbo", "run", "dev", "--parallel", "--filter=@hoardr/api", "--filter=@hoardr/web", "--filter=@hoardr/mobile", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    },
    "start:mobile": {
      bin: "npx",
      args: ["--yes", "@expo/agent-cli@latest", "start", ...passthrough],
      cwd: mobileRoot,
      env: mobileStartEnv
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
    "deploy:api": {
      bin: "vercel",
      args: ["deploy", "--yes", "--prebuilt", "--prod", "--project", values.VERCEL_API_PROJECT_NAME, "--scope", values.VERCEL_SCOPE, "--regions", values.VERCEL_REGIONS, ...runtimeIdentityDeployArgs],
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
    },
    "export:web": {
      bin: "pnpm",
      args: ["exec", "expo", "export", "--platform", "web", ...passthrough],
      cwd: mobileRoot,
      env: webChildEnv(values, lane, files, command)
    },
    "deploy:web": {
      bin: "npx",
      args: ["--yes", "eas-cli@latest", "deploy", "--non-interactive", "--json"],
      cwd: mobileRoot,
      env: webChildEnv(values, lane, files, command)
    },
    "ingest:craigslist": {
      bin: "pnpm",
      args: ["--filter", "@hoardr/actors", "ingest:craigslist", ...passthrough],
      cwd: root,
      env: baseChildEnv(values, lane, files, command)
    }
  };

  const selected = commands[command];
  if (command === "build:mobile") {
    const profile = assertMobileProfile(lane, passthrough);
    assertEasProfileMatchesLane(lane, profile, values);
  }
  if (command === "deploy" || command === "deploy:api") {
    assertHostedApiConfig(values);
  }
  if (command === "export:web" || command === "deploy:web") {
    assertWebDeployApiConfig(values, lane);
  }

  console.log(`lane=${lane} command=${command} envFiles=${files.map((file) => file.replace(`${root}/`, "")).join(",") || "none"}`);
  if (command === "build" || command === "deploy" || command === "deploy:api") {
    const buildArgs = command === "build" ? selected.args : command === "deploy:api" ? ["turbo", "run", "build", "--filter=@hoardr/api"] : ["turbo", "run", "build"];
    const build = spawnSync("pnpm", buildArgs, { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    if (build.status !== 0) process.exit(build.status ?? 1);

    const audit = spawnSync(process.execPath, ["scripts/lane/audit-artifacts.js", lane, command === "deploy:api" ? "api" : "all"], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    if (audit.status !== 0) process.exit(audit.status ?? 1);
    if (command === "build") process.exit(0);

    const vercelProjects = command === "deploy:api"
      ? [{ kind: "api", name: values.VERCEL_API_PROJECT_NAME, cwd: join(root, "apps", "api") }]
      : [
        { kind: "web", name: values.VERCEL_PROJECT_NAME, cwd: join(root, "apps", "web") },
        { kind: "api", name: values.VERCEL_API_PROJECT_NAME, cwd: join(root, "apps", "api") }
      ];
    const deploymentUrls = {};
    for (const project of vercelProjects) {
      runOrExit("vercel", ["pull", "--yes", "--environment", "production", "--project", project.name, "--scope", values.VERCEL_SCOPE], { cwd: root, env: selected.env });
      runOrExit("vercel", ["build", "--yes", "--prod", "--project", project.name, "--scope", values.VERCEL_SCOPE], { cwd: root, env: selected.env });

      const prebuiltAudit = spawnSync(process.execPath, ["scripts/lane/audit-artifacts.js", lane, command === "deploy:api" ? "api" : "all"], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
      if (prebuiltAudit.status !== 0) process.exit(prebuiltAudit.status ?? 1);

      const args = ["deploy", "--yes", "--prebuilt", "--prod", "--project", project.name, "--scope", values.VERCEL_SCOPE, "--regions", values.VERCEL_REGIONS, ...runtimeIdentityDeployArgs, ...(command === "deploy" ? passthrough : [])];
      const result = spawnSync("vercel", args, { cwd: root, env: selected.env, encoding: "utf8", shell: false, maxBuffer: 10 * 1024 * 1024 });
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      if (result.status !== 0) process.exit(result.status ?? 1);

      const deploymentUrl = deploymentUrlFromOutput(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
      if (!deploymentUrl) {
        throw new Error(`Vercel ${project.kind} deploy completed but no deployment URL could be proven from CLI output. Refusing to treat the deploy as verified.`);
      }
      assertDeploymentSpecificUrl(deploymentUrl, project.name, values.VERCEL_SCOPE);
      deploymentUrls[project.kind] = deploymentUrl;
    }

    const verify = spawnSync(process.execPath, ["scripts/lane/verify-deployment.js", lane, deploymentUrls.web ?? "-", deploymentUrls.api], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    process.exit(verify.status ?? 1);
  }

  if (command === "deploy:web") {
    const exportRun = spawnSync("pnpm", ["exec", "expo", "export", "--platform", "web"], { cwd: mobileRoot, env: selected.env, stdio: "inherit", shell: false });
    if (exportRun.status !== 0) process.exit(exportRun.status ?? 1);

    const laneArgs = lane === "prod"
      ? ["--prod", "--environment", "production"]
      : ["--alias", "dev", "--environment", "development"];

    const attempt = spawnSync(selected.bin, [...selected.args, ...laneArgs, "--dev-domain", EAS_HOSTING_PREVIEW_SUBDOMAIN, ...passthrough], { cwd: selected.cwd, env: selected.env, encoding: "utf8", shell: false, maxBuffer: 10 * 1024 * 1024 });
    let output = `${attempt.stdout ?? ""}\n${attempt.stderr ?? ""}`;
    let finalAttempt = attempt;

    if (attempt.status !== 0) {
      if (attempt.stdout) process.stdout.write(attempt.stdout);
      if (attempt.stderr) process.stderr.write(attempt.stderr);
    }
    if (attempt.status !== 0 && /dev[- ]domain|preview (subdomain|url)/i.test(output) && /already|taken|set/i.test(output)) {
      if (/taken|in use|another project|not available/i.test(output) && !/already (set|configured)/i.test(output)) {
        throw new Error(`The '${EAS_HOSTING_PREVIEW_SUBDOMAIN}' EAS Hosting preview subdomain appears taken by another project. This is permanent and needs a human decision on an alternative.`);
      }
      console.log("preview subdomain already configured on this project; retrying without --dev-domain");
      finalAttempt = spawnSync(selected.bin, [...selected.args, ...laneArgs, ...passthrough], { cwd: selected.cwd, env: selected.env, encoding: "utf8", shell: false, maxBuffer: 10 * 1024 * 1024 });
      output = `${finalAttempt.stdout ?? ""}\n${finalAttempt.stderr ?? ""}`;
    }

    if (finalAttempt.stdout) process.stdout.write(finalAttempt.stdout);
    if (finalAttempt.stderr) process.stderr.write(finalAttempt.stderr);
    if (finalAttempt.status !== 0) process.exit(finalAttempt.status ?? 1);

    const deploymentUrl = expoDeploymentUrlFromOutput(output);
    if (!deploymentUrl) {
      throw new Error("EAS deploy completed but no expo.app deployment URL could be proven from CLI output. Refusing to treat the deploy as verified.");
    }
    console.log(`deployed-web-url=${deploymentUrl}`);

    const verify = spawnSync(process.execPath, ["scripts/lane/verify-web-deployment.mjs", lane, deploymentUrl], { cwd: root, env: selected.env, stdio: "inherit", shell: false });
    process.exit(verify.status ?? 1);
  }

  const result = spawnSync(selected.bin, selected.args, { cwd: selected.cwd, env: selected.env, stdio: "inherit", shell: false });
  process.exit(result.status ?? 1);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
