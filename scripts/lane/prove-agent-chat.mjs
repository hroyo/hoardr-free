#!/usr/bin/env node
/** Live Wave 3 durable agent-chat proof. Writes proof session material only to a private /tmp file. */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const mode = args.find((arg) => ["phase1", "verify", "gateway-negative"].includes(arg)) ?? "verify";
const statePath = process.env.HOARDR_CHAT_PROOF_STATE ?? "/tmp/hoardr-wave3-chat-proof.json";
const apiBase = (values.API_BASE_URL ?? "").replace(/\/+$/, "");
const webOrigin = (values.WEB_APP_ORIGINS ?? "").split(",").map((v) => v.trim()).filter(Boolean).find((v) => v.startsWith("https://")) ?? apiBase;
if (!apiBase) throw new Error("API_BASE_URL is required.");
const redact = (v) => typeof v === "string" && v.length > 8 ? `${v.slice(0, 4)}…${v.slice(-4)}` : v;
const must = (ok, msg) => { if (!ok) throw new Error(msg); };

async function api(path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), origin: webOrigin, ...headers },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { response, data, text };
}
function tokenOf(data) { return data.token ?? data.session?.token ?? data.sessionToken; }
async function signUp() {
  const email = `wave3-chat-proof-${Date.now()}-${randomUUID().slice(0, 8)}@hoardr.free`;
  const password = `wave3-chat-${randomUUID()}`;
  let r = await api("/v1/identity/auth/sign-up/email", { method: "POST", body: { email, password, name: "Wave 3 Chat Proof" } });
  let token = r.response.ok ? tokenOf(r.data) : undefined;
  let user = r.data.user;
  if (!token) {
    r = await api("/v1/identity/auth/sign-in/email", { method: "POST", body: { email, password } });
    must(r.response.ok, `sign-in failed ${r.response.status}: ${r.text.slice(0, 180)}`);
    token = tokenOf(r.data); user = r.data.user ?? user;
  }
  must(token && user?.id, `signup did not yield token/user: ${JSON.stringify(r.data).slice(0, 220)}`);
  return { email, token, userId: user.id };
}

