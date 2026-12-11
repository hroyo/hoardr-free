# project_GUI.md — Generative UI for Hoardr (OpenUI Lang)

**Status: landed on dev lane** (`api.dev.hoardr.free`, revisions `e0c0a96` + `d1ec362`). Working spec for the OpenUI-powered chat surface — read this before touching the agent's reply rendering, the chat contract's `surface` field, or the component catalog.

## What this is

The agent's replies are **openui-lang programs**, not markdown. The model composes a small declarative UI (`root = Answer([Prose("…"), ProjectBlueprint(…)])`); the phone parses the stream incrementally and mounts real React Native components from a Hoardr-owned catalog. The first surface using this is **project intake** — the human and the agent co-design a project (name, ground rules, checklist of standing wants), the agent proposes it as an interactive `ProjectBlueprint` card, and the human's tap on "Start hunting" is the only write.

Design lineage:

- **Cookbook reference:** https://www.openui.com/cookbooks/booking-assistant — prefilled adaptive form proposed by the model, human edits + confirms. Their trivago-MCP-wrapping function tool maps to our existing `agent-chat/tools.ts` layer (already mirrored to the MCP registry, parity enforced by `workflow.test.ts`), so no extra MCP hop.
- **Skill:** `.agents/skills/openui/` (installed via `npx skills add thesysdev/skills`, upstream `thesysdev/skills`). Key references inside it: `references/existing-app.md`, `references/component-library.md`, `references/direct-provider.md`, `references/openui-lang.md`.
- **Reference implementation:** `/Users/IMOTHEP-BUREAU/Documents/Thonked/thonk` — thonk's `chat-v1` catalog is the read-only predecessor pattern (programs as content-addressed data, tools return ids the program binds).

## Architecture

```
user text ──► POST /v1/agent/chat/stream { context.surface: "mobile_project_intake" }
              │
              ▼  agentChatWorkflow (Workflow SDK, durable run per thread)
        WorkflowAgent + surface-selected instructions
              │  instructions = projectIntakeInstructions
              │  = generateSystemPrompt({ library: hoardrChatSpec, preamble, examples, rules })
              ▼
        model emits openui-lang program text ──► SSE text_delta chunks
              │
              ▼  apps/mobile hoardr.tsx
        looksLikeProgram(content) ? <Renderer response={program} library={hoardrChatLibrary}
                                            isStreaming onAction={handleAction}/> : <Text/>
              │
              ▼  leaf component owns interaction (local state, no writes in the stream)
        ProjectBlueprint card: edit title, check/remove items, radius chips, tier chips
              │
              ▼  "Start hunting" → triggerAction → onAction({ type: "CreateProject", params })
        createProject(params) ──► POST /v1/demand/projects ──► router.replace /project/[id]
```

### The authority rule (non-negotiable)

**The model proposes; the human confirms; REST writes.** The stream never mutates domain state. `CreateProject` params arrive from the card's *edited* state, and `POST /v1/demand/projects` stays the idempotent authority — same split as `draft-listing-from-photos` → create in `give.tsx`. On the intake surface the agent is instructed **not** to call `create_project` itself; the card is the proposal, the tap is the write.

### Surface plumbing

- `context.surface` in `apps/api/src/agent-chat/contract.ts` is `z.enum(agentChatSurfaces)` = `["mobile_chat", "mobile_project_intake"]`. `mobile_chat` keeps `agentChatInstructions` (plain-text Hoardr); `mobile_project_intake` selects `projectIntakeInstructions`.
- `apps/api/src/agent-chat/workflow.ts` picks instructions per `input.surface`; `routes.ts` hook-ownership check accepts both surfaces.
- Thread kind stays `"project"` — intake threads resume like any other project thread.
- Mobile sends the surface in `hoardr.tsx` from `?surface=project_intake`. Entry points: `projects.tsx` "New project" + template chips (chips pass `?prefill=`), `/project/new`'s "describe it in chat" link. `/project/new` remains the manual form fallback — same artifact, no chat.

## The catalog — two files, kept in sync by hand

| File | Role |
|---|---|
| `apps/mobile/src/lib/openui/library.tsx` | Real components: `defineComponent` with zod props **and** RN renderers. `createLibrary` → `hoardrChatLibrary` consumed by `<Renderer>`. |
| `apps/api/src/agent-chat/openui-catalog.ts` | Spec mirror: identical `defineComponent` calls with `component: null`, `createLibrary(...).toSpec()` fed to `generateSystemPrompt` → `projectIntakeInstructions`. |

