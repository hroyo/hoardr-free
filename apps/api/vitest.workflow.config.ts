import { fileURLToPath } from "node:url";
import { workflow } from "@workflow/vitest";
import { defineConfig } from "vitest/config";

const apiRoot = fileURLToPath(new URL(".", import.meta.url));
const artifactRoot = fileURLToPath(new URL("./node_modules/.cache/hoardr-workflow-vitest/", import.meta.url));

// The SWC transform derives workflow IDs from process.cwd(); pin the test
// process to the API package so they match the builder manifest exactly.
process.chdir(apiRoot);

export default defineConfig({
  root: apiRoot,
  plugins: [workflow({ cwd: apiRoot, rootDir: artifactRoot })],
  test: {
    include: ["src/workflows/**/*.integration.ts"],
    environment: "node",
    env: {
      NODE_ENV: "test",
      INTERNAL_WORKER_TOKEN: "test-internal-token"
    },
    passWithNoTests: false,
    setupFiles: ["src/workflows/workflow-test-setup.ts"],
    testTimeout: 20_000
  }
});