async function sendChat({ token, message, threadId, clientMessageId, timeoutMs = 150_000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("chat SSE proof timed out")), timeoutMs);
  const response = await fetch(`${apiBase}/v1/agent/chat/stream`, {
    method: "POST",
    signal: controller.signal,
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-hoardr-session-token": token,
      "idempotency-key": clientMessageId,
      origin: webOrigin
    },
    body: JSON.stringify({ ...(threadId ? { threadId } : {}), clientMessageId, message, context: { surface: "mobile_chat" } })
  });
  if (!response.ok) throw new Error(`chat stream failed ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const events = [];
  let buffer = "";
  const decoder = new TextDecoder();
  const processBlock = (block) => {
    const event = block.match(/^event: (.+)$/m)?.[1];
    const dataLines = [...block.matchAll(/^data: (.*)$/gm)].map((m) => m[1]).join("\n");
    if (!event || !dataLines) return;
    events.push({ type: event, data: JSON.parse(dataLines) });
  };
  try {
    must(response.body, "chat response had no body stream");
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        processBlock(block);
      }
    }
    if (buffer.trim()) processBlock(buffer);
  } finally { clearTimeout(timer); }
  const error = events.find((event) => event.type === "error");
  return { events, error, threadEvent: events.find((event) => event.type === "thread"), done: events.find((event) => event.type === "done") };
}
function summarize(events) {
  const text = events.filter((e) => e.type === "text_delta").map((e) => e.data.delta).join("");
  return { text: text.slice(0, 500), frames: events.map((e) => e.type).join(","), matches: events.filter((e) => e.type === "match").length };
}
function loadState() { return JSON.parse(readFileSync(statePath, "utf8")); }
function saveState(state) { writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 }); }
async function sqlRows(query, params) {
  const sql = postgres(values.DATABASE_URL, { max: 1 });
  try { return await sql.unsafe(query, params); } finally { await sql.end(); }
}

if (mode === "gateway-negative") {
  const state = loadState();
  const r = await sendChat({ token: state.token, threadId: state.threadId, clientMessageId: `gwneg-${randomUUID()}`, message: "Are you still there?", timeoutMs: 30_000 }).catch((error) => ({ transportError: error }));
  const sawSafeError = r.error?.data?.retryable === true || /temporarily unavailable|temporary error|message is saved|chat stream failed 503/.test(String(r.error?.data?.message ?? r.transportError?.message ?? ""));
  must(sawSafeError, `gateway negative did not fail closed with a user-safe state: ${JSON.stringify(r).slice(0, 500)}`);
  console.log("gateway-down failure-mode proof fail-closed-user-safe ok");
  process.exit(0);
}

if (mode === "phase1") {
  const user = await signUp();
  const clientMessageId = `wave3-first-${randomUUID()}`;
  const message = "I need a solid wood dining table or wooden table. I can pick up near latitude 37.7749, longitude -122.4194 within 100 km. Please declare the want now.";
  const first = await sendChat({ token: user.token, clientMessageId, message });
  must(first.threadEvent?.data?.threadId, `first turn did not emit a thread frame: ${JSON.stringify(first.events).slice(0, 400)}`);
  must(first.done && !first.error, `first turn did not complete: error=${JSON.stringify(first.error)} events=${summarize(first.events).frames}`);
  saveState({ lane, ...user, threadId: first.threadEvent.data.threadId, firstClientMessageId: clientMessageId });
  const s = summarize(first.events);
  console.log(`chat-first-turn ok user=${redact(user.userId)} thread=${redact(first.threadEvent.data.threadId)} matches=${s.matches} text=${JSON.stringify(s.text)}`);
  console.log(`stateFile=${statePath}`);
  process.exit(0);
}

const state = loadState();
const wants = await sqlRows("select id,query,status,latitude,longitude,radius_km from wants where user_id=$1 order by created_at desc", [state.userId]);
const want = wants.find((row) => /wood|table|furniture/i.test(row.query));
must(want, `no interview-declared wood/table want found in DB for proof user; rows=${JSON.stringify(wants).slice(0, 400)}`);
console.log(`db-want ok want=${redact(want.id)} status=${want.status} query=${JSON.stringify(want.query)}`);

const secondClientMessageId = `wave3-followup-${randomUUID()}`;
const second = await sendChat({
  token: state.token,
  threadId: state.threadId,
  clientMessageId: secondClientMessageId,
  message: "I am back. What changed? Check my matches and show the best verified opportunities."
});
must(second.done && !second.error, `follow-up did not complete: error=${JSON.stringify(second.error)} events=${summarize(second.events).frames}`);
const summary = summarize(second.events);
const matchEvents = second.events.filter((event) => event.type === "match");
const badCards = matchEvents.filter((event) => !event.data.match?.listing?.id);
must(badCards.length === 0, "match event missing listing card data.");
for (const event of matchEvents.slice(0, 3)) {
  const id = event.data.match.listing.id;
  const publicCheck = await api(`/v1/supply/public/listings/${id}`);
  must(publicCheck.response.ok, `canonical listing proof /listing/${id} source row unavailable publicly (${publicCheck.response.status})`);
}
console.log(`chat-followup ok durableThread=${redact(state.threadId)} matches=${matchEvents.length} canonicalListingCards=${matchEvents.length - badCards.length} text=${JSON.stringify(summary.text)}`);
const messages = await sqlRows("select role,count(*)::int count from agent_messages where thread_id=$1 group by role order by role", [state.threadId]);
must(messages.some((row) => row.role === "assistant" && row.count >= 2), `assistant history not persisted twice: ${JSON.stringify(messages)}`);
console.log(`agent-history ok rows=${JSON.stringify(messages)}`);
console.log(`wave3-agent-chat-proof passed lane=${lane} api=${new URL(apiBase).host}`);
