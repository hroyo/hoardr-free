# Agent chat orchestration

This module is the first-party conversational agent runtime. It is live in the dev lane as part of Wave 3 and is intentionally a client of the same want/match substrate exposed to external MCP agents.

## Mounted API surface

`apps/api/src/app.ts` mounts:

```ts
app.route("/v1/agent/chat", createAgentChatRoutes());
```

The only client endpoint is `POST /v1/agent/chat/stream`. It requires:

- `accept` containing `text/event-stream`
- JSON body `{ threadId?, clientMessageId, message, context: { surface: "mobile_chat" } }`
- `x-hoardr-session-token` resolving to a human Better Auth session principal
- `idempotency-key` exactly equal to `clientMessageId`

OAuth bearer tokens, API keys, internal-worker credentials, and missing principals fail closed. The response is the narrow mobile SSE contract: `thread`, `status`, `text_delta`, `match`, `done`, or `error`. Internal token/cost control chunks are deliberately stripped before the client boundary.

## Durable execution model

- One durable `agentChatWorkflow` run per conversation thread.
- User follow-up turns arrive through Workflow hooks (`createHook`/`resumeHook`).
- Hook tokens are deterministic HMAC capabilities derived from the internal thread id. They are not the client-visible thread id.
- Application history lives in `agent_threads` and `agent_messages`; model/context history lives inside the durable Workflow run.
- Every client message has stable application message ids for idempotent retry, while every execution attempt has a fresh server-generated attempt id so stale chunks in the flat durable stream cannot terminate a retry.
- The workflow stream carries internal `data-agent-chat-event` control chunks for turn boundaries, match cards, and usage. The SSE adapter only maps chunks for the requested attempt.

## Workflow-builder integration

`apps/api/scripts/workflow-build.mjs` discovers both `src/workflows` and `src/agent-chat`. For this directory, only these production inputs are included:

- `workflow.ts` — sandboxed durable orchestration
- `tools.ts` — step-backed domain tools
- `steps.ts` — steps that touch Node.js, databases, domain services, or stream writers

Tests, routes, store fixtures, and adapters are excluded from the workflow runtime bundle. The workflow IDs are pinned to `apps/api/src` as the working directory; do not change that base or application transform IDs, workflow-runtime manifest IDs, and workflow-vitest IDs will diverge.

## Runtime configuration

- `AGENT_CHAT_MODEL` → `google/gemini-2.5-flash` for the `mobile_chat` surface; `AGENT_PROJECT_INTAKE_MODEL` → `google/gemini-2.5-flash` for `mobile_project_intake`. Both resolve through `MODEL_ROLES` (`packages/core/src/models.ts`); the model remains a plain AI Gateway `provider/model` string — never construct direct provider instances here.
- `AGENT_CHAT_HOOK_SECRET` is required and must be independent of `BETTER_AUTH_SECRET`. Missing configuration returns 503 before workflow admission. Rotating it deliberately strands in-flight runs while persisted application history remains in Postgres.
- `AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN` must be present and not a placeholder. Missing gateway configuration returns 503 before workflow admission.
- `WORKFLOW_VM=quickjs` is required for the long-running hook-driven sessions in hosted lanes, as documented in `docs/WORKFLOWS.md`.

## Failure contract

- Gateway/model/timeout/abort errors map to: "The agent model is temporarily unavailable. Your message is saved; try again in a moment."
- Other runtime errors map to: "The agent hit a temporary error. Your message is saved; try again in a moment."
- Early stream termination, idle timeout, and workflow errors all become retryable terminal SSE `error` frames. The user message remains persisted; internal error details are logged but not leaked to the client.

## Capability boundary

The workflow tools intentionally mirror the seven MCP tools exactly:

```text
search_free_stuff
get_scan_stats
declare_want
list_wants
update_want
withdraw_want
check_matches
```

No claim, payment, exchange, notification, geocoding, hidden-memory, metering, billing, or multi-agent capability exists in this surface. User text is wrapped as untrusted data before entering model context. Structured wants are the only persistent agent memory; taste changes must go through demand-domain tools.

`apps/api/src/agent-chat/workflow.test.ts` locks the tool-name parity against `MCP_TOOL_REQUIRED_SCOPES`, so adding a first-party-only domain mutation without updating MCP/test documentation fails in unit tests.

## Cost measurement

`turn-complete` control chunks carry `{ inputTokens, outputTokens, totalTokens, costMicros, model }`. `costMicros` uses the judge's approximate static `estimateCostMicros` table and is observational, never billing-grade. Measure onboarding cost from workflow-run streams or workflow observability. Do not expose cost data in the mobile contract without a product decision.

## Live verification evidence

Wave 3 live proof in dev showed:

- a conversation surviving an API redeploy mid-thread;
- an interview-declared want persisted in Postgres;
- a follow-up turn returning three canonical match cards/listing URLs;
- two user plus two assistant messages persisted for the thread;
- approximate successful onboarding cost of 8,045 tokens / 1,246 costMicros.

Use `scripts/lane/prove-agent-chat.mjs` for the lane-guarded repeatable proof. Browser surface proof lives in `scripts/lane/prove-wave3-browser.mjs`.
