#!/usr/bin/env node
/**
 * Wave 3 live MCP proof: fresh human -> personal key -> real MCP client ->
 * declare/list/check -> write-scope negatives -> revoke -> 401.
 *
 * This script never prints key material. It creates only dev-lane proof data
 * unless explicitly invoked with --prod, following scripts/lane/script-lane.js.
 */
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values } = resolveAdminScriptLane();
const apiBase = (values.API_BASE_URL ?? "").replace(/\/+$/, "");
if (!apiBase) throw new Error("API_BASE_URL is required in the lane env file.");
const webOrigin = (values.WEB_APP_ORIGINS ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean)
  .find((value) => value.startsWith("https://")) ?? apiBase;

function redactedId(value) {
  return typeof value === "string" && value.length > 8 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

async function fetchJson(path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      origin: webOrigin,
      ...headers
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { response, data, text };
}

function must(condition, message) {
  if (!condition) throw new Error(message);
}

function extractToken(data) {
  return data.token ?? data.session?.token ?? data.sessionToken;
}

async function signUpFreshUser() {
  const email = `wave3-mcp-proof-${Date.now()}-${randomUUID().slice(0, 8)}@hoardr.free`;
  const password = `wave3-proof-${randomUUID()}`;
  const signUp = await fetchJson("/v1/identity/auth/sign-up/email", {
    method: "POST",
    body: { email, password, name: "Wave 3 MCP Proof" }
  });
  let token = signUp.response.ok ? extractToken(signUp.data) : undefined;
  let user = signUp.data.user;
  if (!token) {
    const signIn = await fetchJson("/v1/identity/auth/sign-in/email", {
      method: "POST",
      body: { email, password }
    });
    must(signIn.response.ok, `sign-in after proof-user signup failed (${signIn.response.status}): ${signIn.text.slice(0, 200)}`);
    token = extractToken(signIn.data);
    user = signIn.data.user ?? user;
  }
  must(typeof token === "string" && token.length > 0, `better-auth did not return a session token: ${JSON.stringify(signUp.data).slice(0, 240)}`);
  must(user?.id, "better-auth did not return a user id.");
  return { email, token, userId: user.id };
}

async function mintKey(sessionToken, userId, scopes, label) {
  const result = await fetchJson("/v1/identity/api-keys", {
    method: "POST",
    headers: { "x-hoardr-session-token": sessionToken },
    body: {
      idempotencyKey: `wave3-mcp-proof-${label}-${randomUUID()}`,
      userId,
      scopes
    }
  });
  must(result.response.ok, `mint ${label} key failed (${result.response.status}): ${result.text.slice(0, 240)}`);
  must(typeof result.data.id === "string" && typeof result.data.secret === "string", `mint ${label} key response lacked id/secret.`);
  return { id: result.data.id, secret: result.data.secret };
}

async function revokeKey(sessionToken, id, label) {
  const result = await fetchJson("/v1/identity/api-keys/revoke", {
    method: "POST",
    headers: { "x-hoardr-session-token": sessionToken },
    body: { id, idempotencyKey: `wave3-mcp-proof-revoke-${label}-${randomUUID()}` }
  });
  must(result.response.ok, `revoke ${label} key failed (${result.response.status}): ${result.text.slice(0, 240)}`);
}

async function connectMcp(secret, label) {
  const client = new Client({ name: `hoardr-wave3-${label}`, version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(`${apiBase}/mcp`), {
    requestInit: { headers: { "x-hoardr-api-key": secret } },
    onInsufficientScope: "throw"
  });
  await client.connect(transport);
  return { client, transport };
}

function structured(result) {
  return result.structuredContent ?? {};
}

async function expectWriteRejected(client, tool, args) {
  try {
    const result = await client.callTool({ name: tool, arguments: args });
    if (result.isError) return { rejected: true, mode: "tool-error" };
    throw new Error(`${tool} unexpectedly succeeded with a read-only key: ${JSON.stringify(result).slice(0, 240)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/insufficient|forbidden|403|scope|unauthor/i.test(message)) return { rejected: true, mode: "transport-error" };
    throw error;
  }
}

const expectedTools = [
  "check_matches",
  "declare_want",
  "get_scan_stats",
  "list_wants",
  "search_free_stuff",
  "update_want",
  "withdraw_want"
];

const user = await signUpFreshUser();
console.log(`proof-user lane=${lane} user=${redactedId(user.userId)} email=${user.email}`);

const readWriteKey = await mintKey(user.token, user.userId, ["mcp:read", "mcp:write"], "readwrite");
const readOnlyKey = await mintKey(user.token, user.userId, ["mcp:read"], "readonly");
console.log(`minted-keys readwrite=${redactedId(readWriteKey.id)} readonly=${redactedId(readOnlyKey.id)} secrets=redacted`);

let wantId;
let writeConnection;
let readConnection;
try {
  writeConnection = await connectMcp(readWriteKey.secret, "readwrite-proof");
  const { client } = writeConnection;
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  must(JSON.stringify(names) === JSON.stringify(expectedTools), `MCP tool list mismatch: ${names.join(",")}`);
  must(!listed.tools.some((tool) => /claim|payment|exchange/i.test(tool.name)), "claim/payment/exchange capability appeared in MCP tool list.");
  console.log(`tools/list ok count=${names.length} names=${names.join(",")}`);

  const query = `wave3 proof bookshelf ${new Date().toISOString().slice(0, 10)}`;
  const declared = await client.callTool({
    name: "declare_want",
    arguments: {
      query,
      category: "furniture",
      latitude: 37.7749,
      longitude: -122.4194,
      radiusMeters: 10_000
    }
  });
  must(!declared.isError, `declare_want returned tool error: ${JSON.stringify(declared).slice(0, 300)}`);
  wantId = structured(declared).want?.id;
  must(typeof wantId === "string", `declare_want did not return a want id: ${JSON.stringify(declared).slice(0, 300)}`);
  console.log(`declare_want ok want=${redactedId(wantId)} query=${JSON.stringify(query)}`);

  const wants = await client.callTool({ name: "list_wants", arguments: {} });
  must(!wants.isError, `list_wants returned tool error: ${JSON.stringify(wants).slice(0, 300)}`);
  const wantRows = structured(wants).wants ?? [];
  must(wantRows.some((want) => want.id === wantId && want.query === query), "list_wants did not include the just-declared want.");
  console.log(`list_wants ok count=${wantRows.length} containsDeclared=true`);

  const matches = await client.callTool({ name: "check_matches", arguments: { maxResults: 5 } });
  must(!matches.isError, `check_matches returned tool error: ${JSON.stringify(matches).slice(0, 300)}`);
  const matchRows = structured(matches).matches ?? [];
  const urls = matchRows.map((match) => match.url ?? match.listingUrl).filter(Boolean);
  must(matchRows.length === 0 || urls.every((url) => typeof url === "string" && url.includes("/listing/")), "check_matches returned a match without a canonical /listing/ URL.");
  console.log(`check_matches ok count=${matchRows.length} canonicalUrls=${urls.length}`);

  readConnection = await connectMcp(readOnlyKey.secret, "readonly-proof");
  const writeNegatives = [];
  for (const [tool, args] of [
    ["declare_want", { query: "read-only negative should never write" }],
    ["update_want", { wantId, status: "PAUSED" }],
    ["withdraw_want", { wantId }]
  ]) {
    writeNegatives.push({ tool, ...(await expectWriteRejected(readConnection.client, tool, args)) });
  }
  must(writeNegatives.every((entry) => entry.rejected), "at least one write tool was not rejected for the read-only key.");
  console.log(`read-only negatives ok ${writeNegatives.map((entry) => `${entry.tool}:${entry.mode}`).join(" ")}`);

  await revokeKey(user.token, readWriteKey.id, "readwrite");
  let revokedRejected = false;
  try {
    const revokedConnection = await connectMcp(readWriteKey.secret, "revoked-proof");
    await revokedConnection.client.listTools();
    await revokedConnection.transport.close();
  } catch (error) {
    revokedRejected = /401|unauthor|invalid|expired/i.test(error instanceof Error ? error.message : String(error));
  }
  must(revokedRejected, "revoked read/write key still authenticated or failed with an unexpected non-auth error.");
  console.log("revoke ok readwrite-key-now-rejected=true");
} finally {
  await writeConnection?.transport.close().catch(() => {});
  await readConnection?.transport.close().catch(() => {});
  await revokeKey(user.token, readOnlyKey.id, "readonly").catch(() => {});
}

console.log(`wave3-mcp-loop-proof passed lane=${lane} api=${new URL(apiBase).host}`);
