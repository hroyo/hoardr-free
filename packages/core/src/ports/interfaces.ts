import type { JudgeVerdict, Principal, WebhookEvent } from "@hoardr/contracts";

export type StorageObjectInput = {
  key: string;
  body: Uint8Array | string;
  contentType: string;
  metadata?: Record<string, string>;
};

export interface StoragePort {
  putObject(input: StorageObjectInput): Promise<{ key: string; etag: string }>;
  getObject(key: string): Promise<Uint8Array | undefined>;
  createSignedReadUrl(key: string, expiresInSeconds: number): Promise<string>;
  deleteObject(key: string): Promise<void>;
}

export type MeterChargeInput = {
  actorId: string;
  amountCents: number;
  chargeKind: string;
  idempotencyKey: string;
  campaignId?: string;
};

export interface MeterPort {
  assertWithinCap(actorId: string, amountCents: number, kind: "api" | "commerce"): Promise<void>;
  charge(input: MeterChargeInput): Promise<{ chargeId: string; status: "accepted" | "completed" | "failed" }>;
  getSpendCents(actorId: string, kind: "api" | "commerce"): Promise<number>;
}

export type JudgeModelInput = {
  listingId: string;
  title: string;
  description: string;
  imageKeys: string[];
  policyVersionId?: string;
};

export interface JudgeModelPort {
  judge(input: JudgeModelInput): Promise<JudgeVerdict>;
}

export type AuthResolutionInput = {
  authorizationHeader?: string;
  sessionToken?: string;
  apiKey?: string;
  internalWorkerToken?: string;
  webhookSignature?: string;
};

export interface AuthPort {
  resolvePrincipal(input: AuthResolutionInput): Promise<Principal>;
  requireScope(principal: Principal, scope: string): void;
}

export interface RealtimePort {
  publishWebhook(event: WebhookEvent): Promise<void>;
  sendPush(userId: string, title: string, body: string, data?: Record<string, unknown>): Promise<void>;
  invalidateQueries(scope: string, keys: string[]): Promise<void>;
}

export type QueueMessageInput = {
  topic: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  delaySeconds?: number;
};

export interface QueuePort {
  enqueue(input: QueueMessageInput): Promise<{ messageId: string }>;
  drain(topic: string, maxMessages: number): Promise<Array<{ messageId: string; payload: Record<string, unknown> }>>;
}

export type ChannelMessageInput = {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export interface ChannelPort {
  sendEmail(input: ChannelMessageInput): Promise<{ messageId: string }>;
  sendGiverMessage(input: ChannelMessageInput & { channel: "email" | "external_deep_link" }): Promise<{ messageId: string }>;
}

export interface Clock {
  now(): Date;
  isoNow(): string;
  advance(milliseconds: number): void;
}
