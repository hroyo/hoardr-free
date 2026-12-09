import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { verifyBearerToken } from "better-auth/oauth2";
import { getLocalJwksSource } from "@better-auth/oauth-provider/internal";
import { createDbClient, type HoardrDbClient } from "@hoardr/db/client";
import { identityTables } from "@hoardr/db/schema";
import { IdentityService } from "@hoardr/core/domains/identity/service";
import { LedgerService } from "@hoardr/core/domains/ledger/service";
import { OutboxDeliveryService } from "@hoardr/core/domains/ledger/delivery";
import { createBetterAuth } from "@hoardr/core/ports/auth/better-auth";
import { twilioVerifyProviderFromEnv } from "@hoardr/core/ports/auth/twilio-verify";
import { ServiceAuthPort } from "@hoardr/core/ports/auth/service-auth-port";
import { VercelQueuePort } from "@hoardr/core/ports/queue/vercel-queue-port";
import { r2StorageFromEnv } from "@hoardr/core/ports/storage/r2";
import type { StoragePort } from "@hoardr/core";
import { CompositeRealtimePort, ExpoPushRealtimePort, WebhookRealtimePort } from "@hoardr/core/ports/realtime/expo-push";
import { SqlIdentityRepository } from "./drizzle-identity-repository.js";
import { SqlLedgerRepository } from "./sql-ledger-repository.js";
import { SqlSupplyRepository } from "./sql-supply-repository.js";
import { SqlDemandRepository } from "./sql-demand-repository.js";
import { SqlTransactionsRepository } from "./sql-transactions-repository.js";
import { SqlJudgeRepository } from "./sql-judge-repository.js";
import { DemandService, JudgeService, SupplyService, TransactionsService } from "@hoardr/core";

export type ApiServices = {
  client: HoardrDbClient;
  identity: IdentityService;
  ledger: LedgerService;
  supply: SupplyService;
  judge: JudgeService;
  demand: DemandService;
  transactions: TransactionsService;
  storage: StoragePort;
  authPort: ServiceAuthPort;
  outboxDelivery: OutboxDeliveryService;
  betterAuth: ReturnType<typeof createBetterAuth>;
  phoneAuthEnabled: boolean;
  runDomainCommand: <T extends Record<string, unknown>>(input: {
    callerScope: string;
    commandName: string;
    idempotencyKey: string;
    commandInput: unknown;
    eventType: string;
    eventPayload: (response: T) => Record<string, unknown>;
    execute: (services: { identity: IdentityService; ledger: LedgerService; supply: SupplyService; judge: JudgeService; demand: DemandService; transactions: TransactionsService }) => Promise<T>;
  }) => Promise<{ response: T; replayed: boolean; event: import("@hoardr/contracts").OutboxEvent }>;
};

let services: ApiServices | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.includes("replace-")) {
    throw new Error(`${name} must be configured before Wave 1 identity/ledger routes are used.`);
  }
  return value;
}

/** Jpeg bytes for the listing's `variants.model` renditions — the Tier-1
 * image slice's input. Missing photos or storage failures yield undefined so
 * the battery degrades to text-only rather than failing. */
export function modelImagesProviderFor(repo: SqlSupplyRepository, storage: StoragePort) {
  return async (listing: { id: string }): Promise<{ bytes: Uint8Array; mediaType: string }[] | undefined> => {
    const photos = await repo.listPhotosForListings([listing.id]);
    const keys = photos.flatMap((photo) => {
      const model = photo.variants["model"];
      // The decision model rejects degenerate shapes (banner crops, thumbnails
      // < 280px on a side — the provider floor) — skip them instead of failing
      // the whole slice. encodeModelJpeg upscales short edges to 280, so a
      // variant below the floor is a legacy pre-fix artifact.
      return model && Math.min(model.width, model.height) >= 280 ? [model.key] : [];
    }).slice(0, 4);
    if (keys.length === 0) return undefined;
    const fetched = await Promise.all(keys.map(async (key) => {
      const bytes = await storage.getObject(key).catch(() => undefined);
      return bytes ? { bytes, mediaType: "image/jpeg" as const } : undefined;
    }));
    const images = fetched.filter((image) => image !== undefined);
    return images.length > 0 ? images : undefined;
  };
}

