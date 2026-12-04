# Agent chat orchestration integration notes

This directory is intentionally self-contained for Wave 3 ownership. The API composition root is not edited here.

## Required route mount

In `apps/api/src/app.ts`, after the existing workflow scaffold mount, the orchestrator needs exactly:

```ts
app.route("/v1/agent/chat", createAgentChatRoutes());
```

with:

```ts
import { createAgentChatRoutes } from "./agent-chat/routes.js";
```

This exposes `POST /v1/agent/chat/stream` because the owned module defines `/stream`.

## Required workflow-builder discovery adjustment

`apps/api/scripts/workflow-build.mjs` currently constructs the production builder with `dirs: ["workflows"]`. That scan does not include `apps/api/src/agent-chat/workflow.ts`, so the Hono bundle would contain a `start()` reference whose workflow is missing from the workflow-runtime manifest.

The smallest production-safe integration is a discovery shim inside the workflow-owned directory, for example `apps/api/src/workflows/agent-chat.ts`:

```ts
export { agentChatWorkflow } from "../agent-chat/workflow.js";
```

The shim must be added by the orchestrator/workflow owner; it is deliberately not created here because `apps/api/src/workflows/**` is outside this subagent's write ownership. An equivalent alternative is changing builder discovery/filters to include `agent-chat/workflow.ts` while excluding `*.test.ts`, but do **not** blindly add all of `agent-chat/**` without excluding tests.

The workflow IDs are pinned to `apps/api/src` as the working directory. Do not change that base or the IDs will diverge between the application transform, workflow-runtime manifest, and workflow-vitest artifact.

## Runtime configuration

- Model: `AGENT_CHAT_MODEL`, falling back to `JUDGE_MODEL`, then `DEFAULT_JUDGE_MODEL` (`google/gemini-2.5-flash-lite`). The model remains a plain AI Gateway `provider/model` string; no provider instance is constructed here.
- Gateway fail-closed check: `AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN` must be present and not a placeholder.
- Hook token secret: `AGENT_CHAT_HOOK_SECRET`, falling back to `BETTER_AUTH_SECRET`. Tokens are deterministic HMAC capabilities derived from the internal thread id; they are not the client-visible thread id. Rotating the secret deliberately strands in-flight runs while persisted application history remains in `agent_threads`/`agent_messages`.
- Workflow runtime: the Wave 3 workflow integration must use `WORKFLOW_VM=quickjs` for long-running hook-driven sessions, as documented by the workflow owner.
- Auth: this route requires the `x-hoardr-session-token` credential to resolve as a human `better_auth_session` principal. OAuth bearer tokens, API keys, internal worker credentials, and missing principals fail closed.

## Stream and cost measurement hook

The workflow writes internal `data-agent-chat-event` control chunks into the durable run stream. `turn-complete` carries `{ inputTokens, outputTokens, totalTokens, costMicros, model }`; `costMicros` uses the judge's approximate static `estimateCostMicros` table and is observational, never billing-grade.

The route adapter deliberately drops token/cost data before the mobile SSE contract. Measure onboarding cost from workflow-run stream events / workflow observability, or consume the same control chunk in a future internal read model. Do not add cost data to the mobile contract without a product decision.

## Boundaries deliberately enforced here

- No claim, payment, exchange, notification, geocoding, memory-framework, or multi-agent capability exists in the tool surface.
- User text is wrapped as untrusted data before entering model context.
- Structured wants are the only persistent agent memory; taste changes must go through demand domain tools.
- Hook metadata is checked for `agentChat: true`, exact `userId`, exact `threadId`, and `surface: "mobile_chat"` before hook resumption.
- Client message retries reuse stable application message ids, while every server-side execution attempt has a fresh internal attempt id so stale chunks in the flat durable stream cannot terminate a retry.
