import { sendFeedInteraction, type AppliedFold, type FeedInteractionKind, type FeedPassReason } from "./api";

/** Web interim: the offline outbox is a native v1 capability. These no-ops
 * keep the platform-variant boundary explicit — the send passthrough means
 * the gestures still reach the server, they just aren't queueable. */
export type FeedInteractionInput = {
  kind: FeedInteractionKind;
  listingId: string;
  reason?: FeedPassReason;
  contextTag?: string;
  wildcard?: boolean;
};
export type OutboxFeedInteraction = {
  id: string;
  accountId: string;
  listingId: string;
  input: FeedInteractionInput;
  idempotencyKey: string;
  createdAt: string;
};
export async function enqueueFeedInteraction(): Promise<void> {}
export async function listFeedOutbox(): Promise<OutboxFeedInteraction[]> { return []; }
export async function removeFeedOutboxMessage(): Promise<void> {}
export async function removeFeedOutboxForListing(): Promise<void> {}
export async function replayFeedOutbox(): Promise<void> {}
export async function sendFeedInteractionOrQueue(input: FeedInteractionInput): Promise<AppliedFold[]> {
  return sendFeedInteraction(input);
}
