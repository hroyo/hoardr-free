import { fileURLToPath } from "node:url";
import { workflow } from "@workflow/vitest";
import { defineConfig } from "vitest/config";

const apiRoot = fileURLToPath(new URL(".", import.meta.url));
const srcRoot = fileURLToPath(new URL("./src/", import.meta.url));
const artifactRoot = fileURLToPath(new URL("./node_modules/.cache/hoardr-workflow-vitest/", import.meta.url));

// The SWC transform derives workflow IDs from process.cwd(). Pin both the
// transform and the test builder to src so they match the production builder
// manifest exactly while recursive test discovery cannot see generated dist
// bundles (which contain SDK-internal directive strings by design).
process.chdir(srcRoot);

export default defineConfig({
  root: apiRoot,
  plugins: [workflow({ cwd: srcRoot, rootDir: artifactRoot })],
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