export function getApiServices(): ApiServices {
  if (services) return services;
  const client = createDbClient(required("DATABASE_URL"));
  const identity = new IdentityService(new SqlIdentityRepository(client), required("WEBHOOK_SIGNING_SECRET"));
  const ledger = new LedgerService(new SqlLedgerRepository(client));
  const supply = new SupplyService(new SqlSupplyRepository(client));
  const judge = new JudgeService(new SqlJudgeRepository(client), {
    modelImages: (listing) => modelImagesProviderFor(new SqlSupplyRepository(client), storage)(listing)
  });
  const demand = new DemandService(new SqlDemandRepository(client));
  const transactions = new TransactionsService(new SqlTransactionsRepository(client));
  let storageBacking: StoragePort | undefined;
  const backingStorage = () => storageBacking ??= r2StorageFromEnv(process.env);
  const storage: StoragePort = {
    putObject: (input) => backingStorage().putObject(input),
    getObject: (key) => backingStorage().getObject(key),
    createSignedReadUrl: (key, expiresInSeconds) => backingStorage().createSignedReadUrl(key, expiresInSeconds),
    deleteObject: (key) => backingStorage().deleteObject(key)
  };
  const queue = new VercelQueuePort({ region: process.env.VERCEL_QUEUE_REGION ?? "iad1" });
  const push = new ExpoPushRealtimePort(async (userId) => identity.activePushTokens(userId));
  const webhook = new WebhookRealtimePort(async (event) => identity.listActiveWebhookEndpoints(event.type));
  const realtime = new CompositeRealtimePort(push, webhook);
  const outboxDelivery = new OutboxDeliveryService(ledger, queue, realtime);
  const apiBaseUrl = required("API_BASE_URL");
  const phoneVerificationProvider = twilioVerifyProviderFromEnv(process.env);
  const appleAuth = ["APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY", "APPLE_APP_BUNDLE_IDENTIFIER"].every((key) => process.env[key])
    ? {
      clientId: required("APPLE_CLIENT_ID"),
      teamId: required("APPLE_TEAM_ID"),
      keyId: required("APPLE_KEY_ID"),
      privateKey: required("APPLE_PRIVATE_KEY"),
      appBundleIdentifier: required("APPLE_APP_BUNDLE_IDENTIFIER")
    }
    : undefined;
  const betterAuth = createBetterAuth({
    baseURL: apiBaseUrl,
    basePath: "/v1/identity/auth",
    secret: required("BETTER_AUTH_SECRET"),
    trustedOrigins: [apiBaseUrl, process.env.BETTER_AUTH_URL ?? apiBaseUrl, ...(process.env.WEB_APP_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean), ...(process.env.NATIVE_APP_SCHEMES ?? "").split(",").map((value) => value.trim()).filter(Boolean)],
    database: drizzleAdapter(client.db, {
      provider: "pg",
      schema: identityTables,
      usePlural: true
    }),
    mcpResource: `${apiBaseUrl}/mcp`,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    apple: appleAuth,
    phoneVerificationProvider
  });
  const verifyBearer = async (token: string): Promise<Record<string, unknown> | undefined> => {
    try {
      const context = await betterAuth.$context;
      const localJwks = getLocalJwksSource(context as never);
      const keySource = localJwks
        ? {
          jwksFetch: localJwks.jwksFetch,
          ...(localJwks.jwksCacheKey ? { jwksCacheKey: localJwks.jwksCacheKey } : {})
        }
        : { jwksUrl: `${apiBaseUrl}/v1/identity/auth/jwks` };
      const claims = await verifyBearerToken(token, {
        ...keySource,
        verifyOptions: {
          issuer: context.baseURL,
          audience: `${apiBaseUrl}/mcp`,
          typ: "at+jwt",
          requiredClaims: ["azp"]
        }
      });
      return claims as Record<string, unknown>;
    } catch {
      return undefined;
    }
  };
  const authPort = new ServiceAuthPort(identity, process.env.INTERNAL_WORKER_TOKEN, verifyBearer);
  const runDomainCommand: ApiServices["runDomainCommand"] = async (input) => client.sql.begin(async (sql) => {
    const txIdentity = new IdentityService(new SqlIdentityRepository({ sql: sql as never }), required("WEBHOOK_SIGNING_SECRET"));
    const txLedger = new LedgerService(new SqlLedgerRepository({ sql: sql as never }));
    const txSupply = new SupplyService(new SqlSupplyRepository({ sql: sql as never }));
    const txJudge = new JudgeService(new SqlJudgeRepository({ sql: sql as never }), {
      modelImages: modelImagesProviderFor(new SqlSupplyRepository({ sql: sql as never }), storage)
    });
    const txDemand = new DemandService(new SqlDemandRepository({ sql: sql as never }));
    const txTransactions = new TransactionsService(new SqlTransactionsRepository({ sql: sql as never }));
    return txLedger.executeIdempotentWithOutbox({
      callerScope: input.callerScope,
      commandName: input.commandName,
      idempotencyKey: input.idempotencyKey,
      commandInput: input.commandInput,
      eventType: input.eventType,
      eventPayload: input.eventPayload,
      execute: () => input.execute({ identity: txIdentity, ledger: txLedger, supply: txSupply, judge: txJudge, demand: txDemand, transactions: txTransactions })
    });
  });
  services = { client, identity, ledger, supply, judge, demand, transactions, storage, authPort, outboxDelivery, betterAuth, phoneAuthEnabled: Boolean(phoneVerificationProvider), runDomainCommand };
  return services;
}

export function resetApiServicesForTests(): void {
  services = undefined;
}
