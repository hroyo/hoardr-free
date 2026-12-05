import { getStoredValue, removeStoredValue, setStoredValue } from "./session-storage";

/**
 * Agent-key helpers for the personal MCP key screen.
 *
 * Trust contract: the key secret is shown exactly once at mint time and is
 * never written to any storage. Only the non-secret key id and metadata are
 * kept locally so the screen can offer revoke/rotate later. Losing the secret
 * means rotating — there is no recovery path, matching the identity domain.
 */

const AGENT_KEY_SCOPES = ["mcp:read", "mcp:write"] as const;
const recordStorageKey = "hoardr.agentKeyRecord";

export type AgentKeyRecord = {
  id: string;
  mintedAt: string;
  scopes: string[];
};

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!value) throw new Error("EXPO_PUBLIC_API_BASE_URL is not configured for this build.");
  return value.replace(/\/$/, "");
}

/** The MCP endpoint is lane config plus a fixed path — never a hardcoded host. */
export function mcpServerUrl(): string {
  return `${apiBaseUrl()}/mcp`;
}

function idempotencyKey(prefix: string): string {
  return `mobile-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function post<T>(path: string, token: string, key: string, body: unknown): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hoardr-session-token": token,
      "idempotency-key": key
    },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) as Record<string, unknown> : {};
  if (!response.ok) {
    throw new Error(typeof data.message === "string" ? data.message : `Request failed with status ${response.status}.`);
  }
  return data as T;
}

export function getAgentKeyRecord(): AgentKeyRecord | undefined {
  const raw = getStoredValue(recordStorageKey);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as AgentKeyRecord;
    return typeof parsed.id === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function saveAgentKeyRecord(record: AgentKeyRecord): void {
  setStoredValue(recordStorageKey, JSON.stringify(record));
}

export function clearAgentKeyRecord(): void {
  removeStoredValue(recordStorageKey);
}

/**
 * Mints a user-owned key with the MCP scopes. The secret is returned to the
 * caller exactly once and must be displayed, never persisted.
 */
export async function mintAgentKey(token: string, userId: string): Promise<{ id: string; secret: string }> {
  const data = await post<{ id: string; secret: string }>("/v1/identity/api-keys", token, idempotencyKey("agent-key-mint"), {
    idempotencyKey: idempotencyKey("agent-key-mint-body"),
    userId,
    scopes: [...AGENT_KEY_SCOPES]
  });
  saveAgentKeyRecord({ id: data.id, mintedAt: new Date().toISOString(), scopes: [...AGENT_KEY_SCOPES] });
  return data;
}

export async function revokeAgentKey(token: string, id: string): Promise<void> {
  await post("/v1/identity/api-keys/revoke", token, idempotencyKey("agent-key-revoke"), {
    id,
    idempotencyKey: idempotencyKey("agent-key-revoke-body")
  });
  clearAgentKeyRecord();
}

/**
 * The personal copy-paste instruction block, modeled on the marketing demo
 * panel at /agents but parameterized with the user's own key material. Paste
 * it into an agent (Claude, ChatGPT, Devin) and the agent connects itself.
 */
export function buildAgentInstructionBlock(secret: string): string {
  const mcpUrl = mcpServerUrl();
  return `Connect to the Hoardr MCP server and search verified free stuff for me.

Server: ${mcpUrl}
Auth header: x-hoardr-api-key: ${secret}

Once connected: use get_scan_stats to show me what Hoardr's agent
pipeline has been doing, then use search_free_stuff to find me a
mid-century dresser. Always give me the hoardr links for anything
worth grabbing.`;
}

/** Secret-free connection facts, safe to show any time. */
export function buildAgentConnectionFacts(): string {
  return `Server: ${mcpServerUrl()}\nAuth header: x-hoardr-api-key: <your key — shown once at mint>`;
}
