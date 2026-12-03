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

async function checkHealth(label, baseUrl) {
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

  console.log(`${label} health lane proof passed url=${url.href} lane=${payload.lane}`);
}

try {
  if (!process.env.API_BASE_URL) {
    throw new Error("API_BASE_URL is required for post-deploy lane verification.");
  }
  await checkHealth("web", deploymentUrl);
  await checkHealth("api", process.env.API_BASE_URL);
  console.log(`post-deploy lane verification passed lane=${lane}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
