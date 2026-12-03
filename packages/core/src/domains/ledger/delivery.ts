import type { QueuePort, RealtimePort } from "../../ports/interfaces.js";
import type { OutboxEvent, WebhookEvent } from "@hoardr/contracts";
import type { LedgerService } from "./service.js";

export const OUTBOX_QUEUE_TOPIC = "hoardr-outbox-events";

export class OutboxDeliveryService {
  constructor(
    private readonly ledger: LedgerService,
    private readonly queue: QueuePort,
    private readonly realtime?: RealtimePort
  ) {}

  async enqueuePending(limit = 25): Promise<number> {
    return this.ledger.sweepOutbox(new Date(), limit, async (event) => {
      await this.queue.enqueue({
        topic: OUTBOX_QUEUE_TOPIC,
        payload: event as unknown as Record<string, unknown>,
        idempotencyKey: `outbox:${event.id}`
      });
    });
  }

  async deliverMessage(payload: Record<string, unknown>): Promise<void> {
    if (!this.realtime) return;
    const event = payload as unknown as OutboxEvent;
    const webhookEvent = event.payload.event as WebhookEvent | undefined;
    if (webhookEvent?.type) {
      await this.realtime.publishWebhook(webhookEvent);
    }
    const push = event.payload.push as { userId?: string; title?: string; body?: string; data?: Record<string, unknown> } | undefined;
    if (push?.userId && push.title && push.body) {
      await this.realtime.sendPush(push.userId, push.title, push.body, push.data);
    }
  }
}
