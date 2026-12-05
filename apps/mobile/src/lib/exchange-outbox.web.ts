import type { ClientExchangeTurnPayload } from "./api";

/** Web interim: the offline outbox is a native v1 capability. These no-ops keep
 * the platform-variant boundary explicit without putting sqlite/wasm in the
 * web export. */
export type OutboxExchangeMessage = {
  id: string;
  accountId: string;
  claimId: string;
  payload: ClientExchangeTurnPayload;
  idempotencyKey: string;
  createdAt: string;
};
export async function enqueueExchangeMessage(): Promise<void> {}
export async function listExchangeOutbox(): Promise<OutboxExchangeMessage[]> { return []; }
export async function removeExchangeOutboxMessage(): Promise<void> {}
export async function replayExchangeOutbox(): Promise<void> {}
