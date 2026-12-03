import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workflowDir = join(root, ".github", "workflows");
const allowedPullRequestSecrets = new Set([
  "NEON_API_KEY",
  "NEON_DEV_PROJECT_ID"
]);
const forbiddenPullRequestPatterns = [
  /hoardr-prod/,
  /deploy:prod/,
  /db:(?:push|migrate):prod/,
  /VERCEL_TOKEN/,
  /EXPO_TOKEN/
];
const failures = [];

if (existsSync(workflowDir)) {
  for (const file of readdirSync(workflowDir)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const path = join(workflowDir, file);
    const text = readFileSync(path, "utf8");
    if (!/pull_request\s*:/.test(text)) continue;

    for (const secret of text.matchAll(/secrets\.([A-Z0-9_]+)/g)) {
      if (!allowedPullRequestSecrets.has(secret[1])) {
        failures.push(`${file}: pull_request workflow uses non-dev secret ${secret[1]}`);
      }
    }
    for (const pattern of forbiddenPullRequestPatterns) {
      if (pattern.test(text)) {
        failures.push(`${file}: pull_request workflow references forbidden prod-capable value or command matching ${pattern}`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error(`CI lane secret scope check failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}

console.log("CI lane secret scope check passed");
