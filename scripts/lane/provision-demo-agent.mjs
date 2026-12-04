#!/usr/bin/env node
/**
 * Provisions the publishable read-only demo agent for the pitch path.
 *
 * The demo credential is deliberately publishable (like a Stripe publishable
 * key): it is scoped to mcp:read only, cannot write anything, and can be
 * revoked + rotated by rerunning this script and revoking the old key.
 *
 * Usage: node scripts/lane/provision-demo-agent.mjs [--dev|--prod]
 * Prints the API key secret exactly once — copy it into the marketing surface.
 */
import { randomUUID } from "node:crypto";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values } = resolveAdminScriptLane();
const apiBase = (values.API_BASE_URL ?? "").replace(/\/+$/, "");
const internalToken = values.INTERNAL_WORKER_TOKEN;
if (!apiBase || !internalToken || internalToken.startsWith("replace-with")) {
  throw new Error("API_BASE_URL and a real INTERNAL_WORKER_TOKEN are required in the lane env file.");
}

const webOrigin = (values.WEB_APP_ORIGINS ?? "").split(",").map((v) => v.trim()).filter(Boolean).find((v) => v.includes(".hoardr.free"))
  ?? (values.WEB_APP_ORIGINS ?? "").split(",").map((v) => v.trim()).filter(Boolean)[0]
  ?? apiBase;
const headers = {
  "content-type": "application/json",
  "x-hoardr-internal-token": internalToken,
  origin: webOrigin
};

async function post(path, body) {
  const response = await fetch(`${apiBase}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} failed (${response.status}): ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

// 0. Ensure a demo owner user exists — agents require a real owner user row.
const demoEmail = `demo-agent-owner-${lane}@hoardr.free`;
const demoPassword = `demo-owner-${randomUUID()}`;
let ownerUserId;
const signUp = await fetch(`${apiBase}/v1/identity/auth/sign-up/email`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: webOrigin },
  body: JSON.stringify({ email: demoEmail, password: demoPassword, name: "Hoardr Demo" })
});
if (signUp.ok) {
  ownerUserId = (await signUp.json())?.user?.id;
} else {
  // Already exists from a previous run — sign in to recover the user id.
  const signIn = await fetch(`${apiBase}/v1/identity/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: webOrigin },
    body: JSON.stringify({ email: demoEmail, password: demoPassword })
  });
  ownerUserId = signIn.ok ? (await signIn.json())?.user?.id : undefined;
}
if (!ownerUserId) {
  // Password rotation makes sign-in recovery impossible; fall back to a fresh unique owner.
  const retryEmail = `demo-agent-owner-${lane}-${Date.now()}@hoardr.free`;
  const retry = await fetch(`${apiBase}/v1/identity/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: webOrigin },
    body: JSON.stringify({ email: retryEmail, password: demoPassword, name: "Hoardr Demo" })
  });
  ownerUserId = retry.ok ? (await retry.json())?.user?.id : undefined;
}
if (!ownerUserId) throw new Error("Could not establish a demo owner user.");
console.error(`demo owner user: ${ownerUserId}`);

// 1. Create the demo agent principal (idempotency key makes reruns safe-ish;
//    a fresh agent per run is acceptable since old keys get revoked on rotation).
const agentResult = await post("/v1/identity/agents", {
  name: `pitch-demo-agent-${lane}`,
  ownerUserId,
  scopes: ["mcp:read"],
  idempotencyKey: `provision-demo-agent-${lane}-${randomUUID()}`
});
const agent = agentResult.agent ?? {};
const agentId = agent.id;
if (!agentId) throw new Error(`Agent creation returned no id: ${JSON.stringify(agentResult).slice(0, 200)}`);

// 2. Mint the read-only API key — this secret is the publishable demo credential.
const keyResult = await post("/v1/identity/api-keys", {
  agentId,
  scopes: ["mcp:read"],
  idempotencyKey: `provision-demo-key-${lane}-${randomUUID()}`
});
const secret = keyResult.secret ?? keyResult.apiKey?.secret ?? keyResult.key?.secret;
if (!secret) throw new Error(`Key minting returned no secret: ${JSON.stringify(keyResult).slice(0, 300)}`);

console.log(JSON.stringify({ lane, agentId, scopes: ["mcp:read"], secret }, null, 2));
console.error(`\nDemo agent provisioned in the ${lane} lane. The secret above is the publishable demo credential — scope-limited to read-only MCP access.`);
