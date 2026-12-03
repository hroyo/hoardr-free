import { PollingQueueClient } from "@vercel/queue";
import type { QueueMessageInput, QueuePort } from "../interfaces.js";

export class VercelQueuePort implements QueuePort {
  private readonly client: PollingQueueClient;

  constructor(input: { region?: string; consumerGroup?: string } = {}) {
    this.client = new PollingQueueClient({ region: (input.region ?? "iad1") as never });
    this.consumerGroup = input.consumerGroup ?? "hoardr-api";
  }

  private readonly consumerGroup: string;

  async enqueue(input: QueueMessageInput): Promise<{ messageId: string }> {
    const result = await this.client.send(input.topic, input.payload, {
      idempotencyKey: input.idempotencyKey,
      ...(input.delaySeconds !== undefined ? { delaySeconds: input.delaySeconds } : {})
    });
    return { messageId: result.messageId ?? `deferred:${input.idempotencyKey}` };
  }

  async drain(topic: string, maxMessages: number): Promise<Array<{ messageId: string; payload: Record<string, unknown> }>> {
    const messages: Array<{ messageId: string; payload: Record<string, unknown> }> = [];
    await this.client.receive(topic, this.consumerGroup, async (message, metadata) => {
      messages.push({ messageId: metadata.messageId, payload: message as Record<string, unknown> });
    }, { limit: Math.min(10, Math.max(1, maxMessages)) });
    return messages;
  }
}
