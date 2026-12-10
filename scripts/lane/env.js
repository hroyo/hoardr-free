import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function parseEnvFile(path) {
  /** @type {Record<string, string>} */
  const values = {};
  if (!existsSync(path)) return values;
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const equals = line.indexOf("=");
    if (equals === -1) continue;
    const key = line.slice(0, equals).trim();
    let value = line.slice(equals + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function loadLaneEnv(root, lane) {
  if (!["dev", "prod"].includes(lane)) {
    throw new Error(`Unknown lane '${lane}'. Expected dev or prod.`);
  }
  const path = join(root, "env", `${lane}.env`);
  if (!existsSync(path)) {
    throw new Error(`Missing env/${lane}.env. Copy env/${lane}.example.env to env/${lane}.env, fill real values, and keep the real file out of Git.`);
  }
  return { values: parseEnvFile(path), files: [path], path };
}

function isPlaceholder(value) {
  return !value || value.includes("replace-") || value.includes("user:password@host");
}

export function validateRequiredKeys(values, keys, lane) {
  const missing = keys.filter((key) => isPlaceholder(values[key]));
  if (missing.length > 0) {
    throw new Error(`Missing or placeholder lane keys in env/${lane}.env: ${missing.join(", ")}. Copy env/${lane}.example.env if needed and fill real values.`);
  }
}

function postgresHost(value, key) {
  try {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.host) {
      throw new Error("not a postgres URL");
    }
    return url.host;
  } catch {
    throw new Error(`${key} must be a valid postgres/postgresql URL so its host can be lane-validated.`);
  }
}

function httpUrl(value, key) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || !url.host) {
      throw new Error("not an HTTP URL");
    }
    return url;
  } catch {
    throw new Error(`${key} must be a valid http/https URL so its host can be lane-validated.`);
  }
}

export function validateLaneValues(values, lane) {
  if (values.HOARDR_LANE !== lane) {
    throw new Error(`Lane env mismatch: HOARDR_LANE=${values.HOARDR_LANE ?? "missing"} but command requested ${lane}.`);
  }

  if (values.EXPO_PUBLIC_HOARDR_LANE && values.EXPO_PUBLIC_HOARDR_LANE !== lane) {
    throw new Error(`Public mobile lane mismatch: EXPO_PUBLIC_HOARDR_LANE=${values.EXPO_PUBLIC_HOARDR_LANE} but command requested ${lane}.`);
  }

  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith("EXPO_PUBLIC_") && /postgres(?:ql)?:\/\//i.test(value)) {
      throw new Error(`${key} appears to contain a Postgres connection string. Database credentials must never be public mobile config.`);
    }
  }

  if (!isPlaceholder(values.API_BASE_URL) && !isPlaceholder(values.EXPO_PUBLIC_API_BASE_URL) && values.API_BASE_URL !== values.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error("API_BASE_URL and EXPO_PUBLIC_API_BASE_URL must match within a lane. Refusing to let server and mobile lane config drift.");
  }

  if (!isPlaceholder(values.EXPO_PUBLIC_API_BASE_URL) && !isPlaceholder(values.EXPO_PUBLIC_EXPECTED_API_HOST)) {
    const apiUrl = httpUrl(values.EXPO_PUBLIC_API_BASE_URL, "EXPO_PUBLIC_API_BASE_URL");
    if (apiUrl.host !== values.EXPO_PUBLIC_EXPECTED_API_HOST) {
      throw new Error(`EXPO_PUBLIC_API_BASE_URL host '${apiUrl.host}' does not exactly match EXPO_PUBLIC_EXPECTED_API_HOST '${values.EXPO_PUBLIC_EXPECTED_API_HOST}'.`);
    }
    if (lane === "prod" && (apiUrl.protocol !== "https:" || ["localhost", "127.0.0.1", "10.0.2.2"].includes(apiUrl.hostname))) {
      throw new Error("Prod lane config must use a non-local https API URL, even when the execution mode is a local dev server.");
    }
  }

  if (!isPlaceholder(values.NEXT_PUBLIC_WEB_APP_URL)) {
    const webAppUrl = httpUrl(values.NEXT_PUBLIC_WEB_APP_URL, "NEXT_PUBLIC_WEB_APP_URL");
    if (lane === "prod" && (webAppUrl.protocol !== "https:" || ["localhost", "127.0.0.1", "10.0.2.2"].includes(webAppUrl.hostname))) {
      throw new Error("Prod lane config must use a non-local https NEXT_PUBLIC_WEB_APP_URL, even when the execution mode is a local dev server.");
    }
  }

  if (values.DATABASE_URL && values.NEON_DATABASE_HOST && !isPlaceholder(values.DATABASE_URL) && !isPlaceholder(values.NEON_DATABASE_HOST)) {
    const actualHost = postgresHost(values.DATABASE_URL, "DATABASE_URL");
    if (actualHost !== values.NEON_DATABASE_HOST) {
      throw new Error(`DATABASE_URL host '${actualHost}' does not match NEON_DATABASE_HOST '${values.NEON_DATABASE_HOST}' for lane ${lane}. Refusing to guess the database lane.`);
    }
  }

  if (values.DATABASE_URL_DIRECT && values.NEON_DATABASE_DIRECT_HOST && !isPlaceholder(values.DATABASE_URL_DIRECT) && !isPlaceholder(values.NEON_DATABASE_DIRECT_HOST)) {
    const actualHost = postgresHost(values.DATABASE_URL_DIRECT, "DATABASE_URL_DIRECT");
    if (actualHost !== values.NEON_DATABASE_DIRECT_HOST) {
      throw new Error(`DATABASE_URL_DIRECT host '${actualHost}' does not match NEON_DATABASE_DIRECT_HOST '${values.NEON_DATABASE_DIRECT_HOST}' for lane ${lane}. Refusing to guess the database lane.`);
    }
  }
}

