# Thonk Adoption Reference — what Hoardr takes from the thonk codebase

**Status:** reference document, compiled 2026-12-05 by scanning `~/Documents/Thonked/thonk`
(Thonk Different — Expo SDK 58 / RN 0.88 app + Firebase functions + Vercel Nitro workflow runtime).
**Reviewed 2026-12-05 against the `workflow`, `expo-data-fetching`, `expo-design-system`, and
`expo-overview`/`eas-hosting` agent skills** — corrections and additions from that review are
marked **[skill-review]** inline. Where a skill and thonk disagree, prefer the skill for
greenfield decisions and thonk for scar-avoidance.
**Purpose:** prior-art inventory for Plan 10 (agent harness wave) and Plan 09 (scan-sift scene).
Every entry lists the exact thonk source file so implementers can read the real code before porting.
Unless a "Diverge" note says otherwise, the default is **adopt the pattern, adapt the plumbing**
(thonk's Firebase/Firestore plumbing becomes Hoardr's Neon/Hono/better-auth plumbing).

Thonk's own AGENTS.md rule applies to us too: *a mechanism chosen by default is a mechanism chosen
blind* — this document is the prior-art answer for Plan 10's WS2/WS3.

---

## 1. Durable workflow runtime (the biggest single adoption)

Thonk runs its agent as a **Vercel Workflow SDK durable workflow** inside a **Nitro + Express**
app deployed as its own Vercel project. This is the direct reference for Plan 10 WS2.

**Source:** `runtime/src/index.ts`, `runtime/nitro.config.ts`, `runtime/package.json`,
`runtime/workflows/conversationRun.ts`

Adopt:

- **Nitro + Express + `workflow/nitro` module** as the runtime shape. Endpoints:
  - `POST /api/chat` — service-token auth; starts the workflow, returns a `UIMessageChunk`
    stream with an `x-workflow-run-id` header.
  - `GET /api/chat/:id/stream?startIndex=N` — resumes the durable stream from chunk N.
    This is the endpoint that makes streams survive deploys, function recycling,
    suspensions, and client reconnects.
  - `POST /api/run/start|cancel|resume` — control plane; cancel is `getRun(runId).cancel()`,
    resume is `resumeHook`/`getHookByToken` for HITL.
- **The client never authenticates directly with the runtime.** An edge function
  (thonk: Firebase callable `createRun`; Hoardr: a Hono route in `apps/api`) authenticates
  the user, creates the run row, and forwards to the runtime with a shared **service token**
  (`runtime/lib/serviceAuth.ts` → `requireServiceTokenExpress`).
- **CORS is wildcard but meaningless as a security boundary** — every POST enforces the
  service token; CORS only gates what browsers may read. Must expose
  `Access-Control-Expose-Headers: x-workflow-run-id` or the web client can't read the run id.
- **`waitUntil` from `@vercel/functions`** wraps the UI-message collector so persistence
  survives the HTTP response on Vercel.
- **Workflow VM transform rules** (from `conversationRun.ts` header — hard constraints):
  - Node built-ins only inside `'use step'` bodies.
  - Side effects only in steps; workflow context orchestrates.
  - Steps receive everything via arguments (pass-by-value) — step functions **cannot close
    over workflow variables** (thonk hit "conversation is not defined" trying).
  - Stream constructors are step-context only — the workflow VM stubs them (ENOTSUP).
- **Build-time patch precedent:** `runtime/nitro.config.ts` patches `@ai-sdk/workflow`'s
  modelCallIterator at rollup time because the gateway's `"interrupted"` finish reason
  hard-failed runs. Lesson: budget for patching the workflow SDK early; pin versions exactly
  and match patches on code content, not module paths.
- **Dependency set** (runtime): `workflow@5.2.3`, `@ai-sdk/workflow@2.0.80`, `ai@^7`,
  `nitro`, `express@5`, `@vercel/functions`, `@workflow/vitest` for tests.

**[skill-review] Version-drift warning — do not copy thonk's exact workflow API calls.**
Thonk pins `workflow@5.2.3` and uses older API shapes (`defineHook`); the current SDK
documents `createHook()` (hooks are now `AsyncIterable` — `for await...of` delivers
multiple events to one hook). The workflow skill is explicit: *your knowledge is outdated,
read the bundled docs in `node_modules/workflow/docs/` for the installed version*
(`foundations/`, `api-reference/`, `worlds/`, `ai/`). When WS2 installs the SDK, the
implementer's first step is globbing `node_modules/workflow/docs/**/*.mdx`, not reading
thonk. Also from the skill, missing from thonk entirely:

