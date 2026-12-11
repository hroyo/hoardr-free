# Workflow SDK in Hoardr

Wave 3 introduced the Vercel Workflow SDK as the durable execution substrate for long-running, hook-driven agent sessions. Hosted dev execution is now live and verified: a durable in-app agent conversation survived an API redeploy mid-thread. This file is the repo-local operating contract; the authoritative SDK reference is the installed package documentation under `apps/api/node_modules/workflow/docs/` (especially `getting-started/hono.mdx`, `foundations/workflows-and-steps.mdx`, `foundations/hooks.mdx`, `foundations/streaming.mdx`, `worlds/vercel.mdx`, `how-it-works/framework-integrations.mdx`, and `configuration/runtime-tuning.mdx`). Do not rely on memorized Workflow SDK behavior.

## Code layout and the step boundary

Workflow source lives in two deliberately separate places:

- `apps/api/src/workflows/hello-scan.ts` is the minimal durable workflow proof. Its `"use workflow"` function only orchestrates: progress writes, one read-only scan-stats step, hook suspension, and stream close.
- `apps/api/src/workflows/hello-scan-steps.ts` contains `"use step"` functions. Steps are the only workflow-adjacent code allowed to touch Node.js, environment variables, databases, domain services, or stream writers.
- `apps/api/src/workflows/routes.ts` exposes the internal scaffold endpoints mounted at `/v1/workflows` from `apps/api/src/app.ts`.
- `apps/api/src/workflows/hello-scan.integration.ts` is intentionally not named `*.test.ts`, so the root unit-test config does not pick it up. It runs only under the workflow Vitest config.
- `apps/api/src/agent-chat/workflow.ts` is the production durable conversational-agent workflow. Its step-backed tools live in `agent-chat/tools.ts`; database/stream side effects live in `agent-chat/steps.ts`. The module contract is documented in `apps/api/src/agent-chat/README.md`.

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

1. `process.chdir(srcRoot)` and `workflow({ cwd: srcRoot })` in `apps/api/vitest.workflow.config.ts` pin the SWC transform's `process.cwd()`-derived workflow IDs to the same `workflows/...` IDs emitted by the production builder manifest. Just as importantly, the test builder's recursive scan then sees only source files. If it scans `apps/api` after a production build, it also scans `dist/*.js`; those generated bundles contain SDK-internal `"use step"`/`"use workflow"` strings and are not valid re-transformable source inputs.
2. `workflow-test-setup.ts` bridges the exact `minimatch` dependency selected by `@vercel/queue` into the isolated artifact root. Without that bridge, native ESM imports left in the generated bundle can climb out of the repo and resolve an unrelated legacy copy from a developer-machine parent `node_modules`.

The scan-stats step accepts a test-only in-process fixture when `NODE_ENV=test`; production reads fail closed if `DATABASE_URL` is absent or a placeholder. The production path intentionally uses the narrow read-only `scanStats` projection with a one-query SQL client instead of dragging the entire API composition root into the workflow step bundle. This is scaffolding, not a new write path: all writes still go through `apps/api` domain services.

## Deployment build and Vercel wiring

The API deployment is a custom esbuild/Vercel-functions shape, not the Nitro shape in the SDK's Hono guide. The workflow deployment wiring is therefore explicit in `apps/api/scripts/build.mjs` and `apps/api/scripts/workflow-build.mjs`:

1. **Application bundle transform.** esbuild uses the Workflow SDK's step-mode SWC transform for API source files containing workflow directives. The current proof in `dist/index.js` is exactly the behavior described in `how-it-works/code-transform.mdx`: `helloScanWorkflow` is a direct-call throw stub with `workflowId = "workflow//./workflows/hello-scan//helloScanWorkflow"`; the three step IDs do not appear in the ordinary app bundle. The route can pass the function object to `start()`, but cannot accidentally execute orchestration inline.
2. **Combined runtime bundle.** `buildWorkflowRuntime()` uses `BaseBuilder.createCombinedBundle()` rather than independent step/workflow bundles. Discovery covers `src/workflows` and `src/agent-chat`; production inputs are the hello-scan workflow/steps plus `agent-chat/workflow.ts`, `agent-chat/tools.ts`, and `agent-chat/steps.ts` (tests, routes, adapters, store fixtures, and setup files are excluded). It emits `apps/api/dist/workflow/flow.mjs`, `webhook.mjs`, `__step_registrations.mjs`, and `manifest.json`. `flow.mjs` is the sole queue consumer and embeds the step registrations; `__step_registrations.mjs` is never an HTTP route.
3. **Vercel function shims.** `apps/api/api/workflow/v1/flow.js` re-exports `GET/HEAD/OPTIONS/POST` from `dist/workflow/flow.mjs`; `apps/api/api/workflow/v1/webhook/[token].js` re-exports all webhook methods from `dist/workflow/webhook.mjs`. Vercel file tracing carries the generated files into those functions in the same way the existing API entry carries `dist/index.js`.
4. **Static config assertion.** Every API build calls `assertWorkflowVercelConfig()`. It compares the static trigger fields with `getWorkflowQueueTrigger()`, requires `maxDuration: "max"`, requires the well-known rewrites, and fails if the existing `hoardr-outbox-events` consumer is altered. There is deliberately no step HTTP route or step queue trigger.

`apps/api/vercel.json` now contains the workflow trigger beside the untouched outbox trigger:

```json
"api/workflow/v1/flow.js": {
  "maxDuration": "max",
  "experimentalTriggers": [
    {
      "type": "queue/v2beta",
      "topic": "__wkf_workflow_*",
      "retryAfterSeconds": 5,
      "initialDelaySeconds": 0
    }
  ]
}
```

The rewrites map the SDK's canonical well-known paths onto the physical functions:

```text
/.well-known/workflow/v1/flow           -> /api/workflow/v1/flow
/.well-known/workflow/v1/webhook/:token -> /api/workflow/v1/webhook/:token
```

Do not weaken the trust boundary based on the flow rewrite. The bundled Vercel World security docs (`worlds/vercel.mdx` lines 584-613) state that queue-triggered workflow handler functions are not public execution endpoints; only queue deliveries may execute them. The webhook function is public by design because external providers call it, but its unguessable token is only an addressing capability and `resumeWebhook()` rejects non-webhook hooks.

### Why the static trigger has no `consumer` field

`how-it-works/framework-integrations.mdx` lines 207-238 are the integration contract: configure the combined flow function as the sole queue consumer with `maxDuration: "max"` and the trigger returned by `getWorkflowQueueTrigger()`, and do not set `maxConcurrency`. The doc's `.vc-config.json` excerpt includes `consumer: "default"` because that is the Build Output API representation.

Hoardr uses static `vercel.json`, where `queue/v2beta` forbids an explicit `consumer` (`additionalProperties: false` in the Vercel schema) and derives the consumer group from the function pattern. The Workflow SDK explicitly documents this in `api-reference/workflow-runtime/world/queue.mdx` lines 102-107. For this function the derived group is:

```text
api_Sworkflow_Sv1_Sflow_Djs
```

`assertWorkflowVercelConfig()` therefore verifies that the SDK still returns consumer `default`, strips that Build Output-only field, and compares every statically expressible field exactly. Normal workflow orchestration and step messages do not use `experimental_hold`; if future low-level queue code explicitly holds a message for this statically configured function, it must pass `vercelTriggerConsumerGroup("api/workflow/v1/flow.js")` as the hold consumer group rather than assuming `default`.

### Initial scaffold artifact proof snapshot

The wiring was locally build-verified on 2026-12-04 with `workflow@5.8.0`. Exact artifact facts from that proof:

```text
dist/index.js                                10,854,800 bytes
dist/queue-outbox.js                          6,443,799 bytes
dist/workflow/flow.mjs                       12,804,779 bytes
dist/workflow/webhook.mjs                     5,000,842 bytes
dist/workflow/__step_registrations.mjs        4,855,545 bytes
dist/workflow/manifest.json                       1,870 bytes
```

Manifest IDs:

```text
workflow//./workflows/hello-scan//helloScanWorkflow
step//./workflows/hello-scan-steps//writeHelloScanProgress
step//./workflows/hello-scan-steps//readHelloScanStats
step//./workflows/hello-scan-steps//closeHelloScanProgress
```