const laneIdentityKeys = [
  "NEON_PROJECT_ID",
  "NEON_DATABASE_HOST",
  "NEON_DATABASE_DIRECT_HOST",
  "DATABASE_URL",
  "DATABASE_URL_DIRECT",
  "VERCEL_PROJECT_NAME",
  "VERCEL_API_PROJECT_NAME",
  "API_BASE_URL",
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PUBLIC_EXPECTED_API_HOST",
  "NEXT_PUBLIC_WEB_APP_URL",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "INTERNAL_WORKER_TOKEN",
  "CRON_SECRET",
  "WEBHOOK_SIGNING_SECRET",
  "TWILIO_API_KEY",
  "TWILIO_API_SECRET",
  "TWILIO_VERIFY_SERVICE_SID"
];

export function validateLaneDistinction(root, values, lane) {
  const otherLane = lane === "dev" ? "prod" : "dev";
  const otherValues = parseEnvFile(join(root, "env", `${otherLane}.env`));
  for (const key of laneIdentityKeys) {
    const value = values[key];
    const otherValue = otherValues[key];
    if (isPlaceholder(value) || isPlaceholder(otherValue) || value !== otherValue) continue;
    throw new Error(`${key} is identical in env/dev.env and env/prod.env. Refusing to run because the lanes cannot prove they are distinct infrastructure.`);
  }
}

function isDotenvFile(name) {
  return name === ".env" || name.startsWith(".env.");
}

const allowedEphemeralDotenvFiles = new Set([
  ".env.eas-simulator"
]);

export function assertNoImplicitDotenv(root) {
  const offenders = [];
  const skippedDirectories = new Set([
    ".git",
    "node_modules",
    ".turbo",
    ".next",
    ".expo",
    ".vercel",
    "dist",
    "build",
    "coverage",
    "test-results",
    ".playwright"
  ]);

  function visit(directory) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) visit(path);
        continue;
      }
      if (entry.isFile() && isDotenvFile(entry.name) && !allowedEphemeralDotenvFiles.has(entry.name)) offenders.push(path);
    }
  }

  visit(root);
  if (offenders.length > 0) {
    throw new Error(`Implicit dotenv files are forbidden in this repo (ADR-2): ${offenders.join(", ")}. Move values into env/<lane>.env and invoke explicit :dev/:prod commands.`);
  }
}

const inheritedExactKeys = new Set([
  "PATH",
  "Path",
  "path",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "TERM",
  "COLORTERM",
  "FORCE_COLOR",
  "CI",
  "PWD",
  "VERCEL_TOKEN",
  "VERCEL_GIT_COMMIT_SHA",
  "EXPO_TOKEN",
  "SystemRoot",
  "COMSPEC",
  "PATHEXT"
]);

const inheritedPrefixes = [
  "LC_",
  "GITHUB_",
  "RUNNER_",
  "ACTIONS_",
  "npm_config_",
  "COREPACK_",
  "PNPM_",
  "XDG_"
];

function isInheritedKeyAllowed(key) {
  return inheritedExactKeys.has(key) || inheritedPrefixes.some((prefix) => key.startsWith(prefix));
}

export function controlledInheritedEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && isInheritedKeyAllowed(key)));
}
