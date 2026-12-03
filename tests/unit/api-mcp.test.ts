import { describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app";
import { createWave0McpHandler } from "../../apps/api/src/mcp/registry";

async function verifyTestToken(_req: Request, bearerToken?: string) {
  if (bearerToken === "test-internal-token") {
    return {
      token: bearerToken,
      clientId: "wave0-test-client",
      scopes: ["mcp:smoke"],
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
  return { response, text, payload: dataLine ? JSON.parse(dataLine.slice(6)) : undefined };
}

describe("Wave 0 MCP Streamable HTTP adapter", () => {
  it("requires OAuth bearer authentication and sufficient scope", async () => {
    const unauthenticated = await createTestApp().fetch(new Request("http://test/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(unauthenticated.status).toBe(401);

    const insufficient = await mcpRpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, "test-limited-token");
    expect(insufficient.response.status).toBe(403);
  });

  it("serves the same smoke contract through an authenticated tool invocation", async () => {
    await mcpRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vitest", version: "0" } }
    });

    const listed = await mcpRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    expect(listed.payload.result.tools[0]).toMatchObject({
      name: "wave0_smoke",
      annotations: { readOnlyHint: true, idempotentHint: true }
    });
    expect(listed.payload.result.tools[0].inputSchema.required).toEqual(["idempotencyKey", "text"]);
    expect(listed.payload.result.tools[0]._meta.ui.resourceUri).toBe("ui://hoardr/wave0-smoke.html");

    const called = await mcpRpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "wave0_smoke", arguments: { idempotencyKey: "mcp-smoke-1", text: "hello mcp" } }
    });
    expect(called.response.status).toBe(200);
    expect(called.payload.result.structuredContent).toMatchObject({
      status: "completed",
      echo: "hello mcp",
      principalActorId: "internal-worker"
    });
  });

  it("rejects invalid tool input through the shared Zod contract", async () => {
    const called = await mcpRpc({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "wave0_smoke", arguments: { idempotencyKey: "mcp-smoke-1", text: "" } }
    });
    expect(called.response.status).toBe(200);
    expect(called.payload.error ?? called.payload.result).toBeTruthy();
    expect(called.text).toContain("error");
  });
});
