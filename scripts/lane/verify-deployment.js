#!/usr/bin/env node
import { spawnSync } from "node:child_process";
const [lane, deploymentUrl, apiDeploymentUrl] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane ?? "") || !deploymentUrl || !apiDeploymentUrl) {
  console.error("Usage: node scripts/lane/verify-deployment.js <dev|prod> <web-deployment-url|-> <api-deployment-url>");
  process.exit(2);
}

function healthUrl(base) {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/health`;
  url.search = "";
  url.hash = "";
  return url;
}

function requestProtected(url, label) {
  const args = ["curl", url.href];
  if (process.env.VERCEL_SCOPE) {
    args.push("--scope", process.env.VERCEL_SCOPE);
  }
  args.push("--", "--silent", "--show-error", "--max-time", "10", "--write-out", "\n%{http_code}");

  const result = spawnSync("vercel", args, { encoding: "utf8", shell: false, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(`${label} health check could not reach ${url.host} through vercel curl: ${result.stderr?.trim() || result.error?.message || `exit ${result.status}`}`);
  }

  const stdout = result.stdout ?? "";
  const separator = stdout.lastIndexOf("\n");
  if (separator === -1) {
    throw new Error(`${label} health check at ${url.href} did not produce a parseable vercel curl response.`);
  }
  return {
    status: Number(stdout.slice(separator + 1).trim()),
    body: stdout.slice(0, separator)
  };
}

async function checkHealth(label, baseUrl, expectedRevision) {
  const url = healthUrl(baseUrl);
  const response = requestProtected(url, label);

  if (response.status !== 200) {
    throw new Error(`${label} health check at ${url.href} returned HTTP ${response.status}; expected a lane-proof 200 response.`);
  }

  let payload;
  try {
    payload = JSON.parse(response.body);
  } catch {
    throw new Error(`${label} health check at ${url.href} did not return JSON.`);
  }

  if (payload.status !== "ok" || payload.lane !== lane) {
    throw new Error(`${label} health check at ${url.href} returned lane '${payload.lane ?? "missing"}' with status '${payload.status ?? "missing"}'; expected lane '${lane}' and status 'ok'.`);
  }
  if (typeof payload.version !== "string" || payload.version.length === 0) {
    throw new Error(`${label} health check at ${url.href} did not report a version.`);
  }
  if (payload.revision !== expectedRevision) {
    throw new Error(`${label} health check at ${url.href} reported revision '${payload.revision ?? "missing"}'; expected freshly deployed revision '${expectedRevision}'. Refusing to accept a stale alias, stale deployment, or wrong target.`);
  }

  console.log(`${label} health proof passed url=${url.href} lane=${payload.lane} version=${payload.version} revision=${payload.revision.slice(0, 12)}`);
}

try {
  const expectedRevision = process.env.HOARDR_REVISION;
  if (!expectedRevision || expectedRevision === "unknown") {
    throw new Error("HOARDR_REVISION is required for post-deploy verification. Refusing to prove only that something is up without proving which code revision is running.");
  }
  if (deploymentUrl !== "-") await checkHealth("web", deploymentUrl, expectedRevision);
  await checkHealth("api", apiDeploymentUrl, expectedRevision);
  console.log(`post-deploy lane/revision verification passed lane=${lane} revision=${expectedRevision.slice(0, 12)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
