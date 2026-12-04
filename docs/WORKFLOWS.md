# Workflow SDK in Hoardr

Wave 3 introduces the Vercel Workflow SDK as the durable execution substrate for long-running, hook-driven agent sessions. This file is the repo-local operating contract; the authoritative SDK reference is the installed package documentation under `apps/api/node_modules/workflow/docs/` (especially `getting-started/hono.mdx`, `foundations/workflows-and-steps.mdx`, `foundations/hooks.mdx`, `foundations/streaming.mdx`, `worlds/vercel.mdx`, and `configuration/runtime-tuning.mdx`). Do not rely on memorized Workflow SDK behavior.

## Code layout and the step boundary

Workflow source lives in `apps/api/src/workflows/`:

- `hello-scan.ts` is the minimal durable workflow proof. Its `"use workflow"` function only orchestrates: progress writes, one read-only scan-stats step, hook suspension, and stream close.
- `hello-scan-steps.ts` contains `"use step"` functions. Steps are the only workflow-adjacent code allowed to touch Node.js, environment variables, databases, domain services, or stream writers.
- `routes.ts` exposes the internal scaffold endpoints mounted at `/v1/workflows` from `apps/api/src/app.ts`.
- `hello-scan.integration.ts` is intentionally not named `*.test.ts`, so the root unit-test config does not pick it up. It runs only under the workflow Vitest config.

The rule is non-negotiable: workflow bodies are deterministic sandboxed orchestration; domain/database/LLM/stream access belongs in steps. In particular, `getWritable()` may be acquired in orchestration only when a durable-agent API requires the object there, but every read/write/close operation is performed in a step.

## Scaffold API

All scaffold routes require the `workflow:hello-scan` scope (`*` internal workers pass). Hook tokens address workflow state but are not authentication.

- `POST /v1/workflows/hello-scan/start` with `{ "subject": "scan" }` starts a run, creates an unguessable `hello-scan:` hook token, and returns `runId`, `hookToken`, and `streamPath`.
- `POST /v1/workflows/hello-scan/resume` with `{ "token", "approved", "note?" }` resumes the waiting hook through `resumeHook()`.
- `GET /v1/workflows/hello-scan/runs/:runId/stream?startIndex=0` returns the durable run stream as NDJSON. `startIndex` supports the SDK's reconnect semantics, including negative relative indexes.

The start route uses `start(..., { experimental_hook })` so the token exists immediately and an early resume cannot race workflow initialization. The integration test also covers the lower-level path where `createHook()` itself commits registration when the workflow suspends.

## Local integration tests

Run exactly:

```bash
cd apps/api && pnpm exec vitest run --config vitest.workflow.config.ts
```

Do not add this to the unit Vitest config. `@workflow/vitest` compiles workflow/step bundles, starts an isolated in-process Local World, and clears workflow data per worker. The config writes generated artifacts under `apps/api/node_modules/.cache/hoardr-workflow-vitest/`, which is gitignored with `node_modules`.

Two non-obvious test-runtime details are deliberate:

1. `process.chdir(apiRoot)` in the config pins the SWC transform's `process.cwd()`-derived workflow IDs to the same `src/...` IDs emitted in the builder manifest.
2. `workflow-test-setup.ts` bridges the exact `minimatch` dependency selected by `@vercel/queue` into the isolated artifact root. Without that bridge, native ESM imports left in the generated bundle can climb out of the repo and resolve an unrelated legacy copy from a developer-machine parent `node_modules`.

The scan-stats step accepts a test-only in-process fixture when `NODE_ENV=test`; production reads fail closed if `DATABASE_URL` is absent or a placeholder. The production path intentionally uses the narrow read-only `scanStats` projection with a one-query SQL client instead of dragging the entire API composition root into the workflow step bundle. This is scaffolding, not a new write path: all writes still go through `apps/api` domain services.

## Deployment wiring required before hosted proof

The current API deployment is a custom esbuild/Vercel-functions shape, not the Nitro shape in the SDK's Hono guide. The application routes are wired, but plain esbuild output is not a complete Workflow deployment. Before the orchestrator can prove hosted execution, the API build/deploy path must compile `"use workflow"` and `"use step"` and emit the Workflow SDK's Vercel queue-consumer flow function (plus webhook function when webhooks are introduced), equivalent to what `workflow/nitro` or the Vercel Build Output builder emits. Do not claim hosted workflow verification from the scaffold routes alone.

Required Vercel project settings/environment for each API lane project (`hoardr-api-dev` now, `hoardr-api-prod` when created):

1. Enable **Access to System Environment Variables** in the Vercel project settings and redeploy. The SDK recognizes deployments through `VERCEL_DEPLOYMENT_ID`; without it the runtime falls back to the filesystem Local World and fails on Vercel's read-only filesystem.
2. Set `WORKFLOW_VM=quickjs` in the project environment variables and redeploy. The QuickJS engine snapshots long-running hook/session workflows, keeps replay cost roughly flat, and exempts eligible runs from the default per-run event cap. Only runs started after the change use it.
3. Do **not** set `WORKFLOW_VERCEL_*` external-client variables on deployed projects. Inside a deployment the platform injects project/deployment-scoped OIDC credentials; the SDK deliberately ignores those external overrides there and warns if they appear.

## Lane isolation answer

The lane-isolation claim is supported, with precise boundaries:

- The bundled Vercel World docs state that Vercel automatically provisions storage/queuing and isolates data per environment.
- Inside a deployment, the World uses platform-injected OIDC plus `VERCEL_DEPLOYMENT_ID`; the platform also provides `VERCEL_PROJECT_ID`, which the implementation uses for project-scoped encryption-key derivation. External clients must explicitly provide project/team/environment credentials, proving that project/environment identity is the tenancy boundary rather than a global singleton.
- The docs explicitly state that a deployment refuses queue work created for a different environment. A mismatched external client creates a run that remains pending rather than crossing over.

Because Hoardr uses separate Vercel projects (`hoardr-api-dev` versus future `hoardr-api-prod`) and separate project credentials, Workflow run state falls inside the existing lane project split. Caveat: hook token lookup metadata is currently centralized in `iad1` by the Vercel World, but access remains through the project/environment-scoped World; this is shared control-plane placement, not shared lane data. Never treat workflow state as transferable between lanes and never target prod from PR CI.
