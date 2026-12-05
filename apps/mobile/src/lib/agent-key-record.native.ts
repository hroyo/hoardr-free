import * as SecureStore from "expo-secure-store";
import type { AgentKeyRecord } from "./agent-keys";

const recordStorageKey = "hoardr.agentKeyRecord";
let memory: AgentKeyRecord | undefined;

export function getAgentKeyRecord(): AgentKeyRecord | undefined { return memory; }
export function saveAgentKeyRecord(record: AgentKeyRecord): void {
  memory = record;
  void SecureStore.setItemAsync(recordStorageKey, JSON.stringify(record)).catch(() => undefined);
}
export function clearAgentKeyRecord(): void {
  memory = undefined;
  void SecureStore.deleteItemAsync(recordStorageKey).catch(() => undefined);
}
export async function hydrateAgentKeyRecord(): Promise<void> {
  try {
    const raw = await SecureStore.getItemAsync(recordStorageKey);
    memory = raw ? JSON.parse(raw) as AgentKeyRecord : undefined;
  } catch { memory = undefined; }
}
