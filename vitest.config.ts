import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@hoardr/contracts": new URL("./packages/contracts/src/index.ts", import.meta.url).pathname,
      "@hoardr/core/models": new URL("./packages/core/src/models.ts", import.meta.url).pathname,
      "@hoardr/core/domains/identity/service": new URL("./packages/core/src/domains/identity/service.ts", import.meta.url).pathname,
      "@hoardr/core/domains/ledger/service": new URL("./packages/core/src/domains/ledger/service.ts", import.meta.url).pathname,
      "@hoardr/core/domains/ledger/delivery": new URL("./packages/core/src/domains/ledger/delivery.ts", import.meta.url).pathname,
      "@hoardr/core/ports/auth/better-auth": new URL("./packages/core/src/ports/auth/better-auth.ts", import.meta.url).pathname,
      "@hoardr/core/ports/auth/twilio-verify": new URL("./packages/core/src/ports/auth/twilio-verify.ts", import.meta.url).pathname,
      "@hoardr/core/ports/auth/service-auth-port": new URL("./packages/core/src/ports/auth/service-auth-port.ts", import.meta.url).pathname,
      "@hoardr/core/ports/queue/vercel-queue-port": new URL("./packages/core/src/ports/queue/vercel-queue-port.ts", import.meta.url).pathname,
      "@hoardr/core/ports/queue/outbox-callback": new URL("./packages/core/src/ports/queue/outbox-callback.ts", import.meta.url).pathname,
      "@hoardr/core/ports/realtime/expo-push": new URL("./packages/core/src/ports/realtime/expo-push.ts", import.meta.url).pathname,
      "@hoardr/core/ports/storage/r2": new URL("./packages/core/src/ports/storage/r2.ts", import.meta.url).pathname,
      "@hoardr/core/ports/test-doubles": new URL("./packages/core/src/ports/test-doubles.ts", import.meta.url).pathname,
      "@hoardr/core/ports": new URL("./packages/core/src/ports/interfaces.ts", import.meta.url).pathname,
      "@hoardr/core/worth": new URL("./packages/core/src/domains/demand/worth.ts", import.meta.url).pathname,
      "@hoardr/core/demand-embeddings": new URL("./packages/core/src/read-models/demand-embeddings.ts", import.meta.url).pathname,
      "@hoardr/core/embedding": new URL("./packages/core/src/domains/demand/embedding.ts", import.meta.url).pathname,
      "@hoardr/core": new URL("./packages/core/src/index.ts", import.meta.url).pathname,
      "@hoardr/db/client": new URL("./packages/db/src/client.ts", import.meta.url).pathname,
      "@hoardr/db/schema": new URL("./packages/db/src/schema/index.ts", import.meta.url).pathname,
      "@hoardr/db": new URL("./packages/db/src/index.ts", import.meta.url).pathname,
      "@hoardr/brand": new URL("./packages/brand/src/index.ts", import.meta.url).pathname,
      "@hoardr/ui": new URL("./packages/ui/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts", "tests/unit/**/*.test.ts"],
    exclude: ["**/node_modules/**", "apps/mobile/**", "apps/web/**"],
    environment: "node",
    env: { INTERNAL_WORKER_TOKEN: "test-internal-token" },
    passWithNoTests: false,
    testTimeout: 15_000
  }
});