- **Prefer step functions for all logic; the workflow function is pure orchestration.**
  Steps have full Node.js access; the workflow VM is a sandbox (no `fetch` unless
  `import { fetch } from "workflow"` + `globalThis.fetch = fetch` — needed for the AI SDK
  in workflow context — no `setTimeout`, no Node modules).
- **Run-size limits change the fan-out shape** (critical for scan ingestion, which thonk's
  chat-shaped workload never teaches): run event logs are capped (`MAX_EVENTS_EXCEEDED`);
  a step records ≥3 events; wide `Promise.all` fan-out is rate-limited per run. **One step
  per scanned item is the shape to avoid — bundle many items into one step** (`processBundled`
  pattern: one step covers BATCH items so event count shrinks as batch grows). Check current
  ceilings at the Vercel workflow-run-limits docs, never from memory. Judge-per-item in the
  sift pipeline must batch.
- **Namespaced streams** — `getWritable({ namespace: "judge:audit" })` creates independent
  streams per channel; consumers read with `run.getReadable({ namespace, startIndex })`.
  Thonk multiplexes everything into one stream. For Hoardr consider: user-facing chat stream
  in the default namespace, judge/audit decision events in a separate namespace — the audit
  trail then doesn't inflate replay cost of the user stream (skill: long-running sessions
  should keep verbose output out of the replayed stream).
- **Error taxonomy**: `FatalError` (permanent, no retry) vs `RetryableError` (transient,
  optional `retryAfter`) vs `Promise.allSettled` for mixed-criticality parallel steps —
  then inspect and escalate critical rejections manually.
- **Serialization**: everything crossing workflow/step boundaries must be serializable —
  pass data, not callbacks; class instances need the `@workflow/serde` protocol (static
  computed-property methods inside the class body, detected by the SWC plugin).
- **A Postgres World exists** (`node_modules/workflow/docs/worlds/postgres.mdx` alongside
  `vercel.mdx` and `local.mdx`). Worth investigating for Hoardr: lane-isolated workflow
  state in the lane's own Neon project would satisfy "every runtime role exists twice"
  more naturally than the Vercel World. Not a recommendation — an evaluation item for WS2.

**Diverge:** Hoardr's runtime lives inside `apps/api` (Hono on Vercel, ADR-1) rather than a
separate Vercel project — but keep the endpoint shapes, the service-token boundary between
"user-facing API" and "workflow runtime" internally, and the durable-stream URL scheme
exactly. Firestore persistence becomes Neon Postgres rows.

---

## 2. WorkflowDurableTransport — the client chat transport (adopt nearly verbatim)

**This is the single most valuable file in the codebase for Plan 10 WS3.**
**Source:** `services/harness-v2/WorkflowDurableTransport.ts` (~1200 lines)

It implements the AI SDK's `ChatTransport` interface with **manual SSE parsing and manual
reconnection** — deliberately bypassing the stock `WorkflowChatTransport.reconnectToStream`,
which had a chunk-counting bug (counted 201 chunks, yielded 20). Architecture:

1. Edge callable creates the run, returns `{ runId, workflowRunId }`.
2. Transport consumes `GET /api/chat/:workflowRunId/stream?startIndex=N` — backed by durable
   storage server-side, survives everything.
3. If the stream ends without a `finish` chunk, reconnect with `startIndex = chunks_received`.

Mechanics to copy exactly:

- **Client-generated UUID run ids** (`expo-crypto` `randomUUID`), so message ids align as
  `${runId}-user` / `${runId}-assistant` with persisted history.
- **Manual SSE parse** (`parseSSEStream`): `response.body.getReader()`, split on `\n\n`,
  concatenate `data: ` lines, skip `[DONE]`, `JSON.parse` each into `UIMessageChunk`.
