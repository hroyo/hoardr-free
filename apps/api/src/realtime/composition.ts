import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createDbClient, type HoardrDbClient } from "@hoardr/db/client";
import { identityTables } from "@hoardr/db/schema";
import { IdentityService } from "@hoardr/core/domains/identity/service";
import { LedgerService } from "@hoardr/core/domains/ledger/service";
import { OutboxDeliveryService } from "@hoardr/core/domains/ledger/delivery";
import { createBetterAuth } from "@hoardr/core/ports/auth/better-auth";
import { ServiceAuthPort } from "@hoardr/core/ports/auth/service-auth-port";
import { VercelQueuePort } from "@hoardr/core/ports/queue/vercel-queue-port";
import { CompositeRealtimePort, ExpoPushRealtimePort, WebhookRealtimePort } from "@hoardr/core/ports/realtime/expo-push";
import { SqlIdentityRepository } from "./drizzle-identity-repository";
import { SqlLedgerRepository } from "./sql-ledger-repository";

export type ApiServices = {
  client: HoardrDbClient;
  identity: IdentityService;
  ledger: LedgerService;
  authPort: ServiceAuthPort;
  outboxDelivery: OutboxDeliveryService;
  betterAuth: ReturnType<typeof createBetterAuth>;
};

let services: ApiServices | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.includes("replace-")) {
    throw new Error(`${name} must be configured before Wave 1 identity/ledger routes are used.`);
  }
  return value;
}

export function getApiServices(): ApiServices {
  if (services) return services;
  const client = createDbClient(required("DATABASE_URL"));
  const identity = new IdentityService(new SqlIdentityRepository(client), required("WEBHOOK_SIGNING_SECRET"));
  const ledger = new LedgerService(new SqlLedgerRepository(client));
  const authPort = new ServiceAuthPort(identity, process.env.INTERNAL_WORKER_TOKEN);
  const queue = new VercelQueuePort({ region: process.env.VERCEL_QUEUE_REGION ?? "iad1" });
  const push = new ExpoPushRealtimePort(async (userId) => identity.activePushTokens(userId));
  const webhook = new WebhookRealtimePort(async (event) => identity.listActiveWebhookEndpoints(event.type));
  const realtime = new CompositeRealtimePort(push, webhook);
  const outboxDelivery = new OutboxDeliveryService(ledger, queue, realtime);
  const apiBaseUrl = required("API_BASE_URL");
  const betterAuth = createBetterAuth({
    baseURL: apiBaseUrl,
    basePath: "/v1/identity/auth",
    secret: required("BETTER_AUTH_SECRET"),
    trustedOrigins: [apiBaseUrl, process.env.BETTER_AUTH_URL ?? apiBaseUrl],
    database: drizzleAdapter(client.db, {
      provider: "pg",
      schema: identityTables,
      usePlural: true
    })
  });
  services = { client, identity, ledger, authPort, outboxDelivery, betterAuth };
  return services;
}

export function resetApiServicesForTests(): void {
  services = undefined;
}
