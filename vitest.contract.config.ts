import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@hoardr/contracts": new URL("./packages/contracts/src/index.ts", import.meta.url).pathname,
      "@hoardr/core/ports/test-doubles": new URL("./packages/core/src/ports/test-doubles.ts", import.meta.url).pathname,
      "@hoardr/core/ports": new URL("./packages/core/src/ports/interfaces.ts", import.meta.url).pathname,
      "@hoardr/core": new URL("./packages/core/src/index.ts", import.meta.url).pathname,
      "@hoardr/db": new URL("./packages/db/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    include: ["tests/contract/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    environment: "node",
    passWithNoTests: false,
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
});
