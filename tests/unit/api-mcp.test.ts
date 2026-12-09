import { describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app";
import { createWave0McpHandler } from "../../apps/api/src/mcp/registry";

async function verifyTestToken(_req: Request, bearerToken?: string) {
  if (bearerToken === "test-internal-token") {
    return {
      token: bearerToken,
      clientId: "wave0-test-client",
      scopes: ["*"],
      extra: { principal: { actorId: "internal-worker", actorType: "system", scopes: ["*"], trustTier: 5 } }
    };
  }
  if (bearerToken === "test-limited-token") return { token: bearerToken, clientId: "wave0-limited-client", scopes: [] };
  return undefined;
}

function createTestApp() {
  return createApp({ mcpHandler: createWave0McpHandler(verifyTestToken) });
}

async function mcpRpc(body: Record<string, unknown>, token = "test-internal-token") {
  const response = await createTestApp().fetch(new Request("http://test/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  }));
  const text = await response.text();
  const dataLine = text.split("\n").find((line) => line.startsWith("data: "));
  let payload: unknown;
  if (dataLine) payload = JSON.parse(dataLine.slice(6));
  else if (text) {
    try { payload = JSON.parse(text); } catch { payload = undefined; }
  }
  return { response, text, payload: payload as Record<string, unknown> | undefined };
}

async function initialize() {
  return mcpRpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vitest", version: "0" } }
  });
}

describe("MCP Streamable HTTP adapter", () => {
  it("requires authentication and at least one MCP surface scope", async () => {
    const unauthenticated = await createTestApp().fetch(new Request("http://test/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(unauthenticated.status).toBe(401);

    const insufficient = await mcpRpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, "test-limited-token");
    expect(insufficient.response.status).toBe(403);
  });

  it("lists the live agent substrate tools rather than the retired wave0 smoke tool", async () => {
    await initialize();
    const listed = await mcpRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    expect(listed.response.status).toBe(200);
    const tools = (listed.payload?.result as { tools?: Array<{ name: string; annotations?: Record<string, unknown> }> } | undefined)?.tools ?? [];
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "browse_local_inventory",
      "check_matches",
      "create_project",
      "declare_want",
      "get_scan_stats",
      "get_taste_profile",
      "list_projects",
      "list_wants",
      "record_match_feedback",
      "search_free_stuff",
      "update_project",
      "update_taste_profile",
      "update_want",
      "withdraw_want"
    ]);
    expect(tools.find((tool) => tool.name === "search_free_stuff")?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });
    expect(tools.some((tool) => /claim|payment|exchange/.test(tool.name))).toBe(false);
  });

  it("rejects invalid tool input through the MCP schema boundary", async () => {
    await initialize();
    const called = await mcpRpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "declare_want", arguments: { query: "" } }
    });
    expect(called.response.status).toBe(200);
    expect(called.payload?.error ?? called.payload?.result).toBeTruthy();
    expect(called.text).toContain("error");
  });
});