- **IDLE_TIMEOUT_MS = 12000 reconnect** — critical scar: the durable backend has
  *write-visibility lag on Vercel* (workflow#2767); chunks written after a reader connects
  may never arrive on that open connection (a clarify form stalled for minutes). A fresh GET
  replays the full stored stream and sees everything. While a run is suspended (HITL), the
  client effectively polls every 12s until resume.
- **Held-finish / false-terminal logic**: the stock transform emits `finish` in `flush()`
  when the raw stream ends — on a Vercel timeout mid-workflow that's a *false* terminal.
  Hold the `finish` chunk; only forward it to `useChat` when a reconnection round returns
  only finish-step + finish with no content (the run is truly done). `finish-step` is
  forwarded but never counts as content.
- **Per-round abort controller**: idle timer + outer cancel signal compose per fetch round;
  the outer signal is re-listened each round.
- **MAX_ERRORS = 10 consecutive errors** before giving up.
- **Ownership + generation guards inside the read loop**: every chunk re-checks
  `auth.currentUser.uid === ownership.userId` and the account generation counter — if the
  user signed out or switched accounts mid-stream, throw `StreamAccessError` and die.
  Auth tokens are refreshed *per round* (`getIdToken()`), because a round may run minutes
  after admission (HITL/idle reconnect).
- **401/403/404 = terminal StreamAccessError** (no retry); other failures reconnect.
- **Distributed abort**: the workflow writes a `data-stopped` part to the stream when its
  stop hook fires; the client sets store flags *instantly* from the stream rather than
  waiting for a database echo.
- **TTFT instrumentation** (worth adopting cheaply): `onStreamResponse` splits
  workflowId→first-chunk into SSE-connect vs server-side tail; first-render stamping
  dedupes per message id; "visible content chunk" excludes protocol chunks because replays
  deliver them instantly and would read ~0ms.
- **Run-input snapshot at send time**: the send payload carries per-project toggles
  (fast mode, model choice, backroom) as *snapshots* — never live-read server-side later.

**Diverge:** thonk's answer-identity pinning (`data-answer-meta` hash/skew validation) is
their OpenUI answer-format machinery — Hoardr doesn't need it at this layer. Skip.

---

## 3. Server-side stream pipeline — one canonical reducer path

**Source:** `runtime/lib/streamPipeline.ts`, `runtime/lib/uiChunkTransform.ts`,
`runtime/src/index.ts` (`collectUiMessages`)

Adopt:

- **Fixed transform order:** usageTap → reasoning normalizer → empty-text filter →
  data-aware UI chunk transform → `readUIMessageStream`.
- **The live collector and the durable finalizer replay through the SAME transforms** —
  replay output must be byte-identical to what the live collector produced.
- **Reasoning normalizer** — real scar: the gateway emits a new reasoning item per fragment
  (96 reasoning-start groups per run, ~90 empty). Hold a `reasoning-start` until a delta
  proves content; drop empty fragments entirely.
- **Checkpoint persistence**: the collector reads `readUIMessageStream` snapshots and
  persists UIMessage snapshots every 2s + final into the run row (`uiMessages` JSON).
  The snapshot is idempotent-overwrite, so re-attaching after HITL resume with a full
  replay from index 0 is safe.
- **Re-attachment after resume**: the start endpoint's collector dies when Vercel recycles
  the function during a long HITL suspension — the resume endpoint re-attaches a collector
  reading the durable stored stream from index 0, wrapped in `waitUntil`.
- **Usage tap**: per-step token/cost ledger written as a sidecar while streaming
  (`runtime/lib/usageLedger.ts`) — Hoardr's metered-API business model needs this from day one.
- **Belt-and-suspenders output filtering at persistence time** (strip citation markers etc.
  even if the stream filter missed them) — the persisted snapshot is the last line of defense.

---

## 4. HITL suspension pattern (clarify/approval hooks)

**Source:** `runtime/workflows/conversationRun.ts` (clarify tool), `runtime/src/index.ts`
(`/api/run/resume`)

- HITL is a tool whose `execute` runs in **workflow context** (not a step) and awaits
  `defineHook` — the run suspends with **zero compute** until `/api/run/resume` hits
  `resumeHook`/`getHookByToken`. `HookNotFoundError` handles expired/orphaned hooks.
- Client-side, the 12s idle-reconnect loop doubles as the poll that picks up the resume.
- Hoardr mapping: **human-approved claim** (Plan 10's core invariant) is exactly this
  pattern — the claim workflow suspends on a hook until the human approves in-app.

---

## 5. Workflow decomposition patterns

**Source:** `runtime/workflows/conversationRun.ts` header, `runtime/workflows/perspectives.ts`,
`runtime/workflows/finalizeConversationTurn.ts`, `runtime/workflows/runListenerStep.ts`

- **One `agent.stream`** (`WorkflowAgent` from `@ai-sdk/workflow`); parallel fan-out
  (thonk: perspectives; Hoardr: judge battery / matcher) runs as N parallel `'use step'`
  `generateText` calls whose tool result returns to the agent's ongoing stream.
- **Side-effect steps after fan-out** write artifacts durably (idempotent on replay).
- **Thin workflow variants**: `roomTurn` is a thin separate workflow rather than a branch
  inside `conversationRun` — "do NOT branch conversationRun". For Hoardr: scan ingestion,
  judge, match-notify, and claim should be separate thin workflows sharing lib, not one
  mega-workflow with branches.
- **Finalize as a separate durable workflow** (`finalizeConversationTurn`) — canonical
  commit/ replay settlement is its own durable unit, not tail-end of the streaming workflow.
- **Cost guard by policy, not hope** (`runListenerStep.ts`): cheap reflection steps skip
  inference on social forms/acknowledgements via a free regex fast-path, plus a judged gate
  — with ~10% of skips sampled into "explore" runs for false-skip calibration.
  **This is directly the Hoardr judge-tier pattern** (Tier-1 cheap filter → deeper tiers,
  with calibration sampling). Adopt the two-layer skip + calibration sampling wholesale.

---

## 6. Client three-layer split (transport / hooks / components)

**Source:** `services/harness-v2/`, `hooks/harness-v2/`, `components/harness-v2/`

- `services/harness-v2/` — transport + all side effects (attachments, pending inputs,
  stop, context state, runtime URL resolution). No UI imports.
- `hooks/harness-v2/` — one hook per concern (`useV2Conversation`, `usePendingInputQueue`,
  `useV2Artifacts`…); screens never touch services directly.
- `components/harness-v2/` — pure render layer.
- `runtimeBaseUrl.ts` / `runtimeBaseUrl.web.ts` — platform-variant resolution.
  **[skill-review] CORRECTION — do NOT adopt thonk's `+api.ts` stream proxy.** Thonk proxies
  the stream same-origin on web through an Expo Router API route
  (`app/api/chat/[runId]/stream+api.ts`) to dodge CORS. Hoardr's ADR-1 explicitly forbids
  API routes/server functions in `apps/mobile` — `apps/api` on Vercel is the only backend.
  Hoardr's web client must call `apps/api` directly with proper CORS (thonk's own runtime
  shows wildcard CORS + bearer token is fine — no cookies involved), and the
  `Access-Control-Expose-Headers: x-workflow-run-id` requirement stands. What survives from
  thonk here is only the **scar**: their proxy fell back to PROD when `V2_RUNTIME_URL` was
  unset — a missing env key became a silent prod leak. Lane guards must hard-fail, never
  default. That principle is universal and already in AGENTS.md.

---

## 7. Platform-variant file convention (adopt wholesale — already half-adopted)

**Source:** `docs/PLATFORM_VARIANT_CONVENTION_2026_11_05.md`

- All platform divergence via file extensions: `.web.tsx` / `.native.tsx` / `.ios.tsx` /
  `.android.tsx`. **Never `Platform.OS` branches** — dead branches don't typecheck, and
  wrong-platform code never ships in the bundle (Metro resolves statically).
- ~85%-shared components: one `FooCore.tsx` + thin platform shells with divergence injected
  via slots/props (`RoomPanelCore` pattern).
- `Platform.OS` as a *value* (telemetry fields) is fine; the ban is on branching.
- Applies to everything including services and contexts
  (`attachmentService.web.ts`, `RevenueCat.native.tsx`, `persistPlugin.native.ts`) —
  with a resolution-shim base file that exists only for tsc/eslint.
- Plan 09 already expects this (`.web.tsx` degrade variant for the Skia scene).

---

## 8. Legend State persistence discipline (adopt the discipline, not the engine)

**Source:** `docs/V2/LOCAL_PERSISTENCE_BEST_PRACTICES_2026_10_26.md` (the contract — read it),
`storage/keys.ts`, `storage/persistPlugin.{native,web}.ts`,
`stores/harness-v2/v2Persistence.ts`, `stores/harness-v2/v2Subscriptions.ts`

Adopt wholesale:

- **Centralized key registry** (`storage/keys.ts`): every persisted key classified
  `DEVICE_KEYS` (survive sign-out) vs account-scoped (swept on sign-out); no raw key
  literals at call sites; dynamic key families documented; **include lane identity in
  account namespaces so dev/prod on one origin can't mix caches**.
- **Data-class taxonomy before storage choice**: server-authoritative projections /
  protected user work (never evicted) / account prefs / device prefs / evictable caches.
- **GenerationGuardedPlugin** (`v2Persistence.ts`): because `@legendapp/state@3.0.0-beta.48`
  has no unbind, account teardown bumps a generation counter; stale bindings' writes no-op.
  Store memory is reset *after* the bump so the reset's own mutations are swallowed.
  All subscription callbacks capture the generation and bail when stale.
  (Check current Legend v3 stable first — proper unbind may exist now.)
- **Refcounted subscriptions** (`v2Subscriptions.ts`): N consumers share one Firestore
  listener keyed by a string; only the last release detaches. A single unmount must never
  kill a shared stream.
- **Foreground reattach**: RN's Firestore listeners silently stall after backgrounding —
  reattach on resume, but gate on an actual `background` transition, not `active`
  (iOS fires inactive→active for Control Center swipes).
- **Cache-schema versioning** separate from app version; cache clearing is a targeted sweep
  of rebuildable prefixes — **never whole-store `clear()`** (on web it erases same-origin
  auth keys; thonk's bug wiped the version marker itself and all prefs on every update).
- **Hydration gates**: `when(syncState(node$).isPersistLoaded)` before writes on every
  persisted editable node — thonk's gate covered only the first branch and the other nine
  hydrated ungated.
- **Protected user work persisted**: composer input per project, in-form answers per
  instance, drafts in session-keyed envelopes (`services/harness-v2/draftRecovery.ts`).
  Server-owned edit buffers deliberately stay ephemeral — decide per buffer, explicitly.

Diverge (engine):

- **Do NOT adopt whole-branch KV persistence for the scan/item corpus.** Legend's
  expo-sqlite plugin does synchronous whole-branch `JSON.stringify` per mutation on the JS
  thread (measured: one char changed in a 100-item map → ~1MB serialized). Thonk's R4/R5
  (retention, segmentation, write coalescing) were still open. For Hoardr's row-shaped scan
  history, use per-row relational writes (expo-sqlite relational or PGlite on web) and keep
  Legend for small session/UI branches only.
- Thonk simply **disabled web persistence** — Hoardr's EAS-hosted web lane is first-class,
  so don't copy that cop-out.

---

## 9. LegendList usage rules

**Source:** `components/harness-v2/ConversationView.{ios,android,web}.tsx`

- `KeyboardAwareLegendList` + `useKeyboardScrollToEnd` from `@legendapp/list/keyboard` for
  chat-like surfaces.
- **[skill-review] cross-check with `expo-ui`/`expo-overview`:** for small *settings-style*
  row groups, prefer `@expo/ui` `List` (native grouped rows); it is explicitly **not** a
  virtualized list — for the scan feed and chat history (large datasets) LegendList/FlashList
  remains correct, so thonk's choice survives. Consult `@expo/ui` first for sheets, pickers,
  sliders, toggles, menus rather than reaching for community libraries.
- **Prop stabilization is mandatory**: LegendList is internally memoized; every prop
  (renderItem, keyExtractor, contentContainerStyle, extraData) must be hoisted or
  useCallback'd — during streaming the parent re-renders ~20x/s and unstable props defeat
  the virtualization entirely.
- Stable empty-array constants module-level (`const EMPTY_MESSAGES = []`) — `?? []` inline
  creates a new reference every render and invalidates memos downstream.

---

## 10. Send/interrupt semantics — queue, steer, stop ladder

**Source:** `services/harness-v2/pendingInputs.ts`, `services/harness-v2/stopRun.ts`,
`services/harness-v2/contextState.ts`

- **Durable input queue with three intents**: `followup` (queued behind active turn),
  `steer` (targets the exact active turn — ids captured at submit time, never "whatever is
  active"), `stop-and-send`. Every mutation carries `operationId` + `expectedEditRevision`
  so retries replay the recorded outcome and stale screens can't clobber newer edits.
- **Stop is a fallback ladder, most-durable first**: (1) durable stop op that parks the
  queue and signals the runtime's graceful stop hook — survives device loss; (2) direct
  graceful signal, itself falling back to hard cancel when no hook is reachable; (3) hard
  `cancelRun` as last resort. **Never double-signal**: a rejected durable request means no
  op exists to race the fallback.
- **Send-time hydration budget** (8s): an unhydrated send would go out unversioned and be
  rejected by the server anyway — fail locally instead of a guaranteed-failure round trip.
- **Busy-conflict retry budget** (30s): the canonical commit lags run completion; a
  genuinely busy session surfaces only after the budget.
- Hoardr mapping: scan alerts → recipient reply/claim is lower-frequency than chat, but the
  same ladder applies to the conversational agent and to claim interruption.

---

## 11. Lane machinery (already philosophically adopted — steal the implementations)

Hoardr's lane rules were written in the same spirit; thonk has battle-tested implementations:

**Source:** `scripts/devLane.js`, `scripts/deployTarget.js`, `scripts/deploySmartFunctions.js`,
`dev-lane.json`, `functions/src/harnessRuntime/envProfile.ts` (+ mirrors), `app.config.ts`

- **`dev-lane.json` manifest at repo root**: the dev lane's concrete targets (project ids,
  runtime URL, port) + a `provisioned: true/false` gate. Until provisioned, every lane
  command reports NOT PROVISIONED with exact owner steps — *a partially configured lane
  must never look ready*.
- **Preflight cross-checks**: the lane script reads other sources of truth (envProfile
  mapping) and refuses if they disagree with the manifest. It also hard-fails when a key
  env value mismatches the manifest — because the fallback default was prod (the
  silent-prod-leak scar, §6).
- **Credential-derived env resolution** (`envProfile.ts`): lane is resolved *from the
  credentials actually loaded* (project id → lane mapping), never from a label — matches
  Hoardr's "labels are cross-checks, not authority". Mirrored into multiple deployables
  with a sync check.
- **Positional lane args**: `npm run deploy dev` not `--dev` — npm eats `--` flags.
- **Bundle audit before deploy**: scan the exported bundle for foreign-lane env values;
  fail the deploy if found.
- **`app.config.ts` dynamic config**: lane-switched bundle ids, names, even native config
  files (`GoogleService-Info.dev.plist` vs prod) keyed off env — the Expo analog of Hoardr's
  two-profile lane mapping.
- **Metro heap**: `NODE_OPTIONS=--max-old-space-size=8192` in lane scripts — Metro's default
  ~4GB OOMs on long sessions in a large repo.
- **`EXPO_NO_DOTENV=1` always in lane commands** — implicit dotenv merging is the enemy.

---

## 12. Shared contracts vendoring

**Source:** `runtime/sync-shared.mjs`, `runtime/vendor/harness/`, `shared/harness/`,
`contracts/`

- One canonical copy of shared wire types/prompts/codecs in the app repo; a sync script
  vendors them into the runtime (`runtime/vendor/`) with drift checks. Hoardr already has
  `packages/contracts` in a monorepo (better — no vendoring needed), but adopt the rule:
  **wire protocols are versioned and pinned at both ends**; thonk rejects streams whose
  schema/catalog revisions mismatch the client's pin rather than rendering garbage.

---

## 13. Judge/evaluation craft (for the sift pipeline, not just the chat agent)

**Source:** `runtime/lib/evaluate.ts`, `runtime/lib/jevPolicy.ts`,
`runtime/prompts/jevQuestions.ts`, `runtime/workflows/runListenerStep.ts`,
`runtime/lib/modelCatalog.ts`

- **Structured output the robust way**: `streamText` + `Output` + normalize + Zod — with a
  handwritten normalizer before schema validation because models drift on format.
- **Evaluation batteries as data**: question batteries defined as data
  (`prompts/jevQuestions.ts`) with merge/dedupe policy separate from mechanism.
- **Model catalog as a two-way-synced register** (`lib/modelCatalog.ts`): tiers, cost
  floors, per-family SKUs (incl. `-fast` twins), plan-tier gating — resolved server-side
  from client *snapshots*, never trusting the client.
- **Routing/judging cost floors and consent costs**: cheap-by-policy tiers with explicit
  cost ceilings per step.
- Direct Hoardr resonance: the junk-filter judge is the same shape as thonk's listener —
  cheap inference with a free fast-path skip, calibration sampling of skipped items, and an
  auditable decision doc written per item (`recordEvaluationDoc` / decision docs). **The
  auditability requirement in PRODUCT.md ("auditable judge") maps to thonk's decision-doc
  trail — adopt the write-a-decision-record-per-verdict habit.**

---

## 14. Design/token discipline relevant to Plan 09

**Source:** `styles/theme.ts`, thonk AGENTS.md "Answer-UI hierarchy" section

- Design tokens per-mode resolved *inside* the palette — call sites never branch on dark
  mode (`useIsDark` at call sites is banned).
- Rhythm/spacing as named tokens, not literals.
- One accent color has exactly one semantic meaning (theirs: amber = live-running only,
  never decoration) — matches UI_GUIDELINES.md's "one dominant accent" rule.
- Web lane keeps its own vocabulary fed by CSS vars — don't port native values blindly;
  add a var, don't hardcode.

**[skill-review] design-system skill deltas:**

- **Hoardr already has a declared system (`@hoardr/brand` + UI_GUIDELINES.md) — the skill's
  first rule is "never introduce a second system beside an existing one."** Do not import
  thonk's `styles/theme.ts` structure wholesale; extend Hoardr's brand tokens in their own
  idiom and treat thonk's token *discipline* (per-mode resolution, rhythm maps, accent
  semantics) as the portable part. Root canonical docs win conflicts, per AGENTS.md.
- The skill's preferred palette base is **platform semantic colors** (`Color` from
  `expo-router` via one centralized `Platform.select` in `theme/colors.ts`) — auto-adapting
  backgrounds/labels/separators — with brand colors as a tiny explicit light/dark layer on
  top. This is a *sanctioned centralization* of platform divergence in the token file and
  does not violate the no-`Platform.OS`-branching rule (which targets scattered call-site
  branches — indeed thonk's own remaining violation list includes `theme.ts`). Evaluate
  semantic colors for Hoardr's neutrals; keep brand/verdict accents in the brand package.
- The skill's audit tooling (`references/audit.md` grep checks, the 20 "native-slop" tells)
  is a good PR-review complement to UI_GUIDELINES.md's checklist.

---

## 15. Smaller but real adoptions

- **`apiCallable` mirroring** (`services/apiCallable.ts`): the client fetch layer mirrors
  the backend's error-code vocabulary exactly and rejects with typed errors. And **no silent
  runtime fallback** between transports — "a silent retry would mask failures during the
  soak". Hoardr: mobile→`apps/api` client should encode the API's error vocabulary once.
- **Global error handler** in root layout: swallows-and-logs with recursion guard (the
  default web handler rethrows into itself — infinite recursion floods the console and masks
  the original error).
- **`maxFontSizeMultiplier` cap globally** on RN Text with per-screen override escape hatch.
- **Smart deploy diffing** (`scripts/deploySmartFunctions.js`): hash-diff sources, deploy
  only changed units, `--full` escape hatch, `--plan` dry run. Relevant when `apps/api`
  route count grows.
- **Doc-header comment culture**: every significant file opens with what it is, what plan
  it implements, and what scars shaped it. DEAD(date) markers instead of silent deletion.

**[skill-review] expo-data-fetching additions — gaps thonk can't teach (it uses Firebase
auth + Firestore subscriptions, so these come from the skill, not thonk):**

