import type { AgentKeyRecord } from "./agent-keys";

const recordStorageKey = "hoardr.agentKeyRecord";
export function getAgentKeyRecord(): AgentKeyRecord | undefined {
  try {
    const raw = localStorage.getItem(recordStorageKey);
    return raw ? JSON.parse(raw) as AgentKeyRecord : undefined;
  } catch { return undefined; }
}
export function saveAgentKeyRecord(record: AgentKeyRecord): void {
  try { localStorage.setItem(recordStorageKey, JSON.stringify(record)); } catch { /* best effort */ }
}
export function clearAgentKeyRecord(): void {
  try { localStorage.removeItem(recordStorageKey); } catch { /* best effort */ }
}
export async function hydrateAgentKeyRecord(): Promise<void> {}
