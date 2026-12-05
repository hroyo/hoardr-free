import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Principal, Want } from "@hoardr/contracts";

const demandMocks = vi.hoisted(() => ({
  declareWant: vi.fn(),
  matchWantAgainstActiveListings: vi.fn(async () => []),
  markMatchAlerted: vi.fn(),
  listWantsForUser: vi.fn(),
  updateWantStatus: vi.fn(),
  listMatchesForUser: vi.fn()
}));

const commandMocks = vi.hoisted(() => ({
  notify: vi.fn(),
  runDomainCommand: vi.fn(async (input: {
    execute: (services: { demand: typeof demandMocks; ledger: { notify: ReturnType<typeof vi.fn> } }) => Promise<Record<string, unknown>>;
  }) => ({ response: await input.execute({ demand: demandMocks, ledger: commandMocks }), replayed: false, event: {} }))
}));

vi.mock("../realtime/composition.js", () => ({
  getApiServices: () => ({
    client: { sql: vi.fn(async () => []) },
    supply: { searchListings: vi.fn(async () => []) },
    demand: demandMocks,
    runDomainCommand: commandMocks.runDomainCommand
  })
}));

import { createWave0McpHandler } from "./registry.js";

function want(overrides: Record<string, unknown> = {}): Want {
  return {
    id: "wnt_test",
    userId: "usr_test",
    query: "bookshelf",
    status: "ACTIVE",
    strictnessTier: "picky",
    maxPriceCents: 0,
    mandateJson: {
      pickupWindows: [],
      autoCommitMaxPriceCents: 0,
      escalationChannel: "push",
      exclusions: []
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  } as unknown as Want;
}

function principal(scopes: string[]): Principal {
  return {
    actorId: "agent_test",
    actorType: "agent",
    onBehalfOfUserId: "usr_test",
    scopes,
    trustTier: 3
  } as unknown as Principal;
}

async function verifyTestToken(_req: Request, bearerToken?: string) {
  if (bearerToken === "read-token") {
    return { token: bearerToken, clientId: "agent_test", scopes: ["mcp:read"], extra: { principal: principal(["mcp:read"]) } };
  }
  if (bearerToken === "write-token") {
    return { token: bearerToken, clientId: "agent_test", scopes: ["mcp:write"], extra: { principal: principal(["mcp:write"]) } };
  }
  if (bearerToken === "no-mcp-scope-token") {
    return { token: bearerToken, clientId: "agent_test", scopes: ["system:read"], extra: { principal: principal(["system:read"]) } };
  }
  return undefined;
}

async function rpc(handler: (req: Request) => Promise<Response>, body: Record<string, unknown>, token: string) {
  const response = await handler(new Request("http://test/mcp", {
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
  else if (text) payload = JSON.parse(text);
  return { response, text, payload: payload as Record<string, unknown> | undefined };
}

async function initializedHandler(token: string) {
  const handler = createWave0McpHandler(verifyTestToken);
  await rpc(handler, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vitest", version: "0" } }
  }, token);
  return handler;
}

describe("MCP write tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects callers with no MCP surface scope before protocol methods run", async () => {
    const handler = createWave0McpHandler(verifyTestToken);
    const listed = await rpc(handler, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {}
    }, "no-mcp-scope-token");

    expect(listed.response.status).toBe(403);
    expect(commandMocks.runDomainCommand).not.toHaveBeenCalled();
  });

  it("rejects want writes for a read-only token before touching the demand service", async () => {
    const handler = await initializedHandler("read-token");
    const called = await rpc(handler, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "declare_want", arguments: { query: "bookshelf" } }
    }, "read-token");

    expect(called.response.status).toBe(403);
    expect(demandMocks.declareWant).not.toHaveBeenCalled();
  });

  it("rejects match reads for a write-only token before touching the demand service", async () => {
    const handler = await initializedHandler("write-token");
    const called = await rpc(handler, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "check_matches", arguments: {} }
    }, "write-token");

    expect(called.response.status).toBe(403);
    expect(demandMocks.listMatchesForUser).not.toHaveBeenCalled();
  });

  it("declares a want for the delegated human with geo converted to domain units", async () => {
    demandMocks.declareWant.mockResolvedValue(want({ maxPriceCents: 2000, latitude: 37.7749, longitude: -122.4194, radiusKm: 10 }));
    const handler = await initializedHandler("write-token");
    const called = await rpc(handler, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "declare_want",
        arguments: {
          query: "bookshelf",
          category: "furniture",
          maxValueCents: 2000,
          latitude: 37.7749,
          longitude: -122.4194,
          radiusMeters: 10_000
        }
      }
    }, "write-token");

    expect(called.response.status).toBe(200);
    expect(commandMocks.runDomainCommand).toHaveBeenCalledWith(expect.objectContaining({
      callerScope: "usr_test",
      commandName: "demand.declareWant",
      idempotencyKey: expect.stringMatching(/^mcp-declare-want-usr_test-[a-f0-9]{24}$/),
      commandInput: {
        query: "bookshelf",
        category: "furniture",
        maxPriceCents: 2000,
        latitude: 37.7749,
        longitude: -122.4194,
        radiusKm: 10
      }
    }));
    expect(demandMocks.declareWant).toHaveBeenCalledWith("usr_test", {
      query: "bookshelf",
      category: "furniture",
      maxPriceCents: 2000,
      latitude: 37.7749,
      longitude: -122.4194,
      radiusKm: 10
    });
    const result = called.payload?.result as { structuredContent?: Record<string, unknown> } | undefined;
    expect(result?.structuredContent).toMatchObject({
      resultCount: 1,
      want: { id: "wnt_test", status: "ACTIVE", radiusMeters: 10_000 }
    });
    expect(JSON.stringify(result?.structuredContent)).toContain("Do not imply");
  });

  it("withdraws through updateWantStatus only", async () => {
    demandMocks.updateWantStatus.mockResolvedValue(want({ status: "WITHDRAWN" }));
    const handler = await initializedHandler("write-token");
    const called = await rpc(handler, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "withdraw_want", arguments: { wantId: "wnt_test" } }
    }, "write-token");

    expect(called.response.status).toBe(200);
    expect(commandMocks.runDomainCommand).toHaveBeenCalledWith(expect.objectContaining({
      callerScope: "usr_test",
      commandName: "demand.updateWantStatus",
      idempotencyKey: expect.stringMatching(/^mcp-update-want-status-usr_test-[a-f0-9]{24}$/),
      commandInput: { wantId: "wnt_test", status: "WITHDRAWN" }
    }));
    expect(demandMocks.updateWantStatus).toHaveBeenCalledWith("usr_test", "wnt_test", "WITHDRAWN");
  });

  it("lists wants and reads matches for the delegated human with a read token", async () => {
    demandMocks.listWantsForUser.mockResolvedValue([want()]);
    demandMocks.listMatchesForUser.mockResolvedValue([]);
    const handler = await initializedHandler("read-token");

    const wants = await rpc(handler, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "list_wants", arguments: {} }
    }, "read-token");
    expect(wants.response.status).toBe(200);
    expect(demandMocks.listWantsForUser).toHaveBeenCalledWith("usr_test");
    expect((wants.payload?.result as { structuredContent?: unknown }).structuredContent).toMatchObject({ resultCount: 1, activeCount: 1 });

    const matches = await rpc(handler, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "check_matches", arguments: { maxResults: 5 } }
    }, "read-token");
    expect(matches.response.status).toBe(200);
    expect(demandMocks.listMatchesForUser).toHaveBeenCalledWith("usr_test", 30);
    expect((matches.payload?.result as { structuredContent?: unknown }).structuredContent).toMatchObject({ resultCount: 0, matches: [] });
  });
});