The embedded-ID inspection was:

```text
dist/workflow/flow.mjs: workflow ID x2; each step ID x2
dist/workflow/__step_registrations.mjs: each step ID x1
dist/index.js: workflow ID x1; each step ID x0; direct-call throw stub x1
```

The dynamic import/health smoke was:

```text
flow exports GET,HEAD,OPTIONS,POST
webhook exports DELETE,GET,HEAD,OPTIONS,PATCH,POST,PUT
POST /.well-known/workflow/v1/flow?__health -> 200
{"healthy":true,"endpoint":"/.well-known/workflow/v1/flow","specVersion":8,"workflowCoreVersion":"5.8.0","nodeVersion":"24.3.0"}
```

Treat those byte counts and the Node version as a dated proof snapshot, not immutable constraints. The durable constraints are the artifact names, IDs, exports, trigger shape, absent step route/trigger, green build, green typecheck, and green workflow integration tests.

## Hosted deployment status and prerequisites

Hosted dev workflow execution has been proven through the lane pipeline. The durable-agent money shot used one conversation thread across an API redeploy: the first turn started before deployment revision `3e022946faa4` went live, the follow-up resumed the same durable run afterward, three canonical match cards were emitted, and application history persisted two user plus two assistant messages. The successful run evidence included workflow run `wrun_41M91P9MWA0GM1VV8J0NQ7YC79` and encrypted user stream `strm_41M91P9MWA0GM1VV8J0NQ7YC79_user`.

Required Vercel project settings/environment for each API lane project (`hoardr-api-dev` now, `hoardr-api-prod` when created):

1. Enable **Access to System Environment Variables** in the Vercel project settings and redeploy. The SDK recognizes deployments through `VERCEL_DEPLOYMENT_ID`; without it the runtime falls back to the filesystem Local World and fails on Vercel's read-only filesystem.
2. Set `WORKFLOW_VM=quickjs` in the project environment variables and redeploy. The QuickJS engine snapshots long-running hook/session workflows, keeps replay cost roughly flat, and exempts eligible runs from the default per-run event cap. Only runs started after the change use it. Dev has this configured.
3. Set the agent-chat runtime variables when the lane uses conversational agent chat: independent `AGENT_CHAT_HOOK_SECRET`, explicit `AGENT_CHAT_MODEL`/`AGENT_PROJECT_INTAKE_MODEL` as desired (per-surface overrides; pinned defaults live in `MODEL_ROLES`), and `AI_GATEWAY_API_KEY` or deployment OIDC coverage. Missing gateway or hook-secret configuration fails closed before workflow admission.
4. Do **not** set `WORKFLOW_VERCEL_*` external-client variables on deployed projects. Inside a deployment the platform injects project/deployment-scoped OIDC credentials; the SDK deliberately ignores those external overrides there and warns if they appear.
5. Verify the deployment-specific URL before any alias. A local `?__health` response is not a hosted queue proof; use the lane-guarded agent/chat or hello-scan proof that exercises start, hook resumption, stream events, and completion.

## Lane isolation answer

The lane-isolation claim is supported, with precise boundaries:

- The bundled Vercel World docs state that Vercel automatically provisions storage/queuing and isolates data per environment.
- Inside a deployment, the World uses platform-injected OIDC plus `VERCEL_DEPLOYMENT_ID`; the platform also provides `VERCEL_PROJECT_ID`, which the implementation uses for project-scoped encryption-key derivation. External clients must explicitly provide project/team/environment credentials, proving that project/environment identity is the tenancy boundary rather than a global singleton.
- The docs explicitly state that a deployment refuses queue work created for a different environment. A mismatched external client creates a run that remains pending rather than crossing over.

Because Hoardr uses separate Vercel projects (`hoardr-api-dev` versus future `hoardr-api-prod`) and separate project credentials, Workflow run state falls inside the existing lane project split. Caveat: hook token lookup metadata is currently centralized in `iad1` by the Vercel World, but access remains through the project/environment-scoped World; this is shared control-plane placement, not shared lane data. Never treat workflow state as transferable between lanes and never target prod from PR CI.
