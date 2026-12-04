import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * `@workflow/builders` is an implementation dependency of the workflow package's
 * framework integrations rather than a direct Hoardr dependency. Resolve it
 * through `@workflow/nitro` so pnpm's strict symlink layout is honored without
 * adding a duplicate direct dependency or changing the lockfile.
 */
export async function loadWorkflowBuilders(apiRoot) {
  const requireFromApi = createRequire(path.join(apiRoot, "package.json"));
  const requireFromWorkflow = createRequire(requireFromApi.resolve("workflow/nitro"));
  const nitroPath = requireFromWorkflow.resolve("@workflow/nitro");
  const requireFromNitro = createRequire(nitroPath);
  const buildersPath = requireFromNitro.resolve("@workflow/builders");
  return import(pathToFileURL(buildersPath).href);
}

function normalizeSlashes(value) {
  return value.replace(/\\/g, "/");
}

/**
 * Applies the SDK's step-mode transform to application files that contain
 * workflow directives. Step mode is intentionally used for the normal app
 * bundle: workflow exports become start() references with stable workflow IDs
 * and throw if called directly, while the orchestration body stays out of the
 * ordinary Hono runtime bundle.
 */
export function createWorkflowApplicationTransformPlugin({ applySwcTransform, apiRoot, repoRoot }) {
  const workflowSourceRoot = path.join(apiRoot, "src");
  const normalizedSourceRoot = normalizeSlashes(workflowSourceRoot);
  return {
    name: "hoardr-workflow-application-transform",
    setup(build) {
      build.onLoad({ filter: /\.(?:ts|tsx|js|jsx|mts|cts|mjs|cjs)$/ }, async (args) => {
        const normalizedPath = normalizeSlashes(args.path);
        if (!normalizedPath.startsWith(`${normalizedSourceRoot}/`)) return undefined;

        const source = await readFile(args.path, "utf8");
        if (!/["']use (?:workflow|step)["']/.test(source)) return undefined;

        // The production builder and the workflow Vitest transform both use
        // apps/api/src as their working directory. Keep the exact same relative
        // filename here so start(helloScanWorkflow) carries the manifest's ID.
        const relativeFilepath = normalizeSlashes(path.relative(workflowSourceRoot, args.path));
        const transformed = await applySwcTransform(
          relativeFilepath,
          source,
          "step",
          args.path,
          apiRoot,
          repoRoot
        );
        return {
          contents: transformed.code,
          loader: args.path.endsWith(".tsx") || args.path.endsWith(".jsx") ? "jsx" : "js"
        };
      });
    }
  };
}

/**
 * Builds the Workflow SDK's combined queue-consumer bundle. The combined flow
 * function embeds the generated step registrations and workflow VM code, and
 * is the only function that should receive __wkf_workflow_* queue messages.
 */
export async function buildWorkflowRuntime({ apiRoot, repoRoot }) {
  const builders = await loadWorkflowBuilders(apiRoot);
  const { BaseBuilder } = builders;
  const outputDir = path.join(apiRoot, "dist", "workflow");

  class HoardrWorkflowBuilder extends BaseBuilder {
    async getInputFiles() {
      const files = await super.getInputFiles();
      return files.filter((file) => {
        const normalized = normalizeSlashes(file);
        if (normalized.includes("/agent-chat/")) {
          return /\/agent-chat\/(workflow|tools|steps)\.ts$/.test(normalized);
        }
        return !normalized.endsWith(".integration.ts")
          && !normalized.endsWith("/workflow-test-setup.ts")
          && !normalized.endsWith("/routes.ts");
      });
    }

    async build() {
      const inputFiles = await this.getInputFiles();
      if (inputFiles.length === 0) {
        throw new Error("No workflow source files were discovered under apps/api/src/workflows.");
      }

      const tsconfigPath = await this.findTsConfigPath();
      await rm(outputDir, { recursive: true, force: true });
      await mkdir(outputDir, { recursive: true });

      const combined = await this.createCombinedBundle({
        inputFiles,
        stepsOutfile: path.join(outputDir, "__step_registrations.mjs"),
        flowOutfile: path.join(outputDir, "flow.mjs"),
        tsconfigPath,
        format: "esm",
        bundleFinalOutput: true
      });

      await this.createWebhookBundle({
        outfile: path.join(outputDir, "webhook.mjs"),
        bundle: true
      });

      await writeFile(path.join(outputDir, "manifest.json"), `${JSON.stringify(combined.manifest, null, 2)}\n`);
      return {
        outputDir,
        manifest: combined.manifest,
        inputFiles
      };
    }
  }

  const builder = new HoardrWorkflowBuilder({
    buildTarget: "standalone",
    // `workingDir` is also the compiler's workflow-ID base. Use src (not the
    // package root) so @workflow/vitest can scan only source files and never
    // reprocess generated dist bundles, while both builds emit the same IDs.
    dirs: ["workflows", "agent-chat"],
    workingDir: path.join(apiRoot, "src"),
    // Workflow steps may import sibling workspace packages. Keep transform and
    // module-specifier authority at the workspace root while discovery remains
    // narrowly scoped to apps/api/src/workflows.
    projectRoot: repoRoot,
    moduleSpecifierRoot: repoRoot,
    stepsBundlePath: "",
    workflowsBundlePath: "",
    webhookBundlePath: "",
    sourcemap: false,
    discoverWorkflowsInNodeModules: false
  });

  return builder.build();
}

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function assertDeepEqual(actual, expected, label) {
  const actualJson = canonicalJson(actual);
  const expectedJson = canonicalJson(expected);
  if (actualJson !== expectedJson) {
    throw new Error(`${label} mismatch.\nActual:   ${actualJson}\nExpected: ${expectedJson}`);
  }
}

/**
 * Static vercel.json is the input format for queue/v2beta. Vercel derives the
 * v2 consumer name from the function path and rejects an explicit consumer
 * there, unlike the Build Output API `.vc-config.json` excerpt in the Workflow
 * SDK docs. Verify that every statically expressible field remains exactly the
 * SDK trigger returned by getWorkflowQueueTrigger().
 */
export async function assertWorkflowVercelConfig({ apiRoot, getWorkflowQueueTrigger }) {
  const vercelJson = JSON.parse(await readFile(path.join(apiRoot, "vercel.json"), "utf8"));
  const flowConfig = vercelJson.functions?.["api/workflow/v1/flow.js"];
  if (!flowConfig) {
    throw new Error("vercel.json is missing functions['api/workflow/v1/flow.js'].");
  }
  if (flowConfig.maxDuration !== "max") {
    throw new Error("The workflow flow function must use maxDuration: \"max\".");
  }

  const sdkTrigger = getWorkflowQueueTrigger();
  const { consumer: sdkConsumer, ...expectedStaticTrigger } = sdkTrigger;
  if (sdkConsumer !== "default") {
    throw new Error(`Unexpected Workflow SDK queue consumer '${sdkConsumer}'.`);
  }
  const triggers = flowConfig.experimentalTriggers;
  if (!Array.isArray(triggers) || triggers.length !== 1) {
    throw new Error("The workflow flow function must have exactly one experimental queue trigger.");
  }
  assertDeepEqual(triggers[0], expectedStaticTrigger, "workflow queue trigger");

  if (vercelJson.functions?.["api/workflow/v1/step.js"] || existsSync(path.join(apiRoot, "api/workflow/v1/step.js"))) {
    throw new Error("The Workflow SDK step runtime must not be exposed as a separate HTTP route or queue consumer.");
  }

  const outboxTrigger = vercelJson.functions?.["api/queues/outbox.js"]?.experimentalTriggers?.[0];
  if (outboxTrigger?.topic !== "hoardr-outbox-events") {
    throw new Error("The existing hoardr-outbox-events queue trigger was altered or removed.");
  }

  const rewrites = vercelJson.rewrites ?? [];
  for (const [source, destination] of [
    ["/.well-known/workflow/v1/flow", "/api/workflow/v1/flow"],
    ["/.well-known/workflow/v1/webhook/:token", "/api/workflow/v1/webhook/:token"]
  ]) {
    if (!rewrites.some((rewrite) => rewrite.source === source && rewrite.destination === destination)) {
      throw new Error(`vercel.json is missing rewrite ${source} -> ${destination}.`);
    }
  }
}
