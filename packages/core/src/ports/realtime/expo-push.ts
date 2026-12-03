import type { RealtimePort } from "../interfaces.js";
import type { WebhookEvent } from "@hoardr/contracts";

export type PushTokenResolver = (userId: string) => Promise<string[]>;

export class ExpoPushRealtimePort implements Pick<RealtimePort, "sendPush"> {
  constructor(
    private readonly resolveTokens: PushTokenResolver,
    private readonly endpoint = "https://exp.host/--/api/v2/push/send"
  ) {}

  async sendPush(userId: string, title: string, body: string, data?: Record<string, unknown>): Promise<void> {
    const tokens = await this.resolveTokens(userId);
    if (tokens.length === 0) return;
    const messages = tokens.map((token) => ({ to: token, title, body, ...(data ? { data } : {}) }));
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(messages)
    });
    if (!response.ok) {
      throw new Error(`Expo Push failed with ${response.status}: ${await response.text()}`);
    }
  }
}

export type WebhookTarget = { url: string; secret: string };
export type WebhookTargetResolver = (event: WebhookEvent) => Promise<WebhookTarget[]>;

export class WebhookRealtimePort implements Pick<RealtimePort, "publishWebhook"> {
  constructor(private readonly resolveTargets: WebhookTargetResolver) {}

  async publishWebhook(event: WebhookEvent): Promise<void> {
    const targets = await this.resolveTargets(event);
    const body = JSON.stringify(event);
    const failures: string[] = [];
    await Promise.all(targets.map(async (target) => {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const { signWebhookPayload } = await import("../auth/webhook-signatures.js");
      const response = await fetch(target.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hoardr-timestamp": timestamp,
          "x-hoardr-signature": signWebhookPayload(target.secret, timestamp, body)
        },
        body
      });
      if (!response.ok) failures.push(`${target.url}:${response.status}`);
    }));
    if (failures.length > 0) throw new Error(`Webhook delivery failed: ${failures.join(", ")}`);
  }
}

export class CompositeRealtimePort implements RealtimePort {
  constructor(
    private readonly push: Pick<RealtimePort, "sendPush">,
    private readonly webhook: Pick<RealtimePort, "publishWebhook">,
    private readonly invalidate?: RealtimePort["invalidateQueries"]
  ) {}

  async publishWebhook(event: WebhookEvent): Promise<void> {
    await this.webhook.publishWebhook(event);
  }

  async sendPush(userId: string, title: string, body: string, data?: Record<string, unknown>): Promise<void> {
    await this.push.sendPush(userId, title, body, data);
  }

  async invalidateQueries(scope: string, keys: string[]): Promise<void> {
    await this.invalidate?.(scope, keys);
  }
}