**Any catalog change requires editing both files.** Component names, prop names/types/order, and descriptions must match — the prompt's signatures come from the spec, the render tree comes from the library.

Current components:

| Component | Signature (positional order) | Purpose |
|---|---|---|
| `Answer` (root) | `children` | Root of every reply; composes the leaves |
| `Prose` | `text` | One or two short sentences of body text |
| `Callout` | `kind` (`note`/`tip`/`question`/`caution`), `text` | Highlighted aside; `question` = the single allowed follow-up |
| `Checklist` | `eyebrow?`, `items[{label, detail?}]` | Non-interactive labeled rows |
| `ProjectBlueprint` | `title`, `brief?`, `items[{query, note?, selected}]`, `areaLabel?`, `radiusKm?`, `strictnessTier?` (`chill`/`picky`/`full_raccoon`), `exclusions?` | Interactive proposal card; owns local edit state; fires `CreateProject` with edited `CreateProjectInput` |

`CreateProject` is fired via `useTriggerAction` → `onAction({ type: "CreateProject", params })` → `handleAction` in hoardr.tsx → `createProject()` (params map onto `CreateProjectInputSchema`: `constraintsJson.exclusions` carries removed/declared exclusions). Built-in `continue_conversation` events post `humanFriendlyMessage` back as the user's next turn.

## Hard-won gotchas

- **openui-lang args are positional**, in signature order: `ProjectBlueprint(title, brief, items, areaLabel, radiusKm, strictnessTier)`. There is no `name=value` call syntax and no `{ name: value }` prop object — both silently redact the component at render (errors surface only in `result.meta.errors`). Object literals are only for items *inside* a list prop. The prompt example must show positional form — the model copies it verbatim.
- **`createParser` takes `library.toJSONSchema()`**, not the library. Passing the Library object returns a parser that reports zero errors while validating nothing — the original false-positive in verification.
- **Version pin:** `@openuidev/react-lang@1.2.0` + `@openuidev/lang-core@^1.2.1` (mobile), `~1.2.0` (api). Deliberately on the 1.2 line; `react-lang` 1.2.0 depends on `lang-core ^1.2.0`, and 1.3.0 was days old at install. Bump deliberately, not via ranges.
- **Mobile request type:** `src/lib/chat-contract.ts` `surface` is `"mobile_chat" | "mobile_project_intake"` — keep in sync with the API enum.
- **Streaming:** `text_delta` accumulates the program; `isStreaming` disables card interactions until `done`. Partial programs render progressively (parser closes open brackets/strings).
- **Legacy/plain-text history rows** fall back to `<Text>` via `looksLikeProgram` (`/^\s*[A-Za-z_$][\w$]*\s*=/`) — plain prose never starts with an assignment.

## Intake semantics (the product logic in the prompt)

- At most **one** compact follow-up (`Callout` kind `question`) for missing material constraints: deadline, recipient, what they already have, size limits.
- Then one `ProjectBlueprint`: 3–8 concrete search queries, all `selected: true`; area/radius/tier prefilled when known; `exclusions` when stated ("no IKEA flatpack").
- **Occasion prompts** (birthday, wedding, holiday) produce *candidate* items — checklist items are ORs with a deadline, not ANDs; the `brief` says so. Chapter prompts (moving, baby, workshop) are ANDs.
- Keep `Prose` to one or two sentences; the card carries the detail.

Known open product questions (not yet in schema): `completionMode` (AND vs OR) on `ProjectConstraintsSchema`, auto-pause at `targetDate`, per-item mandate overrides in blueprints.

## Verified

- Typecheck (`npx @expo/agent-cli typecheck`, `tsc --noEmit`), eslint, and all 23 `apps/api/src/agent-chat` tests — green.
- Live on hosted dev: sign-up → two-turn intake → streamed program parses with **zero errors** into the full `ProjectBlueprint` element tree.
- Caveat: RN leaf rendering verified at the parse-tree level, not visually on-device.

## Roadmap / extension points

- **More leaves:** keeper cards (`KeeperCard`), want artifacts, taste pills, draft-listing cards — each is a catalog line + one mobile leaf component. The typed `match` SSE event can later migrate into the catalog.
- **More surfaces:** Give intake, project-workspace chat (`?kind=project&bundleId=`), occasion projects with `targetDate`.
- **Program persistence:** replies already persist as text in `agent_messages`; history replays the program through the same Renderer — no extra work needed.
- **`project_blueprint`/`project_suggestion` typed SSE events** from Plan 19 are now obviated by the program channel; if kept for analytics, emit from tool calls, not text.
