import { handleCallback } from "@vercel/queue";

export function createOutboxQueueCallback(deliver: (message: Record<string, unknown>) => Promise<void>) {
  return handleCallback(async (message) => {
    await deliver(message as Record<string, unknown>);
  });
}
