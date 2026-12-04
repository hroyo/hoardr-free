#!/usr/bin/env node
const [lane, deploymentUrl] = process.argv.slice(2);

if (!["dev", "prod"].includes(lane ?? "") || !deploymentUrl) {
  console.error("Usage: node scripts/lane/verify-web-deployment.mjs <dev|prod> <deployment-url>");
  process.exit(2);
}

const expectedHost = process.env.EXPO_PUBLIC_EXPECTED_API_HOST;
if (!expectedHost) {
  console.error("EXPO_PUBLIC_EXPECTED_API_HOST is required for web deploy verification.");
  process.exit(1);
}

// The dev API host (api.dev.hoardr.free) contains the bare registrable domain as a
// substring, so the other-lane sentinel must be the exact prod API host candidates.
const otherLaneHosts = lane === "dev" ? ["api.hoardr.free/", "hoardr-api-prod"] : ["localhost:8787"];

async function fetchText(url) {
  const response = await fetch(url, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    throw new Error(`${url.href} returned HTTP ${response.status}; expected 200.`);
  }
  return response.text();
}

try {
  const base = new URL(deploymentUrl);
  if (base.pathname !== "/" && base.pathname !== "") {
    throw new Error(`Deployment URL ${deploymentUrl} has a path component; expected the immutable deployment root.`);
  }

  const html = await fetchText(base);
  if (!html.toLowerCase().includes("<html")) {
    throw new Error(`${base.href} did not return an HTML document; the static export may be broken.`);
  }

  const scriptSrcs = [...html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"/g)].map((match) => new URL(match[1], base).href);
  if (scriptSrcs.length === 0) {
    throw new Error(`${base.href} HTML contains no script bundles; cannot prove which lane env was baked in.`);
  }

  let hostProven = false;
  let bytesScanned = 0;
  for (const src of scriptSrcs) {
    const bundle = await fetchText(new URL(src));
    bytesScanned += bundle.length;
    if (bundle.includes(expectedHost)) {
      hostProven = true;
    }
    for (const otherLaneHost of otherLaneHosts) {
      if (bundle.includes(otherLaneHost)) {
        throw new Error(`Bundle ${src} contains the OTHER lane's API host '${otherLaneHost}'. The export baked the wrong lane env — refusing to accept this deployment.`);
      }
    }
  }
  if (!hostProven) {
    throw new Error(`No bundle at ${base.href} contains the expected API host '${expectedHost}'. Cannot prove the correct lane env was baked into the export.`);
  }

  console.log(`web deployment proof passed url=${base.href} lane=${lane} apiHost=${expectedHost} bundles=${scriptSrcs.length} bytesScanned=${bytesScanned}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
