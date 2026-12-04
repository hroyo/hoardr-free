import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import {
  assertWorkflowVercelConfig,
  buildWorkflowRuntime,
  createWorkflowApplicationTransformPlugin,
  loadWorkflowBuilders
} from "./workflow-build.mjs";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(apiRoot, "../..");

const workspacePackageRoots = {
  "@hoardr/contracts": path.join(repoRoot, "packages/contracts/src"),
  "@hoardr/core": path.join(repoRoot, "packages/core/src"),
  "@hoardr/db": path.join(repoRoot, "packages/db/src")
};

function resolveWorkspaceImport(specifier) {
  for (const [packageName, sourceRoot] of Object.entries(workspacePackageRoots)) {
    if (specifier !== packageName && !specifier.startsWith(`${packageName}/`)) {
      continue;
    }

    const subpath = specifier === packageName ? "" : specifier.slice(packageName.length + 1);
    const base = subpath ? path.join(sourceRoot, subpath) : sourceRoot;
    const candidates = subpath
      ? [`${base}.ts`, path.join(base, "index.ts")]
      : [path.join(base, "index.ts")];

    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

const workflowBuilders = await loadWorkflowBuilders(apiRoot);
const workflowApplicationTransformPlugin = createWorkflowApplicationTransformPlugin({
  applySwcTransform: workflowBuilders.applySwcTransform,
  apiRoot,
  repoRoot
});

const workspaceSourcePlugin = {
  name: "hoardr-workspace-source",
  setup(build) {
    build.onResolve({ filter: /^@hoardr\// }, (args) => {
      const resolved = resolveWorkspaceImport(args.path);
      if (!resolved) {
        throw new Error(`Unable to resolve workspace source import: ${args.path}`);
      }
      return { path: resolved };
    });

  }
};

const sharedOptions = {
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  sourcemap: false,
  banner: {
    js: "import { createRequire as __hoardrCreateRequire } from \"node:module\"; const require = __hoardrCreateRequire(import.meta.url);"
  },
  logLevel: "info",
  plugins: [workspaceSourcePlugin, workflowApplicationTransformPlugin],
  external: ["sharp"]
};

await esbuild.build({
  ...sharedOptions,
  entryPoints: [path.join(apiRoot, "src/index.ts")],
  outfile: path.join(apiRoot, "dist/index.js")
});

await esbuild.build({
  ...sharedOptions,
  entryPoints: [path.join(apiRoot, "src/queue-outbox.ts")],
  outfile: path.join(apiRoot, "dist/queue-outbox.js")
});

const workflowBuild = await buildWorkflowRuntime({ apiRoot, repoRoot });
await assertWorkflowVercelConfig({
  apiRoot,
  getWorkflowQueueTrigger: workflowBuilders.getWorkflowQueueTrigger
});
console.log(`workflow runtime artifacts: ${workflowBuild.inputFiles.length} input file(s), combined flow + webhook emitted under ${path.relative(apiRoot, workflowBuild.outputDir)}`);
