#!/usr/bin/env node
/** Headless browser proof for the Wave 3 key screen and chat shell. Never prints secrets. */
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const base = (args.find((arg) => arg.startsWith("http")) ?? values.PROOF_WEB_BASE_URL ?? "https://dev.app.hoardr.free").replace(/\/+$/, "");
const apiBase = (values.API_BASE_URL ?? "").replace(/\/+$/, "");
const outDir = `artifacts/wave3-browser-${lane}`;
mkdirSync(outDir, { recursive: true });
const sessionPath = `/tmp/hoardr-wave3-browser-session-${process.pid}.json`;
const executablePath = process.env.HOARDR_PLAYWRIGHT_CHROMIUM
  ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1148/chrome-mac/headless_shell`;

function must(condition, message) {
  if (!condition) throw new Error(message);
}
async function shot(page, name) {
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
  console.log(`screenshot ${outDir}/${name}.png`);
}

const email = `wave3-browser-${Date.now()}-${randomUUID().slice(0, 8)}@hoardr.free`;
const password = `wave3-browser-${randomUUID()}`;
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const page = await browser.newPage({ viewport: { width: 430, height: 920 } });
page.setDefaultTimeout(20_000);

try {
  await page.goto(`${base}/sign-in?mode=sign-up`, { waitUntil: "networkidle" });
  await page.getByPlaceholder("Name").fill("Wave 3 Browser Proof");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByText("Create account", { exact: true }).last().click();
  await page.waitForURL((url) => !url.pathname.includes("sign-in"), { timeout: 20_000 });
  const session = await page.evaluate(() => ({
    token: globalThis.localStorage?.getItem("hoardr.sessionToken"),
    user: JSON.parse(globalThis.localStorage?.getItem("hoardr.user") ?? "null")
  }));
  must(session.token && session.user?.id, "browser sign-up did not store a session token/user.");
  writeFileSync(sessionPath, JSON.stringify({ lane, email, userId: session.user.id, token: session.token }), { mode: 0o600 });
  console.log(`browser-signup ok user=${session.user.id.slice(0, 4)}…${session.user.id.slice(-4)} sessionFile=${sessionPath}`);

  await page.goto(`${base}/agent-keys`, { waitUntil: "networkidle" });
  await page.getByText("Mint my agent key", { exact: true }).click();
  await page.getByText("Key minted — copy this block now.", { exact: true }).waitFor();
  await shot(page, "agent-keys-minted");
  const block = await page.locator("text=Connect to the Hoardr MCP server").first().textContent();
  must(block?.includes("Auth header: x-hoardr-api-key:"), "minted instruction block did not render key material.");
  const secret = block.match(/Auth header: x-hoardr-api-key:\s*(\S+)/)?.[1];
  must(secret, "could not extract proof key from the rendered block.");
  writeFileSync(`/tmp/hoardr-wave3-key-${process.pid}.json`, JSON.stringify({ secret, block }), { mode: 0o600 });
  console.log(`agent-keys proof block rendered secretFile=/tmp/hoardr-wave3-key-${process.pid}.json secret=redacted`);

  await page.getByText("Revoke key", { exact: true }).click();
  await page.getByText("Tap again to confirm revoke", { exact: true }).click();
  await page.getByText("No key on this device yet.", { exact: true }).waitFor();
  await shot(page, "agent-keys-revoked");
  const dead = await fetch(`${apiBase}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-hoardr-api-key": secret },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "dead-key-proof", version: "0" } } })
  });
  must(dead.status === 401, `revoked key initialize returned ${dead.status}, expected 401.`);
  console.log("agent-keys revoke proof dead-key-401 ok");

  await page.goto(`${base}/chat`, { waitUntil: "networkidle" });
  const input = page.locator('[data-testid="agent-chat-input"], textarea').first();
  await input.fill("I need a wooden bookshelf near San Francisco. Good condition only; I can pick up within 10 km.");
  await shot(page, "chat-before-send");
  await page.locator('[data-testid="agent-chat-send"], button:has-text("Send")').first().click();
  const assistant = page.locator('[data-testid="agent-chat-assistant-message"]').last();
  await page.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('[data-testid="agent-chat-assistant-message"]')];
    const text = nodes.at(-1)?.textContent ?? "";
    return !text.includes("Thinking…") && text.replace(/^\s*hoardr\s*/, "").trim().length > 0;
  }, undefined, { timeout: 90_000 });
  const assistantText = await assistant.textContent() ?? "";
  must(!/temporary error|could not be loaded|message is saved|try again in a moment/i.test(assistantText), `chat surface rendered a failure state: ${assistantText.slice(-500)}`);
  await shot(page, "chat-interview-started");
  console.log("chat proof interview-start completed-assistant-turn ok");
  console.log(`wave3-browser-proof passed lane=${lane} base=${new URL(base).host}`);
} finally {
  await browser.close().catch(() => {});
}
