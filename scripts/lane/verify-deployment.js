#!/usr/bin/env node
const [lane, deploymentUrl] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane ?? "") || !deploymentUrl) {
  console.error("Usage: node scripts/lane/verify-deployment.js <dev|prod> <deployment-url>");
  process.exit(2);
}

function healthUrl(base) {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/health`;
  url.search = "";
  url.hash = "";
  return url;
}

async function checkHealth(label, baseUrl, expectedRevision) {
  const url = healthUrl(baseUrl);
  let response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000)
    });
  } catch (error) {
    throw new Error(`${label} health check could not reach ${url.host}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!response.ok) {
    throw new Error(`${label} health check at ${url.href} returned HTTP ${response.status}; expected a lane-proof 200 response.`);
  }

  let payload;
  try {
    payload = await response.json();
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
  if (!process.env.API_BASE_URL) {
    throw new Error("API_BASE_URL is required for post-deploy lane verification.");
  }
  const expectedRevision = process.env.HOARDR_REVISION;
  if (!expectedRevision || expectedRevision === "unknown") {
    throw new Error("HOARDR_REVISION is required for post-deploy verification. Refusing to prove only that something is up without proving which code revision is running.");
  }
  await checkHealth("web", deploymentUrl, expectedRevision);
  await checkHealth("api", process.env.API_BASE_URL, expectedRevision);
  console.log(`post-deploy lane/revision verification passed lane=${lane} revision=${expectedRevision.slice(0, 12)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
