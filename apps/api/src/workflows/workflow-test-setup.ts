import { mkdir, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = fileURLToPath(new URL("../..", import.meta.url));
const artifactRoot = fileURLToPath(new URL("../../node_modules/.cache/hoardr-workflow-vitest/", import.meta.url));

function packageRootFromEntry(entrypoint: string, packageName: string): string {
  let current = path.dirname(entrypoint);
  for (;;) {
    if (path.basename(current) === packageName) return current;
    const parent = path.dirname(current);
    if (parent === current) throw new Error(`Unable to locate ${packageName} package root from ${entrypoint}.`);
    current = parent;
  }
}

/**
 * `@vercel/queue` is bundled by the workflow test runtime as an ESM island that
 * still imports `minimatch` by bare specifier. In this monorepo the generated
 * bundle otherwise climbs out of the repo and can resolve an unrelated legacy
 * copy from the developer machine. Bridge the exact dependency copy selected by
 * `@vercel/queue` into the isolated artifact root before the lazy test bundle is
 * first imported.
 */
async function installArtifactMinimatchBridge(): Promise<void> {
  const workflowRuntimePath = createRequire(`${apiRoot}package.json`).resolve("workflow/runtime");
  const requireFromWorkflow = createRequire(workflowRuntimePath);
  const coreRuntimePath = requireFromWorkflow.resolve("@workflow/core/runtime");
  const requireFromCore = createRequire(coreRuntimePath);
  const worldVercelPath = requireFromCore.resolve("@workflow/world-vercel");
  const requireFromWorldVercel = createRequire(worldVercelPath);
  const queuePath = requireFromWorldVercel.resolve("@vercel/queue");
  const requireFromQueue = createRequire(queuePath);
  const minimatchEntry = requireFromQueue.resolve("minimatch");
  const minimatchPackage = packageRootFromEntry(minimatchEntry, "minimatch");

  const bridgeNodeModules = path.join(artifactRoot, "node_modules");
  const bridgeTarget = path.join(bridgeNodeModules, "minimatch");
  await mkdir(bridgeNodeModules, { recursive: true });
  await rm(bridgeTarget, { recursive: true, force: true });
  await symlink(minimatchPackage, bridgeTarget, "dir");
}

await installArtifactMinimatchBridge();