- **Token storage: `expo-secure-store`, never AsyncStorage** — better-auth session tokens
  on native go in SecureStore; implement single-flight refresh (one `refreshPromise` shared
  across concurrent callers).
- **Prefer `expo/fetch`** over axios for client networking.
- **Every screen designs four states** — loading / error / empty / content — and they
  overlap: refetch errors render *alongside* cached content as a non-blocking inline error;
  empty is a designed state with a next action (directly relevant to the scan feed's
  honest-idle requirement in Plan 09); `ListEmptyComponent` on the list, never a blank.
- **Gate routing on hydration** — the root layout renders splash/nothing until persisted
  auth/onboarding state has loaded, or cold starts flash the wrong screen and misroute deep
  links. (Thonk's `useAppPreload` splash gate is the same idea — convergent validation.)
- **Open decision, don't default-copy thonk:** the skill's default for server-state caching
  is TanStack Query; thonk instead uses Legend State + live subscriptions. Hoardr's scan
  feed/match inbox need a deliberate choice here — Legend for fine-grained local reactivity
  vs React Query for cache semantics vs both in layers. Neither is obviously wrong; make it
  an explicit WS3a decision with the subscriptions-vs-query tradeoff written down.
- `EXPO_PUBLIC_*` vars are inlined at **build time** — reinforces why the lane bundle audit
  (§11) catches real leaks and why lane swapping requires rebundling, not just restarting.
- **Testing**: `@workflow/vitest` for workflow tests (in the runtime's devDeps) — workflows
  are testable units; Plan 10 WS2 should adopt it when installing the SDK.
  **[skill-review] testing detail from the skill:** keep unit tests (no plugin — `"use step"`
  is a no-op without the compiler, so steps test as plain functions) and integration tests
  (`workflow()` plugin) in separate vitest configs; keep `@workflow/vitest` on the same
  major as `workflow`; use `waitForHook`/`waitForSleep` + `resumeHook`/`wakeUp` rather than
  real waiting; **`vi.mock()` never reaches workflow bodies** (they run in a VM) — mock the
  npm leaf or inject dependencies instead.
- **[skill-review] Debugging tooling** thonk never mentions: `npx workflow inspect runs`,
  `npx workflow inspect run <id>` (with `--backend vercel --project <p> --team <t>` for
  deployed lanes), `npx workflow web <id> --url` prints a shareable dashboard deep link,
  `npx workflow cancel <id>`. Add these to the WS2 verification toolbox — "inspect the run"
  beats "guess from logs" for durable execution.

---

## 16. What NOT to adopt (and why)

| Thonk pattern | Why not for Hoardr |
|---|---|
| Firebase/Firestore/RTDB plumbing (`firestoreRest.ts`, callables, rtdbStatus) | Hoardr is Neon Postgres + Hono + better-auth. Port the *patterns* (checkpointing, subscriptions, status signals) onto Postgres + realtime, not the Firebase machinery. |
| Firestore `onSnapshot` as the client realtime substrate | Hoardr has no Firestore; the substrate is server events / polling / SSE from `apps/api`. The *refcounting and reattach discipline* still applies to whatever replaces it. |
| RevenueCat contexts, credits/paywall system | Hoardr's buyer-metering is a different (deferred) billing shape. |
| OpenUI answer-format pinning (`data-answer-meta`, library hashes) | Thonk-specific generative-answer machinery; massive overkill for Hoardr's chat. |
| Expo Router API routes in the app (`+api.ts` stream proxy) | **[skill-review]** Forbidden by Hoardr ADR-1 — `apps/api` is the only backend; web clients call it directly with proper CORS. |
| One-step-per-item fan-out inside a workflow | **[skill-review]** Event-log caps make this the anti-pattern at scan scale — bundle items per step (thonk never teaches this; comes from the workflow skill). |
| Thonk's exact workflow API calls (`defineHook` etc.) | **[skill-review]** Version drift — read `node_modules/workflow/docs/` for the installed SDK version instead of copying call shapes. |
| Whole-branch Legend KV persistence for large corpora | Write-amplification bomb (§8); use relational rows for scan history. |
| `@legendapp/state@3.0.0-beta.48` exactly | Beta-version workarounds (GenerationGuardedPlugin) may be unnecessary on current stable — evaluate before copying the guard verbatim. |
| Web persistence disabled | Hoardr's web lane is first-class. |
| Monorepo-of-one layout (app at root, runtime/ sibling) | Hoardr is already a pnpm monorepo with cleaner boundaries. |
| Firebase smart-deploy + firebase rules machinery | No Firebase. |
| Their web-canvas-size heap workarounds beyond the Metro heap note | Case-by-case. |

---

## 17. Reading order for a Plan-10 implementer

0. **[skill-review] FIRST: install the SDK, then read `node_modules/workflow/docs/**/*.mdx`
   and `node_modules/ai/docs/` for the *installed* versions** — the workflow skill warns that
   model-memory of this SDK is outdated; thonk's pinned versions are already behind current
   API shapes. Thonk is prior art for *architecture and scars*, not for call signatures.
1. `services/harness-v2/WorkflowDurableTransport.ts` — the client transport, start to finish.
2. `runtime/src/index.ts` — the runtime endpoints, collector, resume re-attachment.
3. `runtime/workflows/conversationRun.ts` header + structure — workflow VM rules.
4. `runtime/lib/streamPipeline.ts` — canonical transform order.
5. `docs/V2/LOCAL_PERSISTENCE_BEST_PRACTICES_2026_10_26.md` — the persistence contract.
6. `docs/PLATFORM_VARIANT_CONVENTION_2026_11_05.md` — the file-extension rule.
7. `scripts/devLane.js` + `dev-lane.json` — lane guard implementation.
8. `runtime/workflows/runListenerStep.ts` + `runtime/lib/jevPolicy.ts` — judge craft for the sift.
9. `stores/harness-v2/v2Subscriptions.ts` — refcounted realtime subscriptions.
10. `services/harness-v2/pendingInputs.ts` + `stopRun.ts` — queue/steer/stop semantics.
