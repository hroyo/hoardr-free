# Plan 11 — Mobile Native App: Navigation, Auth Hardening, Onboarding

**Status:** active execution — delegate foundations landed 2026-12-07, device pass incomplete. Original status note: draft — 2026-12-06, written interactively with the founder. **Audited 2026-12-06 against the expo-router/expo-data-fetching/expo-design-system skills, the installed expo-router 58 types, and the live tree**: guard polarity corrected (§3 — the original spec was inverted vs `Stack.Protected` semantics), duplicate `listing/[id]` route resolved to a single public copy, §2 inventory re-verified (parts of the A-track already landed), push module/implementation split clarified (§1a/§9), onboarding flag storage specified, execution order re-sequenced.
**Ownership:** `apps/mobile/**` primarily (same surface as archived plan 06, now the live mobile track), **plus two deliberate, bounded exceptions**: (1) dependency additions touch `apps/mobile/package.json` + root `pnpm-lock.yaml`; (2) the `@better-auth/expo` adoption requires exactly two edits in `apps/api` auth composition — registering the `expo()` server plugin and extending `trustedOrigins` with lane schemes (§4.A2). No other API files are in scope; anything beyond those two edits stops and escalates.
**Read-only references:** Thonk (`~/Documents/Thonked/thonk`) as prior art — never copied into the tree; `packages/contracts/**`; `UI_GUIDELINES.md`; `DECISIONS.md` auth entries.

---

## 0. Why this plan exists

The 2026-12-05 native iOS pass (NativeTabs, per-tab stacks, SwiftUI forms, native search/toolbar) landed the visual shell but exposed — and a physical-device test on 2026-12-06 confirmed — that the app has no coherent **navigation architecture**: every screen hand-checks a memory-only token, signed-out users see half-functional screens, and sessions evaporate on every cold start. Meanwhile Thonk, the sister app by the same team, has already solved this exact problem class in production. This plan adapts its proven mechanisms to Hoardr's Better Auth backend and executes the secure-store session decision already recorded as the main pre-beta auth work in `DECISIONS.md` (2026-12-04/05 entries).

## 1. Prior art (required before building)

**Reference class:** mobile app auth-gated navigation with deferred-account onboarding.

| Implementation | What to take | What to reject |
|---|---|---|
| **Thonk** (`~/Documents/Thonked/thonk`) — same-team production Expo app | `Stack.Protected` guards as the single auth gate; guest/authed route-group split (`(thonk)` vs `(authed)`) with provider isolation; `STEPS`-as-data dialogue onboarding; device-scoped onboarding flags with optimistic write + retry + rollback; auth-aware storage-timeout defaults; `useAppPreload` latched-readiness pattern | Its auth implementation itself (1,544-line Firebase context, Firestore profile sync, RevenueCat) — wrong backend, wrong shape for Hoardr's Better Auth bearer model. Its paywall/subscription layer — Hoardr's MVP is free by founder decision (2026-12-06). |
| **Expo Router docs (SDK 58)** — `Stack.Protected`, native stack, NativeTabs | Guards evaluate against state read at render time; auth bootstrap must resolve before guards evaluate or users flash the wrong branch | Per-screen manual auth checks (what Hoardr does now) — N parallel enforcement points that already diverge |
| **Thonk `app/api/auth/*+api.ts`** — hand-rolled OAuth broker + jose JWT minting inside Expo API routes | Nothing. This layer exists only because Firebase Auth has no server-side social broker. Better Auth already provides all of it (social sign-in POST, state/callback, bearer plugin, session rows, Apple `idToken` verification); the pattern is also architecturally forbidden in Hoardr (ADR-1/7: no API routes in `apps/mobile`) and is strictly weaker security-wise (client secret in app-hosted routes, bespoke refresh lifecycle). Recorded here because the parallel is non-obvious and will tempt future agents | Everything — see left |
| **`@better-auth/expo` official integration** (better-auth.com/docs/integrations/expo) — PRIMARY reference for the auth track | Server `expo()` plugin; client `expoClient({ scheme, storagePrefix, storage: SecureStore })` solving secure persistence, the social-auth browser round-trip, and deep-link return in maintained code; `useSession()` with SecureStore-cached session as the canonical auth authority (no custom store; cold start resolves from cache without a network round-trip — still async, so the null-render bootstrap gate in §3 remains required); `getCookie()` + `Cookie` header for authenticated API calls | Its Expo-API-routes hosting variant (ADR-1 forbids API routes in `apps/mobile` — Hoardr uses the separate-server path the guide equally supports). Note: guide targets SDK 55, Hoardr is on 58 — deps are standard but verify at implementation |
| **Better Auth bearer plugin** (already live on the API) | Native clients carry `x-hoardr-session-token`; token is a secret and belongs in the platform keychain, not memory/localStorage | Treating native like web (cookies) or vice versa — the hybrid transport in `DECISIONS.md` 2026-12-05 is deliberate and this plan respects it |

**Smell-test check (per prior-art discipline):** the current Hoardr app hits two known wrong-class smells — *per-event recomputation of stable data* (every screen re-reads and re-interprets the token independently) and *fragile cross-boundary invariant* (auth state exists nowhere canonical, so screens disagree about it). The fix is the correct reference class: one auth authority, router-level enforcement.


## §1a — Native dependency budget (review before the next dev-client build)

Native modules bake into the dev-client at build time; every addition after the fact costs a full EAS rebuild (~15–20 min wall clock). This table is the complete forward inventory — reviewed once, installed once, built once. Verdicts reference Thonk's mature dependency set as prior art.

### Include in the next build

**Full-SDK audit 2026-12-06:** every SDK-58 package was reviewed against the product surface (the four-module table below was originally written when they were uninstalled — **all four are now in `package.json`; the tree moved faster than the plan**). What follows is the complete inventory: installed-and-justified, to-add, excluded-with-reasons.

**Already installed — justification on record:**

| Module | Why it earns its place |
|---|---|
| `expo` core | `expo/fetch` (WinterCG streaming fetch — the SSE chat transport depends on real streaming semantics RN's fetch lacks), `TextEncoder/Decoder`, streams, `structuredClone` — no polyfills, per SDK-58 |
| `expo-router` / `@expo/ui` / `expo-symbols` | Navigation authority + SwiftUI surfaces + SF Symbols (NativeTabs icons) |
| `expo-secure-store` / `expo-network` | Auth session persistence + never-replay funnel flag; `@better-auth/expo` peer |
| `expo-web-browser` / `expo-linking` / `expo-constants` | Social-auth browser round-trip, deep-link return, scheme resolution |
| `expo-image` / `expo-image-picker` / `expo-image-manipulator` | Feed-grid image performance; camera + library capture for exclusive listings (§5c); resize/compress under the 12 MB upload cap on cellular |
| `expo-font` / `expo-splash-screen` / `expo-status-bar` / `expo-system-ui` | Brand typography preload; splash hold for the §4b preload gate; system chrome |
| `expo-dev-client` / `expo-device` / `expo-glass-effect` / `expo-updates` | Dev-client shell; device info; iOS glass surfaces; EAS Update OTA channel |
| `expo-notifications` | **The core product loop.** "Alerts recipients only to verified gems" *is* the product — a match alert that only exists inside an open app is not an alert. **Module-only in this plan** (avoid a future rebuild); registration/token-upload/deep-link implementation is a later plan (§9) |
| `expo-apple-authentication` | **App Store requirement, not a preference:** Google sign-in on iOS without Sign in with Apple risks rejection under guideline 4.8. Better Auth verifies Apple idTokens natively |
| `expo-location` | Geo without permission prompts: forward geocoding of the funnel's conversational "where" (neighborhood text → lat/lng for real radius filtering) does **not** require location permission. User-position capture ("near me" wants) is opt-in later |
| `expo-haptics` | Funnel completion, match-claim, typewriter beats — the playful register lands physically |

**To add in the step-0 batch — found by the full-SDK audit, each already needed by shipped or planned surfaces:**

| Module | The one-line case |
|---|---|
| **`expo-clipboard`** | The wave-3 `agent-keys` screen renders a copyable MCP connection block *today* — copying it is the screen's entire purpose. Also listing-link copy. Currently unimplementable without this or a third-party dep. |
| **`expo-file-system`** | The first-party photo upload pipeline: the first-party photo upload pipeline. **Honesty correction 2026-12-06: no presigned R2 endpoint exists** — the API has only the base64 `upload-photo` command (12 MB cap), and inventing endpoints is a scope violation. v1 uses FileSystem for reading/encoding picker assets into the base64 command; a presigned-upload upgrade is an `apps/api` scope expansion that must be escalated explicitly, never assumed. §5c depends on it. |
| **`expo-application`** | Native version/build display in settings — the support/debugging primitive every device-test report needs ("which build were you on?"). Trivial. |
| **`expo-store-review`** | The handoff-completion moment is the app's peak delight; the in-app review prompt is the cheapest growth loop in the inventory. Zero permissions, tiny module, fired once ever per Apple quota. |
| **`expo-sqlite`** | The offline read layer (§4c): persistent cache of feed/wants/matches/pickups/notifications with per-row writes and indexed ordering — the shape the plan-09 scan corpus will eventually want too. **Module in this batch, wired in the offline step; web lane uses a platform-variant persistence shim** (sqlite on native, localStorage envelopes or no-op on web) following the codebase's existing variant-file convention, so the web export never touches the wasm path. |

### Deliberately excluded — with reasons, so the decision doesn't reopen

Complete-SDK exclusions (the audit reviewed all ~90 SDK-58 packages; everything not listed here or above is excluded as obviously irrelevant — sensors, print, SMS, calendar, contacts, GL, TV, etc.):

| Module | Why not |
|---|---|
| `expo-auth-session` | **The trap module** — it looks like the OAuth answer and it isn't: `@better-auth/expo` owns the social-auth round-trip through the server. Installing it invites a parallel auth path. Explicitly rejected, not merely absent. |
| `expo-camera` | Custom viewfinder is v2 polish (§5c); `image-picker` capture suffices. Thonk ships without it. |
| ~~`expo-sqlite`~~ | **Reversed 2026-12-06 — moved to the include batch.** Offline reads are the mobile baseline, not unearned complexity; see §4c for the full offline architecture and why per-row SQL beats both memory-only and whole-envelope JSON. |
| `expo-sqlite`-adjacent offline queue | Partially reversed: race mutations (claims, lease-timed exchange turns) remain connectivity-honest and are never queued — queuing them is a lie. Composable mutations (exchange messages, posts) do get a persistent client outbox in §4c, safe because the server's idempotent command receipts make replay non-destructive. |
| `expo-task-manager` / `expo-background-fetch` / `expo-background-task` | Scanning is server-side by architecture (apps/api owns ingestion); alerts arrive by push notification, not client-side polling. The client never scans. |
| `expo-crypto` | `Crypto.randomUUID` and `getRandomValues` are in the Hermes/expo core runtime since SDK 47+; no separate module needed. |
| `expo-sharing` | RN core `Share` covers link/text sharing; `expo-sharing` is file-sharing, which the product doesn't do. |
| `expo-linear-gradient` / `expo-mesh-gradient` / `expo-blur` (beyond glass-effect) | Scan-scene theater visual decisions belong to plan 09; don't pre-buy visual modules for a gated plan. |
| `expo-local-authentication` | Biometric re-gate for the agent-keys screen is plausible polish but unproven as a need; the keys are already behind device unlock + auth session. Revisit when the key surface matures. |
| `expo-localization` | Locale-aware formatting is v2; single-locale launch. |
| `expo-media-library` | Saving to the camera roll is not a product behavior; picker-returned assets suffice. |
| `expo-video` / `expo-audio` / `expo-speech` / `expo-keep-awake` / `expo-screen-orientation` / `expo-brightness` | No product surface consumes them. |
| `expo-navigation-bar` / `expo-intent-launcher` | Android chrome polish — defer until the Android lane is real; NativeTabs is iOS-first in this plan. |
| `expo-store-review` timing note | Included above as a module; the *prompt trigger* is deferred wiring — install now, fire later, since Apple caps display anyway. |
| `expo-tracking-transparency` | ATT only matters when ad-network monetization introduces cross-app tracking — formally postponed with payments. Adding the prompt framework early would ask users a scary question for zero benefit. |
| `expo-age-range` | Age-verification machinery; no age-gated surface exists. |
| `react-native-keyboard-controller` | Thonk-grade keyboard choreography; v2 polish for the funnel/exchange. Stock `KeyboardAvoidingView` ships first. |
| `expo-apple-authentication` server gap | Not a dep note but scope honesty: Apple sign-in needs `apps/api` config (client id / team id in lane env) — declared scope when implemented, same pattern as the expo() plugin. |

### Config-plugin polish in the same pass

- `expo-image-picker` camera/photo usage descriptions in Hoardr's voice ("to photograph finds before someone else grabs them" register — reviewed against UI_GUIDELINES)
- `expo-notifications` icon/color + `expo-location` usage description strings
- Both are `app.config.ts` edits, zero extra build cost when batched.

**Build discipline:** after this inventory ships, the rule is *one dev-client build per dependency batch, never per dependency.* A missing-module error on device is plan feedback, not a trigger to rebuild mid-pass.


## 2. Current-state inventory (what exists today)

**Re-verified 2026-12-06 against the reconciled tree.** Wave 3 (plan 10) is **done** — durable workflow runtime, `apps/api/src/agent-chat/`, write-capable MCP tools, and the `chat.tsx`/`agent-keys.tsx` screens are on origin/main. The native iOS pass (previously uncommitted WIP) is now committed on `feature/machine-boot-scroll-power` and **merged with wave-3 main, typecheck green (11/11 tasks)** — zero overlapping edits existed (wave 3 never touched the moved flat screens). The merged tree is the baseline this plan executes against. Before any execution step, re-verify — this tree is moving daily.

**Already landed (do not rebuild — integrate or finish):**

- `NativeTabs` root with four triggers (Finds/Wants/Pickups/Inbox), per-tab native stacks in the `(index,wants,pickups,notifications)` array group — landed, typechecks, simulator-verified.
- SwiftUI sign-in sheet and post form (`.ios.tsx` variants with RN fallbacks) — landed.
- `@better-auth/expo@1.7.29` + `better-auth@1.7.29` already in `apps/mobile/package.json`; `expo-secure-store`, `expo-network`, `expo-image-picker`, `expo-image-manipulator`, `expo-web-browser`, `expo-linking`, `expo-constants` all installed (A1 is **done** except `expo-notifications`/`expo-apple-authentication`/`expo-location`/`expo-haptics` — the §1a adds).
- `src/lib/auth-client.native.ts` **already exists** with `createAuthClient` + `expoClient({ scheme, storagePrefix: "hoardr", storage: SecureStore })` and the `/v1/identity/auth` full-path baseURL — A3's core exists. `auth-client.{ts,web}.ts` variants exist alongside.
- `src/lib/preload.ts`, `src/lib/onboarding-persist.{native,web}.ts`, `src/lib/onboarding.ts` exist — §4b/§5 groundwork present in unknown completeness.
- Routes `sign-in.tsx` and `onboarding.tsx` already exist **inside the array group** (wrong home — they belong to `(guest)/`).
- Public unauthenticated listing read path (`/v1/supply/public/listings/:id`) exists on the API — agent-handed URLs are the signup funnel and must stay reachable by guests.
- **Wave-3 mobile surfaces (from the merge): `chat.tsx` and `agent-keys.tsx` exist at the app root** — outside the array group, outside any guard — with `chat-stream*.tsx`/`chat-config.ts`/`chat-contract.ts`/`agent-keys*` libs. The chat screen already consumes `fetchWants()` correctly (one merge adaptation landed: token-internal API client). These are real product surfaces that must be *placed* by the guard refactor, not rewritten.

**Landed but incoherent (the actual problem this plan solves):**

- **Three parallel auth file families coexist** in `src/lib`: `auth-client.*` (the future), `auth-actions.*` + `session-storage.*` + `auth-credentials.*` (the hand-rolled present), `google-sign-in.*` (hand-rolled social — note wave 3 renamed these to `.tsx`; the A4 disposition covers them regardless). A4 must name each file's disposition explicitly — delete, gut, or keep — before writing new code. **No parallel implementations may survive the refactor.**
- **The wave-3 chat/agent-keys screens hand-check `getSessionToken()` exactly like the tab screens** — they are consumers to migrate in A4, not exceptions.
- `session-storage.native.tsx` in-memory `Map` cold-start bug and the per-screen `getSessionToken()` hand-checks persist **where the old family is still wired** — audit every consumer, not just the tab screens.
- `x-hoardr-session-token` manual plumbing + the iOS-only `Origin` header fix exist but are unproven on device; whether they survive depends on the A4 verification (below).
- No guards anywhere; no canonical auth authority in use even though `useSession()` is available in the tree.
- The API side (A2: `expo()` plugin + `trustedOrigins`) is **not yet done** — verify, since the client plugin is useless without it.

**Still missing:** the `(guest)/(authed)` restructure itself, `Stack.Protected` guards, cache-first screens wired to preload, funnel-completion hardening (below), `expo-clipboard`/`expo-file-system`/`expo-application`/`expo-store-review`/`expo-sqlite` *usage* (modules installed), N-track items.

**Interim layers that landed since this inventory was first written (2026-12-06 audit) — integrate, do not rebuild or collide:**
- **Redirect-gate guards exist** in `(index,wants,pickups,notifications)/_layout.tsx` — guests on protected paths redirect to `/sign-in`, never-onboarded guests to `/onboarding` (sync-mirror based, NOT `Stack.Protected`). The §3 restructure replaces this layer; leaving both produces double-guard behavior. Removal is part of step 2.
- **The funnel exists as v1** — `onboarding.tsx` in the array group: STEPS-as-data, typewriter, interpolation, pending-want stash, SecureStore never-replay flag, post-sign-in conversion landing on `/wants`. §5 execution is v1→spec hardening, not greenfield. Gap list: no optimistic-write/rollback/timeout mechanics, geo woven into query text instead of `expo-location` forward-geocoding (the upgrade path the module was installed for), pending-want survives in memory only, and it still lives in the wrong route group until step 2 moves it to `(guest)/`.
- **§4c is partially built** — `persist.{ts,native,web}.ts` per-row sqlite layer + hydration-before-write wired into the splash bootstrap, passing typecheck/export. Step 3 starts at audit-and-integrate of these files, not at greenfield build. Read them before writing anything.

- Open founder decisions this plan closes or respects: native secure-store bearer (execute), reverse-domain callback scheme migration (**RESOLVED — DECISIONS.md 2026-12-06**). Execution detail: `app.config.ts` scheme wiring + `NATIVE_APP_SCHEMES` in `env/dev.env`/`env/prod.example.env` change in one commit; GCP-console OAuth redirect entries: **implementer verifies during this step whether any console change is needed at all — expected answer is NONE**, because in the better-auth expo flow Google's redirect_uri is the API server callback (already registered), and the app scheme is only the post-callback deep-link return Google never sees; if verification surfaces a real console need, it becomes a manual founder task with exact instructions written by the implementer; the scheme change must land in the same dev-client build used for A5 auth testing or the round-trip breaks silently), cookie migration for web (out of scope here — web lane keeps interim localStorage model).

## 3. Target architecture

```
src/app/
  _layout.tsx                    ← thin: font preload + auth bootstrap gate + splash
  (guest)/                       ← zero authed-provider imports, mirror of Thonk's (thonk)
    _layout.tsx                  ← Stack.Protected guards live here
    onboarding.tsx               ← raccoon dialogue funnel (§5)
    signin.tsx                   ← the existing SwiftUI sheet, moved
    listing/[id].tsx             ← PUBLIC read shape — agent funnel, no auth needed
  (authed)/
    _layout.tsx                  ← NativeTabs + per-tab stacks move here
    (tabs)/
      (index)/  (wants)/  (pickups)/  (notifications)/
      post.tsx  exchange/[claimId].tsx
    chat.tsx                     ← wave-3 agent surface, moved — authed-only (the
                                   personal agent acts on your wants/matches; there is
                                   no guest-useful version. If a guest teaser is ever
                                   wanted it is a marketing decision, not this plan)
    agent-keys.tsx               ← wave-3 key screen, moved — authed-only by construction
  (scan)/                        ← RESERVED: plan-09 sift theater lands here inside
                                   (authed) when the event stream ships — recorded now
                                   so no future surface improvises its own placement
```

Future surfaces rule: any new screen in any plan is declared authed or guest **in the plan that introduces it** and lands in the matching group. Screens are never added at the app root.

**Guard model (the core decision):** `Stack.Protected` is the *only* auth gate. **Semantics, verified against the installed expo-router 58 types (`build/views/Protected.d.ts`) and Thonk's production usage: `guard: true` = screens accessible; `guard: false` = redirected away to `redirectTo` (or the navigator anchor).** Therefore: `(authed)` is wrapped in `guard={isAuthenticated}` — never the inverse. Signin/onboarding are wrapped in `guard={!isAuthenticated}` with `redirectTo` pointing at the feed, so authed users can't navigate back into them. **Do not bake resolution state into the guard expression** (`!authResolved || …` is racy in both directions — guards evaluate at render time, and while auth is unresolved `isAuthenticated` is false, so a redirect would fire before resolution completes). The correct pattern is Thonk's: the layout **renders `null` while auth/flag contexts are unresolved, so the navigator — and its guards — never evaluates unresolved state at all**; when it does render, `isAuthenticated` is already truth. Individual screens **never** branch on auth again — inside `(authed)` a token is guaranteed to exist, which deletes the whole class of half-rendered screens.

**Public listing route — exactly one copy:** `listing/[id].tsx` exists **once**, in `(guest)/` outside every Protected group (it is the agent-URL signup funnel per `DECISIONS.md` 2026-12-05). Do **not** duplicate it inside `(authed)` — overlapping routes across groups make deep-link resolution group-order-dependent (a cold deep link and in-app navigation can land in different groups). Authed-only affordances on the listing screen (claim button vs sign-up CTA) are *presentation*, not enforcement, and may read auth state inside the single screen — the no-branching rule bans per-screen auth *enforcement*, not conditional CTAs.

**Auth authority:** one `AuthSession` module (not a React context that re-renders the tree — a store with a `useValue`-style subscription, or a minimal context if simpler; decide at implementation, default to simplest that avoids whole-tree rerenders). It owns: token, user, resolution state. It is the *only* reader/writer of secure storage. `api.ts` reads the token from it, never from storage directly.

## 4. Auth hardening track — adopt `@better-auth/expo` (revised 2026-12-06)

**Decision: use the official integration rather than hand-rolling.** The current app's token plumbing (`extractToken`, manual `x-hoardr-session-token`, custom `google-sign-in.ts`, in-memory storage, the `Origin` patch) is a partial reimplementation of what `@better-auth/expo` does maintained. The plan adopts it wholesale and deletes the hand-rolled layer.

**A1. Dependencies — mostly landed.** `expo-secure-store`/`expo-network`/`@better-auth/expo` are already installed (§2). What remains: `npx @expo/agent-cli install expo-notifications expo-apple-authentication expo-location expo-haptics` in `apps/mobile` — four new native modules → **one** EAS dev-client rebuild covers all, triggered early. Verify `@better-auth/expo` version compatibility with the API's pinned `better-auth` (both currently 1.7.29 — keep them in lockstep).

**A2. Server changes — explicit scope extension beyond `apps/mobile`**, bounded to two edits in `apps/api` auth composition: register the `expo()` plugin; extend `trustedOrigins` with the lane schemes (`hoardr-dev://` dev, `hoardr://` prod — values from lane env, never hardcoded). The official guide's `exp://` wildcard is for Expo Go clients; Hoardr uses dev-client builds with their own scheme, so include it only if a Go-based fallback is ever used — do not cargo-cult it. No other API surface changes. **Verify first whether this landed already — the client plugin exists in the tree, and it is useless without this half.**

**A3. Client auth module.** New `apps/mobile/src/lib/auth-client.ts`: `createAuthClient` from `better-auth/react` with `baseURL` from `EXPO_PUBLIC_API_BASE_URL` (including the `/v1/identity/auth` path per the guide's full-path warning) and `expoClient({ scheme, storagePrefix: "hoardr", storage: SecureStore })`, scheme read from the lane-aware app config. This file becomes the **single auth authority** — `useSession()` feeds the router guards; its SecureStore cache means cold starts resolve instantly without a spinner, simplifying the bootstrap design in §3 (the latch pattern still applies for font/asset preload, but auth resolution itself is the client's job).

**A4. Replace the hand-rolled layer — with an explicit file disposition table.** Before writing code, audit every consumer of the old families and produce a per-file verdict (delete / gut-and-re-export through the new client / keep). Minimum coverage: `auth-actions.*`, `session-storage.*`, `auth-credentials.*`, `google-sign-in.*`, `origin-headers.*`, and every `getSessionToken()` call site. **No parallel auth implementation may survive** — three families already coexist and the refactor fails if it adds a fourth layer instead of collapsing them. `signInWithEmail` → `authClient.signIn.email`/`signUp.email`; Google flow → `authClient.signIn.social({ provider: "google" })` (plugin handles browser + callback + deep link); `endSession` → `authClient.signOut()` (verify the cookie re-adoption trap from `DECISIONS.md` 2026-12-05 is handled by the plugin's storage management — test explicitly). Authenticated non-auth API calls (`api.ts`) switch to the documented pattern: `Cookie: await authClient.getCookie()`, `credentials: "omit"` — verify against how `apps/api` extracts sessions today. Lane transport note, stated precisely: **web stays cookie-based and untouched (its interim localStorage model is deliberate); the manual `x-hoardr-session-token` bearer plumbing was the native hand-rolled mechanism and is exactly what this track deletes** — native auth transport becomes the plugin's SecureStore-cookie model. The iOS `Origin` header patch and the reverse-domain scheme migration is **decided, not re-evaluated** (DECISIONS.md 2026-12-06): schemes become `com.hoardr.app.dev`/`com.hoardr.app` in this pass. The `Origin` patch stays until proven unnecessary.

**A5. Device proof matrix** (unchanged in substance, now against the official client): sign-in persists across force-quit; sign-out is terminal; Google round-trip returns into the app on both dev-client and (later) release shapes; wrong-scheme or expired sessions fail closed into the sign-in guard, never into half-rendered authed screens.

## 4b. Authenticated preload pipeline — land loaded (founder requirement, added 2026-12-06)

**Requirement (founder):** authenticated users must land in the app exactly like Thonk — a preload running behind the splash screen loads listings, profile data, and the rest, so the first visible frame is already populated. Never splash → empty feed → spinner → content.

**Prior art mechanism (Thonk, verified in source):** a two-layer gate. Root layer: `preventAutoHideAsync` at module scope, `useAppPreload` initializes app services behind the splash, splash hides only when fonts + services are ready, layout renders `null` until then. Authed layer: `useHarnessPreload` mounts inside the `(authed)` group layout — hydration starts when the authed shell mounts for a signed-in user and **tears down on sign-out** (keyed to auth transitions, not screen mounts — a different account never inherits stale state). What Hoardr rejects: Thonk's sqlite/firestore sync machinery — Hoardr's API is plain REST, so hydration is a fetch-warmer plus cache, not a persistence stack.

**P1. Preload authority.** One `preload.ts` module in `apps/mobile/src/lib` owning a session-scoped data cache (listings, wants, matches, notifications, claims/pickups — the four tab datasets plus the feed). Profile/user data needs no separate preload: it rides `useSession()`'s SecureStore cache from §4.A3. The cache is the single read source for screens on first render; screens keep their existing pull-to-refresh/revalidate behavior for subsequent freshness.

**P2. Splash-coupled timing.** Cold start sequence: splash visible → fonts + auth-client resolution (fast, SecureStore-cached) run in parallel → if authed, the data preload fires *immediately in parallel with font load*, not after — the slowest layer bounds the reveal. Splash hides when: fonts ready AND auth resolved AND (if authed: first data batch settled OR bounded timeout hit, ~4s). Guests skip the data layer entirely — splash hides as soon as fonts + auth resolve, since guest screens are static or public. Timeout is a hard requirement: preload failure or slow network degrades to cache-miss screens with their existing spinners — **the preload is an optimization, never a gate that can trap the user**.

**P3. Parallel fetch, single flight.** One `Promise.allSettled` across the dataset fetches (they are independent endpoints), started once per sign-in, deduplicated — the guard refactor (§3) must not cause double-fetching when the authed shell mounts. `allSettled` not `all`: wants failing must not starve listings.

**P4. Lifecycle coupling.** Preload starts on sign-in completion (including fresh funnel completion) and on cold start with a cached session; the cache **clears on sign-out** — the next sign-in, even the same user, rehydrates from zero. This mirrors Thonk's `wasSignedIn` transition logic exactly: clear only on a true signed-in → signed-out transition, never on transient resolution states.

**P5. Screen simplification.** Once guards (§3) and this pipeline exist, feed/wants/pickups/notifications render first-frame from cache with zero loading flash; their existing fetch logic becomes revalidation. This is where the landed "land loaded" feel actually comes from — the preload alone only warms, the cache-first render is what shows it.

## 4c. Offline architecture — Legend State observables over persistent storage (added 2026-12-06, founder-directed)

**The subway test:** a user opening the app in a dead zone must see their feed, wants, matches, and pickups — last-known, honest, instant. Memory-only caching fails this test by construction; §4b's preload is a network optimization, not an offline capability. This section is the offline design. **Adopt thonk's Legend State discipline — fine-grained observables as the client state authority — with its storage mistakes corrected, per `docs/THONK_ADOPTION_REFERENCE.md` §8/§16, which implementers read first.**

**O1. Legend State is the one client state authority.** All screen-consumed server data lives in `@legendapp/state` stores with observable granularity — `listings$`, `wants$`, `matches$`, `pickups$`, `notifications$` as entity-map observables keyed by id, not monolithic arrays — so a match status flip re-renders one row, not the list. Screens subscribe to observables; they never fetch-into-useState. The §4b preload *writes into these stores*; revalidation writes into the same stores; offline hydration reads them first. One pipeline, three writers, single authority — the ARCHITECTURE.md state-ownership principle applied to the client. JS-only dependency (`@legendapp/state` — **pin `3.0.0-beta.48` exactly as thonk does: no stable v3 exists (latest stable is 2.1.15), and the thonk adoption reference's scars/workarounds are beta-specific — matching the proven-in-production pin is what makes the prior art applicable at all. Revisit when v3 goes stable**), no native cost, but it is the architectural spine — adding it later means rewriting every screen, so it lands in this plan even where adoption is incremental.

**O2. Storage split — the corrected thonk lesson.** Thonk's scar: Legend's sqlite-KV persist plugin serializes *whole branches* per mutation (100-key map, one character changed → ~1MB write). Do not adopt that plugin for entity data. The split:
- **Entity datasets (listings/wants/matches/pickups/notifications): custom expo-sqlite per-row sync layer.** Rows keyed by id with `updatedAt`/`fetchedAt` columns; writes are per-row upserts driven by store subscriptions (batched, debounced); reads hydrate the stores at cold start. This is the shape the plan-09 scan corpus wants later — one storage design serves both.
- **Small branches (UI prefs, funnel progress, flags): Legend's official persist plugin over expo-sqlite kv-store is fine** — whole-branch writes are cheap at that size. Keys registered in a central registry with DEVICE/ACCOUNT scoping classification (thonk §8.1), never raw literals at call sites.
- **Web lane:** platform-variant persistence shim — sqlite layer on native, localStorage-envelope or no-op implementation on web — following the codebase's existing variant-file convention. The web export never touches the wasm path.
- **Protected user work (thonk's taxonomy class): post drafts with photo references, half-written wants, funnel progress, composer input** — persisted regardless of connectivity, never TTL/LRU-evicted, surviving sign-out only when device-scoped by design (drafts are device work-in-progress; the registry classification decides per key with a written justification, matching thonk's discipline).

**O3. Account isolation — copy thonk's hardest scar almost verbatim.** Sign out A, sign in B on one device must never leak A's data. Requirements: generation-guarded persistence (bump a generation on account transition; stale bindings' writes no-op — *verify whether stable v3's proper unbind makes the guard unnecessary before copying it*); all async hydration callbacks capture the generation and bail when stale; teardown order is bump-generation → reset store branches → detach listeners → wipe account-scoped rows; the test matrix is A→B, A→signout→A, expired-auth mid-session. This mirrors §4b-P4's clear-on-true-transition rule — same invariant, deeper layer.

**O4. Hydration-before-write gate.** No store branch accepts mutation writes until its persisted state has hydrated (thonk's R-scar: ungated branches clobbered persisted data on boot). The gate is per-branch, not global, and the splash sequence (§4b-P2) gains a layer-0: sqlite hydration of entity stores is fast/local and completes well inside the font-load window — meaning **the first visible frame renders persisted last-known data even before the network answers**, and preload becomes revalidation rather than the only source. Guests skip it; offline cold start renders exactly this layer and nothing more — honest staleness, no spinners-that-never-resolve. Stale data carries no fake freshness: when revalidation fails offline, surfaces may show a quiet connectivity state, never error theater for a read.

**O5. Mutation-class split — connectivity honesty where honesty matters.** Offline writes are three different problems:
- **Race mutations (claims, lease-timed exchange turns): never queued.** An offline-queued claim is a lie — the item is gone by the time it syncs. Preflight with `expo-network`, fail loud and immediately, explain why. This is correct product design, not a compromise.
- **Composable mutations (exchange messages, want edits, listing posts): persistent client outbox in sqlite** — ordered rows of pending mutations, visible "pending" affordance in the UI, replayed on reconnect. **Safe because the server is already idempotent**: command receipts and idempotency keys are core backend architecture, so replayed mutations are non-destructive. Client generates the idempotency key at user-action time, not at replay time — the key survives app restart with the outbox row.
- **Outbox honesty boundaries:** replay failures surface as failed-permanent with user-facing copy (never infinite silent retry); lease-expired or invalidated mutations drop with an explanation, not a resurrection; the outbox is account-scoped and wiped on the O3 teardown path.

**O6. Scope discipline.** v1 of this section = O1–O4 fully (reads offline, drafts protected, isolation correct) plus the outbox for exchange messages only — the canonical queue case. Want-edit/post queuing is fast-follow within the plan if verification stays clean. What is *not* in scope: conflict resolution beyond server-wins, offline mutation of shared-state race surfaces, scan-corpus local querying (plan 09's design decision, now with the storage layer ready for it).

## 5. Onboarding track — the raccoon dialogue funnel

**Coexistence note (added post-wave-3):** the conversational agent's onboarding interview is **shipped code** (wave 3 — `/chat` elicits wants conversationally), not a hypothetical. The §5 funnel is the challenger, not the incumbent. The deliberate distinction: the funnel is a 60-second deterministic first-want capture at first launch (zero LLM cost, zero latency variance, works offline-degraded); the agent interview is open-ended depth inside the chat surface. **RESOLVED (DECISIONS.md 2026-12-06):** the funnel IS the onboarding — it executes exactly as written here. The wave-3 agent interview is post-onboarding depth inside `/chat`, never a first-run gate; funnel completion may seed the first chat thread context as an artifact handoff — **specified minimally here: v1 does NOT seed chat; the funnel lands on /wants and the chat thread starts cold. Chat-seeding is explicitly descoped to the wave-3-hardening track, not this plan.** Note for the guard step: `chat.tsx` uses SSE streaming (`expo/fetch`) — its reconnect/idle behavior is a live-connection concern outside §4c's offline model; the offline layer must never queue or cache stream state, only thread history reads. Voice coherence is mandatory: the funnel's first-person raccoon and the chat agent are the same character, not two mascots.

**Design principle:** onboarding *is* creating the first want. The funnel produces a real artifact in the system, not a disposable tutorial — Hoardr's "proof before action" voice applied to the first-run experience.

**What transfers from thonk — founder-clarified 2026-12-06:** the FLOW machinery only — the STEPS-as-data dialogue engine, typewriter pacing, mascot-voiced conversational register, step-as-data composability. **Not thonk's content**: thonk's questions, its interview beats, and its product specifics are irrelevant — Hoardr is a different app. The mascot talking *is* the point and stays. The funnel should lean MORE tutorial-like than thonk's where that serves comprehension — the raccoon explaining what scanning/wants/matches are while eliciting the first want is dialogue doing double duty (teach + capture), which is exactly what the register is for. Implementers copying thonk copy verbatim have misunderstood the assignment; implementers writing Hoardr-native dialogue in thonk's machinery have understood it.

**Mechanism — adapted from Thonk's `STEPS`-as-data funnel:**

```ts
type Step =
  | { kind: 'line'; text: string; fill?: Field }
  | { kind: 'ask'; field: Field; prompt: string; placeholder: string };
```

Draft funnel (copy is directional, founder-tunable):

1. Raccoon asleep/inert visual → *line*: the pile is loud; I watch it so you don't have to.
2. *ask* `want`: "what are you hunting for?" — placeholder "bookshelf, crib, espresso machine"
3. *line* interpolation: "{{want}}. good hunt." + one line of what the agent does with it (scans, judges, only tells you when it's worth it)
4. *ask* `neighborhood`: "where should I look?" — approximate only, never exact address (product voice)
5. *line*: radius/expectation setting — "quiet until it's worth your time"
6. Account creation — framed as *"where do I send the proof?"* — this is the first auth ask, and it happens **after** the want exists with a concrete reason. Email + Google, reusing the existing SwiftUI sheet machinery in embedded (not sheet) presentation.
7. Completion: write the want through the real API (`createWant` — the funnel's artifact), set the device flag, land on the feed.

**Deferred-auth browsing:** guests may browse the public feed shape *before* onboarding if they enter through a listing link; the funnel triggers on first meaningful write intent (save a want, claim, post) or on fresh-install first launch. **Decided: funnel-first** (founder decision 2026-12-06, §10.1) — Hoardr without a want is an empty room and the funnel *is* the product pitch in 60 seconds.

**Mechanics to take from Thonk verbatim-in-spirit:**

- Device-scoped flags (`@hoardr/onboarding-complete`), **not** account-scoped — a new sign-in on the same device never repeats the funnel. **Storage specified precisely:** `expo-secure-store` — it is already a dependency, survives uninstall-reinstall less often than AsyncStorage on iOS (acceptable either way for a boolean), and avoids adding `@react-native-async-storage/async-storage` as a new dependency for one flag. Note the existing `src/lib/onboarding-persist.*` family already in the tree — the implementation **uses or extends it**, never creates a parallel flag store. One scar-driven rule from Thonk: the flag write is critical-path (it gates routing), so it is optimistic-write + retry + rollback, and no cache-clearing or sign-out path may ever wipe it.
- Optimistic write + retry + rollback because the flag gates routing.
- 5s storage timeout with auth-aware default (signed-in → assume onboarded).
- `STEPS` declared once as data; adding/reordering steps touches only the array.
- Typewriter dialogue presentation; earlier answers interpolate into later lines.
- Not from Thonk: Hoardr's mascot assets already exist (`assets/images/raccoon-pawsup-520.webp` + the marketing machine's poses) — no spritesheet pipeline needed for v1, static poses + cross-fade is enough. Voice is full playful character per founder decision (§10.2) — first-person raccoon, typewriter delivery, answers interpolated back — but in Hoardr's register (dry, thrifting-literate, proof-flavored), not Thonk's fantasy-creature register.

## 6. Navigation completion track (finish the iOS pass honestly)

Items known-incomplete from the 2026-12-05 verification run:

- **N1.** Move the whole tab structure into `(authed)` per §3 — the array-group experiment works but must be re-validated after the move (`pnpm export:web:dev` + device).
- **N2.** Wants form: native SwiftUI variant (currently RN-styled; partially hidden behind the floating tab bar in the signed-out state — which guards will delete anyway).
- **N3.** Exchange room: polish pass — it remains the least-native screen (manual bubbles/chips are acceptable for v1; correct inset behavior and native header are not optional).
- **N4.** Empty-state vertical positioning vs the floating tab bar (Wants signed-out state showed the icon sliding under the bar) — verify `contentInsetAdjustmentBehavior` across all four tabs after the guard refactor.
- **N5.** Fix the `router.dismiss()` auth-completion path verified only partially in the simulator (duplicate-back-button bug was fixed in code but the runtime proof was interrupted).
- **N6.** Post form device verification (SwiftUI form compiled, never runtime-proven — photo picker, coordinate fields, submit flow).

## 7. Execution order

Sequenced for independent verification; A-track first because everything depends on auth truth:

0. **Re-inventory + dependency batch (do first, same day):** verify what of A2/A3 actually landed (§2 warns: the tree moves daily — the original four modules `expo-notifications`/`expo-apple-authentication`/`expo-location`/`expo-haptics` are **already in package.json**, proof of the warning). The remaining batch is the audit additions plus the offline layer: `npx @expo/agent-cli install expo-clipboard expo-file-system expo-application expo-store-review expo-sqlite` and `@legendapp/state` (pin stable v3 — JS-only, but the §4c architectural spine). Then switch `agent-keys-clipboard.native.tsx` from RN `Clipboard` (deprecated/removed in core) to `expo-clipboard`'s `setStringAsync` per the TODO wave 3 left in that file. Then **hand the founder the exact build command** — per AGENTS.md, agents never start EAS builds; the founder runs `pnpm build:mobile:dev` personally. The rebuild is wall-clock and everything downstream tests against it, so it happens as early as possible.
1. **A4 only — A2 is done (verified 2026-12-06):** `expo()` is already in `packages/core/src/ports/auth/better-auth.ts`, `trustedOrigins` is lane-env wired (`NATIVE_APP_SCHEMES=hoardr-dev://` live in `env/dev.env` + example). The remaining work is the client-side collapse below. **Verified disposition table (execute exactly, audit each before deleting):**
   - `lib/auth-client.{ts,web,native}.ts` — **KEEP, the canonical authority.** native already expoClient+SecureStore.
   - `lib/session-storage.*` — **DELETE the native variant** (SecureStore via expoClient supersedes it; the in-memory cold-start bug dies with it); base+web variants **stay** — §9 keeps web on the interim model deliberately; the guard refactor must not let native import them.
   - `lib/auth-actions.*` — **the native variant already consumes auth-client** (the migration is half-done). Finish: collapse all variants into thin adapters over auth-client or delete if screens can call auth-client directly. No parallel hand-rolled fetch paths survive.
   - `lib/google-sign-in.{tsx,web.tsx}` — **rewire native through `authClient.signIn.social`**; verify the oauth-pages callback round-trip end-to-end. The hand-rolled adoption path (DECISIONS 84 trap) must not survive.
   - `x-hoardr-session-token` manual plumbing + iOS `Origin` header fix — **delete** once expoClient bearer+cookie handling is proven in the A5 device pass.
   - Screens' `getSessionToken()` hand-checks — die in **step 2** (guards), not this step; this step only ensures every surviving auth call routes through auth-client.
2. **§3 guard refactor** — route restructure into `(guest)/(authed)` with the corrected guard polarity (§3), screens simplified; `sign-in.tsx`/`onboarding.tsx` move out of the array group into `(guest)/`; **the wave-3 `chat.tsx`/`agent-keys.tsx` move into `(authed)` here** — they are already-guarded-by-hand screens becoming guard-protected surfaces, and their `getSessionToken()` checks die in this step, not later
3. **§4c offline foundation + §4b preload, in that order within one step** — the Legend stores + sqlite hydration layer land first because §4b's preload *writes into them*; building preload first means rebuilding it a step later. Sequence inside the step: store authority + key registry → sqlite per-row sync + hydration gate → account-isolation teardown + its test matrix → preload-as-revalidation on top. Screens go cache-first at the end of this step, and this is when the app both *feels* landed and passes the subway test. Audit the already-existing `preload.ts` first — finish it, don't rewrite it blind.
4. **Deploy-check, then A5** — before the device matrix: verify the API deploy carries current auth config (`curl https://api.dev.hoardr.free/health` revision matches a commit containing the expo()/trustedOrigins wiring; re-run `pnpm deploy:api:dev` if stale, per lane rules — verify the immutable deployment URL before aliases). As of 2026-12-06 the deployed revision already includes the wiring, but re-verify: deploys drift. Then the device auth proof: sign-in, cold-start persistence, sign-out, Google round-trip — extended with the §4c proofs: airplane-mode cold start renders last-known feed/wants/matches with no spinner-trap; A→B account switch leaks zero rows; exchange message composed offline shows pending and delivers on reconnect exactly once (idempotency proof)
5. **§5 onboarding funnel** — biggest single piece; can parallelize with N-track after step 2; funnel completion feeds the preload pipeline (first want + first cache warm in one motion)
6. **N1–N6** navigation completion, each independently verifiable

## 7b. Cross-references that complete this plan

This plan is the execution authority for the mobile native pass. It deliberately composes with, rather than duplicates:

- **`docs/THONK_ADOPTION_REFERENCE.md`** — required reading before implementing §4c (persistence discipline, §8 of the reference) and before any chat-transport work (§2 of the reference, WorkflowDurableTransport). The durable-transport upgrade of the wave-3 chat surface is a wave-3-hardening item, sequenced after step 2 of this plan because `chat.tsx` moves into `(authed)` there — it is not re-specified here.
- **`docs/WAVE3_HUMAN_TEST.md`** — device-pass findings feed this plan's execution as bug reports, not scope changes.
- **Push implementation** — its own future plan (§9); only the module is in scope here.
- **DECISIONS.md 2026-12-06 (two entries)** — onboarding model and reverse-domain schemes are resolved there; this plan executes them.

## 7c. Operator runbook — required reading for any executing delegate

- **Lane discipline:** all commands go through `node scripts/lane/run.js dev …` (or the package.json aliases). Never raw `expo`/`eas`/`vercel` — they bypass lane guards and the app config crashes cryptically without `EXPO_PUBLIC_HOARDR_LANE`/`EXPO_PUBLIC_API_BASE_URL`/`EXPO_PUBLIC_EXPECTED_API_HOST` loaded.
- **Metro:** `node scripts/lane/run.js dev start:mobile` (mobile-only) or `pnpm start:dev` (full local stack). Kill stale dev servers squatting ports 3000/8081 first if startup fails.
- **Agents never start EAS builds** (AGENTS.md) — prepare everything, hand the founder `pnpm build:mobile:dev`.
- **Verification division of labor:** delegates verify to `pnpm --filter @hoardr/mobile check:types` + `lint` + `pnpm export:web:dev` (catches route-structure regressions tsc misses). All device proof belongs to the founder's physical-device pass — delegates never claim device verification.
- **Rollback discipline:** work in verified increments — the tree stays green (typecheck+export) at every commit. The guard restructure especially: land it behind small commits so the revert unit is one commit, never the whole pass.

## 7d. Official documentation index — read these, not training data

**Mandate (founder, 2026-12-06): implementation follows the official docs' best practices, not thonk's workarounds and not agent intuition.** Where thonk prior art and official guidance conflict, official wins and the deviation is recorded in the plan with the reason. Thonk remains prior art for *what can go wrong* — the scars — not for how to write the code.

Expo ships breaking changes every SDK; better-auth and Legend evolve fast. Implementers read the linked versioned docs for the exact installed versions — never memory. Repo rule (apps/mobile/AGENTS.md): `https://docs.expo.dev/llms.txt` is the index; append `.md` to any docs.expo.dev URL for the agent-readable form.

**State/persistence layer** — Legend reading order is mandatory and sequential: fast (orientation) → configuring → helper-functions → patterns → performance → react-api → fine-grained-reactivity → sync/crud evaluation → tracing (adopt during implementation). Do not write offline-layer code before completing it; do not skip to sync/crud — the evaluation only means something after the foundations:
- https://legendapp.com/open-source/state/v3/intro/fast/ — orientation quickstart: read first, then immediately forget its toy examples — the real design comes from patterns/performance, not the quickstart's convenience shapes
- Legend State v3 docs: https://legendapp.com/open-source/state/v3/intro/introduction/ — the installed pin is **3.0.0-beta.48** (thonk's production-proven version; there is no stable v3 — verify current status before assuming). Key pages, required before writing §4c code:
  - https://legendapp.com/open-source/state/v3/guides/performance/ — the granularity rules that make O1's entity-map observables actually perform (memoization, selective subscription, avoiding unnecessary renders — the thonk LegendList-prop-stabilization scar lives here)
  - https://legendapp.com/open-source/state/v3/usage/configuring/ — global configuration surface: read FIRST of all the Legend pages, before store design — the beta-era gotchas (enable$ helpers, direct-access settings, persistence plugin registration) live in correct initial configuration, and thonk's beta.48 setup predates parts of this surface, so verify what the pin actually requires rather than copying thonk's configure call
  - https://legendapp.com/open-source/state/v3/usage/helper-functions/ — the official utilities (`when`, `observe`, `computed`, batching, shallow-merge helpers): check here before writing ANY utility by hand — half of what thonk hand-rolled as local helpers now exists as tested primitives, and duplicating them re-introduces the bugs they already fixed
  - https://legendapp.com/open-source/state/v3/guides/patterns/ — canonical store shapes and composition patterns; the §4c store authority follows these rather than inventing local idiom
  - https://legendapp.com/open-source/state/v3/sync/crud/ — the sync/crud layer: evaluate seriously for the entity datasets before hand-rolling the revalidation merge — if the official sync layer covers REST-backed CRUD cleanly at beta.48, it replaces custom merge logic; if it's immature at this pin, that verdict gets recorded in the plan rather than discovered mid-implementation. Either way the verdict is written down, not improvised.
  - `when()` hydration gating — O4's hydration-before-write gate is built on this primitive exactly.
  - https://legendapp.com/open-source/state/v3/react/react-api/ — the React binding surface (`use$`, observer patterns, computed selectors): the canonical way screens subscribe per O1 — screens never fetch-into-useState, they subscribe through these primitives
  - https://legendapp.com/open-source/state/v3/react/fine-grained-reactivity/ — the rendering model O1's entity-map design depends on: which subscription shapes re-render which components. Read before writing a single screen binding — this is the doc that prevents the re-render scars thonk debugged the hard way
  - https://legendapp.com/open-source/state/v3/react/tracing/ — the tracing/debugging tooling: adopt during implementation, not after — when re-render or hydration behavior is wrong, this is how you see it instead of guessing
- Legend List: https://legendapp.com/open-source/list/ — prop-stabilization discipline per thonk reference §9.

**Auth:**
- better-auth Expo integration: https://www.better-auth.com/docs/integrations/expo — installed 1.7.29; expoClient API, SecureStore wiring, social sign-in flow.
- better-auth core: https://www.better-auth.com/docs — session management, plugins (expo/bearer/jwt/mcp as wired in `packages/core/src/ports/auth/better-auth.ts`).

**Expo SDK 58 (pin docs to v58.0.0 paths — `/versions/latest/` drifts):**
- Router (guards/Protected, NativeTabs, groups): https://docs.expo.dev/versions/v58.0.0/sdk/router/ — guard semantics verified there; do not trust memory for `Stack.Protected` polarity.
- expo-sqlite: https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/ — **the offline layer's foundation module; read fully, not skimmed.** Distinctions that decide §4c-O2's shape: the full SQL API (`openDatabaseSync`/`execAsync`/prepared statements, per-row upserts — the entity-dataset path) vs `expo-sqlite/kv-store` (whole-value JSON blobs — acceptable ONLY for the small-branches tier, and the write-amplification trap if used for entity data); sync vs async API choice per call-site criticality; `enableChangeListener` for store-sync wiring if used. Web lane: the wasm/worker requirements are why §4c mandates the platform-variant shim — verify what the v58 docs say about web before assuming the shim boundaries. (User-shared reference: https://docs.expo.dev/versions/latest/sdk/sqlite/ — same page, but implement against the v58 pin: /latest drifts forward and will document APIs the installed 58.0.18 does not have.)
- expo-notifications: https://docs.expo.dev/versions/v58.0.0/sdk/notifications/
- expo-secure-store: https://docs.expo.dev/versions/v58.0.0/sdk/securestore/
- expo-location / haptics / clipboard / file-system / apple-authentication / store-review / application: same base path + module name.
  - **exception — location has a next-generation API:** https://docs.expo.dev/versions/latest/sdk/location-next/ (user-flagged). No location code exists yet, so there is no migration cost: evaluate `location-next` FIRST for the funnel geocoding work and prefer it if it covers forward-geocoding at SDK 58 — adopting the legacy API now means inheriting a migration. Whichever is chosen, record the verdict in the plan; do not mix both APIs. (Also verify whether location-next is a separate package from `expo-location` — if it is, it joins the dependency batch before any location code is written, and the geocoding question of whether the existing wants-form path makes client-side geocoding unnecessary still stands per §2.)
- `expo/fetch` streaming (chat SSE): https://docs.expo.dev/versions/v58.0.0/sdk/expo/
- @expo/ui SwiftUI: https://docs.expo.dev/versions/v58.0.0/sdk/ui/
- **React Compiler** — https://docs.expo.dev/guides/react-compiler/ — REQUIRED before writing any component: `reactCompiler: true` is on in app.json, memoization is automatic, and the compiler enforces rules-of-react strictly. Components written against pre-compiler habits will fight it.
- **Linking** — https://docs.expo.dev/linking/overview/ — the scheme migration, notification deep links, and public listing URLs all read this: native scheme registration, universal/app-link intent, and how expo-router consumes deep links.
- **Reanimated** — https://docs.expo.dev/versions/latest/sdk/reanimated/ for the Expo-side install/version pinning, https://docs.swmansion.com/react-native-reanimated/ for the API itself. v4 + the worklets split have version-specific rules (react-native-worklets 0.13 is installed separately — do not import worklet functions from the wrong package). Needed for the funnel typewriter/choreography; scan theater is plan 09.
- **expo-glass-effect** — https://docs.expo.dev/versions/latest/sdk/glass-effect/ — installed for native glass surfaces; read when implementing the sheets/overlays, version-gated behavior differs by iOS version.
- **Local docs preferred:** `npx @expo/agent-cli docs:sync` downloads this SDK's docs locally; grep those (apps/mobile/AGENTS.md rule).

**Workflow/agent (wave-3 hardening cross-refs):** bundled `node_modules/workflow/docs/**/*.mdx` is authoritative for the installed version — the workflow skill's standing rule.

## 8. Verification gate

- `pnpm --filter @hoardr/mobile check:types`, `lint` — every step.
- `pnpm export:web:dev` — route-structure proof after every navigation change (catches array-group/anchor regressions typecheck misses).
- Preload proof: authed cold start reveals a populated feed with no intermediate spinner frame (verify by screen recording, not impression); timed-out/slow-network start degrades gracefully and never traps on splash.
- Offline proof (§4c): airplane-mode cold start renders last-known feed/wants/matches/pickups — honest staleness, zero spinner-traps; connectivity restored → revalidation merges without flicker or duplication. A→B account switch on one device leaks zero rows of A's data (sqlite inspected directly, not just visually). Offline exchange message shows pending state, delivers exactly once on reconnect (server receipt dedupes), and an offline claim attempt fails loud immediately rather than queuing.
- Device/cloud proof required before closing: fresh-install cold start lands in funnel → funnel completion creates a real want visible in the API → sign-in persists across force-quit → sign-out is terminal (no re-adoption) → public listing link renders signed-out with CTA → authed deep link to same listing never shows the funnel.
- Regression watch: the Origin fix, the Google OAuth adoption path, and the web lane must be untouched — web keeps its interim localStorage model deliberately.

## 9. Explicit non-goals

- Cookie migration for the web lane (separate decision, unblocked but not this plan).
- Push notification *implementation* — token registration, upload, deep-link routing, server send path. (The `expo-notifications` **native module** is deliberately in scope per §1a purely to avoid a future dev-client rebuild; installing a module is not implementing push. When the push loop is later planned, it is its own plan with server-side outbox design.)

  **Rails verified/laid for that future plan (2026-12-06):** the native module + Apple capability + EAS push key are provisioned in the dev build — zero Apple-side work remains. Durable in-app notification rows already exist server-side, so push is a *delivery channel* added to an existing data model, not a new data model. Deep-link routing is free by design: notification taps are just canonical Hoardr URLs, and the §3 guard structure already routes authed deep links correctly — the future plan adds no routing architecture, only the tap handler. The send trigger point is the judge-verdict/match lifecycle pipeline (the moment a gem is verified), which is exactly where scan-pipeline observability will already exist for plan 09. What the future plan must still build, stated here so the scope is pre-measured: client registration + token upload on sign-in (keyed to the §4c account lifecycle — tokens are account-scoped, wiped on the O3 teardown path), a per-lane token table + endpoint, the send invocation at verdict time, tap handling, and quiet-hours/effort-respect copy discipline — a junk-filtering product whose pushes become junk is the ultimate irony failure. **Scope guard for the present plan: nothing in steps 0–6 should make any of those harder; if a design choice would, that's plan feedback, stop and record it.**
- Paywall/monetization of any kind — free MVP per 2026-12-06 founder decision.
- Thonk's spritesheet/paywall/RevenueCat/Firebase machinery — rejected prior art, not aspirational.
- Android-specific work beyond keeping platform variants compiling (iOS-first per the pass's intent).
- **Pile taste-signal expansion beyond the local log (revisit pin, 2026-12-07).** The sign-in pile records anonymous, device-local taps (`lib/taste-signals.*`, capped at 60 events) that surface once as opt-in want seeds on post-onboarding's "what" step, then clear. Two deliberate deferrals, both worth a pin:
  - *Anonymous aggregate analytics* (a public `POST` signal endpoint keyed to nothing, for "what do guests dig" data including non-converters) — deferred because it adds a public write surface + spam/privacy surface for marginal early value. Revisit once conversion data proves the mechanic.
  - *Taste-weighted judge/matching* (pile categories biasing downstream verdicts beyond the seeded want) — deferred; the want already carries the signal into matching, a second taste channel is future work. Revisit when the want model matures.
  - *Known signal gap:* taps only record a category when the sampled listing has one (`inferCraigslistCategory` misses many CL posts), and photo quality varies — revisit pile-sample curation (e.g. verdict=keeper bias, category backfill) if the suggestion chips come out sparse.

## 10. Founder decisions (resolved 2026-12-06)

1. **Fresh-install landing: funnel-first.** The user's own hesitation ("my wish is feed immediately, but we need onboarding to know where the user is") resolves to funnel-first on analysis: a wantless feed is a firehose — the opposite of the product promise — while the funnel is itself the 60-second pitch *and* the mechanism that captures geo conversationally ("where should I look?"), avoiding both permission prompts and map pickers. Hoardr is an agent product, not a browsing product; the want must exist before the feed can mean anything.
2. **Voice: playful dialogue.** Full character — first-person raccoon, typewriter lines, answers interpolated back. The funnel is the one place marketing-machine energy is deliberately allowed inside the product; the rest of the app stays quiet per `UI_GUIDELINES.md`. This is a conscious seam, not drift: onboarding is acquisition surface, the feed is product surface.
3. **Replay: never — strict Thonk model.** Onboarding is a device-scoped flag; once completed anywhere, sign-in never replays it, on any device. No server-side wants-check at bootstrap (the "smart skip" idea is rejected as unneeded complexity for v1).
4. **expo-secure-store: accepted** as a plan dependency, including the required EAS dev-client rebuild (triggered early — wall-clock).

## §5c — Camera capture for first-party listings

**Why:** exclusive listings are Hoardr's supply moat — Craigslist ingestion is commodity, but a find photographed and posted inside Hoardr exists nowhere else. The capture moment is mobile-only: nobody posts a curbside find from a laptop. Camera is therefore core product surface, not a nicety.

**What we need — and what we deliberately don't:**

| Piece | Verdict | Why |
|---|---|---|
| `expo-image-picker` camera capture | **yes — the whole v1** | Already installed and used for library picking. `launchCameraAsync` gives the native camera UI with zero new native deps. Thonk — the mature prior art — does exactly this and does **not** carry `expo-camera` at all. |
| `expo-camera` custom viewfinder | **no — v2 polish only** | A custom in-app camera (guidance overlays, multi-shot flow) is real UX upside but a new native module and a build cost for marginal v1 value. Defer until capture volume justifies it. |
| `expo-image-manipulator` | **already installed** | Resize/compress before upload — keeps payloads under the API's 12 MB base64 cap and uploads fast on curb-side cellular. |
| Permission copy | **yes — config polish** | iOS usage descriptions get Expo's defaults via autolinking; Hoardr-voice strings (`expo-image-picker` plugin props in `app.config.ts`) are the correct end state but not a blocker. |

**Backend readiness: already verified.** No API work required — `/v1/supply/commands/upload-photo` accepts ≤12 MB base64 into lane-scoped R2 with variant generation, `create-first-party-listing` accepts `photoIds`, and the feed already renders those variants. "Exclusive" is not a new backend concept: first-party *is* exclusive by construction. The only honest backend-adjacent gap is provenance display — the listing detail should visually distinguish "posted on Hoardr" from external-source finds, which is client work.

**Implementation shape:** the post form's photo action becomes a choice — camera or library — using the platform-variant discipline (`.ios.tsx` SwiftUI confirmation dialog, RN fallback elsewhere). Capture → manipulate (resize to ≤2048px, JPEG ~0.8) → base64 → existing `uploadListingPhoto` → `photoIds` on create. No plan-scope expansion beyond `apps/mobile`.


---

## 11. Delegate execution record — 2026-12-06/07

**Verification level: delegate only.** No device proof is claimed anywhere in this section. Commands run green after the landed increments:

- `pnpm --filter @hoardr/mobile check:types` — PASS
- `pnpm --filter @hoardr/mobile lint` — PASS
- `pnpm export:web:dev` — PASS after the route-group restructure and again after the offline/outbox increment
- Deploy check: `curl https://api.dev.hoardr.free/health` returned `lane=dev`, revision `b6bce47a151c617a372dc765756b4d0d7070a4b3`; that revision is an ancestor of this branch and includes the server-side `expo()`/`trustedOrigins` wiring. No API redeploy was needed.

Landed commits on `feature/machine-boot-scroll-power`:

1. `8dd2cff` — canonical auth collapse + `(guest)`/`(authed)` route split.
2. `7e649ff` — Legend-backed account-scoped offline cache authority and durable onboarding/key metadata.
3. `9da4b24` — exchange text-message sqlite outbox foundation and onboarding write hardening.
4. `3eb3394` — removed the deprecated RN clipboard fallback.
5. Final documentation/bootstrap commit — removed `session-storage.native.tsx`, kept splash up through canonical auth resolution, and recorded this execution report.

### A4 disposition results

- `auth-client.{ts,web,native}.ts` — **kept** as the canonical authority. `auth-client.native.ts` remains the official `better-auth/react` + `expoClient` + SecureStore client.
- `auth-actions.*` and `google-sign-in.*` — **deleted**. Surviving callers use `lib/auth-session.*`, a thin platform-specific authority over `authClient` on native and the deliberately retained web interim model on web. There is no remaining hand-rolled native auth fetch/social-adoption path.
- `session-storage.native.tsx` — **deleted**. Grep proof after deletion: `session-storage` is imported only by `auth-session.web.ts` and `auth-credentials.web.ts`, the intentional web-interim exception. Native onboarding and agent-key metadata now use their own SecureStore/localStorage platform families instead.
- Native API requests now use `authCredentialHeaders()` → `authClient.getCookie()` → `cookie` header. This includes ordinary API commands, agent-key mint/revoke, and chat SSE. The web lane deliberately continues `x-hoardr-session-token` from localStorage per §9.
- **Deviation recorded:** the disposition table said manual `x-hoardr-session-token` plumbing + the iOS `Origin` header fix should be deleted once the device pass proves expoClient transport. The device pass has not happened, so `origin-headers.ts` intentionally remains. Native token plumbing could not be retained without reintroducing the forbidden raw-token mirror, so native chat/agent-key traffic moved to the server-supported signed-cookie contract now; the founder device pass must prove or rollback that transport decision.
- `grep` straggler check: no `auth-actions`, `google-sign-in`, `getSessionToken`, `getSessionUser`, `endSession`, `clearSession(`, or `signInWithEmail` references survive in `apps/mobile/src`.

### Route/navigation reality now

- Root `_layout.tsx` is a thin bootstrap/theme shell. It keeps the splash through font load, onboarding-state hydration, and canonical auth resolution.
- `(guest)` owns `onboarding`, `sign-in`, and the single public `listing/[id]` route. Sign-in/onboarding are declaratively guarded for signed-out users; listing detail remains public.
- `(authed)` owns all product surfaces. It renders nothing while auth is pending, redirects signed-out users to `/onboarding` before first completion or `/sign-in` afterward, wraps `(tabs)`, `chat`, and `agent-keys` in `Stack.Protected`, hydrates account-scoped offline state before mounting product screens, starts preload as revalidation, and replays the exchange outbox.
- `(authed)/(tabs)` owns NativeTabs. The existing array-group per-tab stack was moved beneath it rather than rewritten; `pnpm export:web:dev` passes, but the exact native trigger/per-tab behavior remains a physical-device verification item.
- `chat.tsx` and `agent-keys.tsx` are now authed surfaces. Some dead signed-out JSX branches and constant transitional `token` sentinels remain inside those screens/feed and should be cleaned in the polish pass; they are unreachable because the group guard owns auth enforcement, but they are not final-quality screen simplification.

### Legend State reading + sync/crud verdict

Mandatory reading was completed in the required order before the offline edits: fast, configuring, helper-functions, patterns, performance, react-api, fine-grained-reactivity, sync/crud, and tracing.

**syncedCrud verdict: rejected for Hoardr v1 entity datasets.** Official `syncedCrud` is attractive for conventional REST rows, but Hoardr's client data is not a simple CRUD surface: list reads are server-wins snapshots, several commands are idempotent domain commands rather than object-diff updates, claims/exchange race mutations must never be automatically queued, and the installed dependency is a beta pin. Using automatically retried object mutations here would create exactly the wrong offline semantics. The implementation therefore uses official Legend primitives (`observable`, `batch`, `useValue`) as the client state authority, with custom account-scoped revalidation and per-row SQLite persistence. This follows the official performance guidance while deliberately not adopting the CRUD write automation. `useValue` was chosen over `use$` because the official React API explicitly says `use$` is not React Compiler-compatible.

### Offline reality now

- `offlineCache$` is a Legend State observable authority containing entity maps for listings/wants/matches/notifications/claims.
- Feed/wants/pickups/notifications subscribe through `useCacheValues()` and revalidation writes the same stores; they no longer fetch directly into server-data `useState` copies.
- Native persistence is custom per-row SQLite in `persist.native.ts`; web uses localStorage envelopes in `persist.web.ts`. Rows/envelopes are account-scoped.
- Hydration occurs only after the signed-in user id is known. The authed shell renders nothing until account-scoped hydration completes, making hydration-before-write true for product screens. A generation counter plus memory reset/wipe covers the account-transition teardown path at delegate level.
- Exchange text notes can enqueue in a SQLite outbox with user-action-time idempotency keys, display a pending count, and replay in order on authed entry. Race mutations (claims, proposals, accepts, reports, handoff confirmations) remain online-only and are not queued.
- Protected onboarding state is device-scoped SecureStore/localStorage. The never-replay flag and pending want are durable; the flag write is optimistic with retry/rollback and hydration is bounded at 5s.

**Known offline gaps still requiring a follow-up inside this plan:** reconnect-triggered replay currently happens on authed entry rather than a dedicated network-state listener; failed-permanent outbox states are not yet modeled; the generation guard is compile-level but the A→B sqlite inspection matrix is unproven; drafts/composer input are not yet in a central protected-work registry; storage keys are not yet centralized in one registry module.

### Onboarding/native polish status

- Existing funnel machinery was preserved: STEPS-as-data, typewriter, interpolation, pending-want conversion, never-replay flag, `/wants` landing.
- Hardened pieces landed: durable pending want, optimistic flag write + retry/rollback, bounded hydration wait.
- Not yet done: geolocation/`location-next` evaluation and implementation, full optimistic want-write timeout semantics, richer funnel failure recovery, camera-choice capture in the post form, wants-form SwiftUI variant, exchange-room visual polish, inset/empty-state device pass, runtime proof of `router.dismiss()` auth completion, and physical-device post-form proof.

### Founder commands and device-test script

The tree is dependency/config ready for a new dev client **if one is needed**, but a rebuild is not automatically required: this pass added no new dependencies, and the relevant native modules were already declared. First try the existing physical-device dev client against the lane Metro server:

```bash
node scripts/lane/run.js dev start:mobile
```

If that dev client loads the bundle cleanly, the required native code is already present and no rebuild is necessary. If it fails with missing native modules/config (for example SecureStore/SQLite), rebuild personally:

```bash
pnpm build:mobile:dev
# equivalent explicit lane form:
node scripts/lane/run.js dev build:mobile --profile development --platform ios
```

After the app is running on a physical device — whether via the existing dev client or a fresh build — run this matrix and record results in this file before closing the plan:

1. Fresh install cold start → lands in raccoon funnel, not feed/sign-in.
2. Complete funnel → sign in/up → exactly one real want exists in the API and the app lands on `/wants`.
3. Force quit → cold start signed in → feed/wants render last-known data quickly; no wrong guest/funnel flash.
4. Sign out → force quit → cold start → sign-in (never onboarding replay, never re-adopted session).
5. Google sign-in round-trip on native → returns into app and becomes signed in; then repeat force-quit persistence.
6. Sign in as A, load data, sign out, sign in as B → inspect sqlite/direct UI for zero A rows; repeat A→signout→A.
7. Airplane-mode cold start → feed/wants/matches/pickups render last-known data without endless spinners; reconnect → revalidation merges without duplicates.
8. In airplane mode, write an exchange text note → pending affordance appears; reconnect/app re-entry → note delivers exactly once. Attempt a claim offline → immediate loud failure, never queued.
9. Public listing link signed out → public detail + signup CTA; same link authed → authed detail, never funnel.
10. NativeTabs/per-tab stacks: verify each tab anchor, post formSheet, exchange room header/insets/search bar behavior, chat and agent-keys placement, and auth-completion dismissal/back behavior.
11. Chat SSE and agent-key mint/revoke specifically prove the signed-cookie native transport. If either fails auth while ordinary API calls succeed, treat the deviation above as unresolved and do not delete `origin-headers.ts`.

### Optional phone-number OTP auth — founder-directed exception, 2026-12-07

The founder explicitly directed optional phone-number login after the original ownership box was written. That instruction is the recorded approval for this bounded exception beyond the plan's original two API edits: `packages/core/src/ports/auth/**`, `packages/db/src/schema/identity.ts`, `apps/api/src/{realtime/composition.ts,routes/identity.ts,middleware/auth.ts}`, lane env examples/validation, Vitest package-alias wiring, and the mobile auth UI. It does not reopen general backend ownership.

Implementation reality:

- Phone auth is **optional for users and optional per lane**. Email/password and Google remain unchanged. With no `TWILIO_*` keys the API boots with the Better Auth phone plugin absent and `/v1/identity/public/auth-capabilities` reports `methods.phoneNumber=false`; the mobile chooser hides the phone button rather than showing a fake dead control. A partial Twilio configuration fails closed as an operator error.
- Twilio Verify is integrated through direct HTTPS using API-key basic auth; no new npm dependency or native module was added. Twilio generates/validates the real OTP. Better Auth still creates its internal verification row as part of the plugin contract, but Hoardr's custom verifier delegates acceptance/consumption to Twilio Verify.
- Phone signup uses Better Auth `signUpOnVerification` with deterministic synthetic non-routable emails because the current `users.email` schema is non-null. The onboarding name is written after successful verification when present. Authed account-linking UI is not part of this increment, although the plugin supports the underlying update-phone flow.
- Schema change is additive: `users.phone_number` nullable unique plus `users.phone_number_verified boolean not null default false`. No SQL migration artifact was generated; repo practice remains deliberate lane-guarded Drizzle push.
- Phone endpoints inherit the plugin's rate limit and Hoardr adds stricter custom send/verify limits. Twilio Verify remains the outer anti-fraud/OTP-expiry authority.
- Web keeps its deliberate interim localStorage bearer session model; phone verify stores the returned token there. Native uses the canonical Better Auth Expo cookie/SecureStore transport.

Founder provisioning/verification sequence (not done by the agent; no Twilio credentials existed locally):

1. Create lane-distinct Twilio Verify services and API keys. Prefer lane-distinct Twilio subaccounts; sharing the top-level account control plane is acceptable only as the documented AGENTS.md exception, never sharing Verify services or API secrets.
2. Fill all four values in `env/dev.env` (and later `env/prod.env`): `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_VERIFY_SERVICE_SID`. Leave all four unset to keep the feature disabled.
3. Add the same server-only values to the corresponding Vercel API project environment. They must never become `EXPO_PUBLIC_*` or EAS app variables.
4. Apply the additive schema shape in dev: `pnpm db:push:dev` (inspect the generated plan before accepting; do not use `--force` for ordinary evolution).
5. Deploy the dev API through `pnpm deploy:api:dev`, then verify `https://api.dev.hoardr.free/v1/identity/public/auth-capabilities` reports `methods.phoneNumber=true`.
6. Physical-device test: chooser shows **Continue with phone**; a real phone receives the SMS; wrong code fails; correct code creates/opens the account; force quit preserves the session; onboarding pending-want conversion still lands on `/wants`; email and Google remain unchanged.

Delegate verification for this increment is compile/unit/web-export level only. The earlier `Failed to initialize database adapter` smoke failure was traced to the smoke harness, not the production wiring: a direct Better Auth smoke using the real Drizzle adapter factory initialized the context successfully with plugins `phone-number`, `expo`, `bearer`, `jwt`, `oauth-provider`, and `cimd` (the seeded-resource lookup separately warned because the smoke database credentials were intentionally fake). Full gates after implementation: `pnpm check:types` PASS, `pnpm --filter @hoardr/mobile lint` PASS, `pnpm export:web:dev` PASS, `pnpm test:unit` PASS (213 passed, 1 skipped), and `pnpm check:boundaries` PASS. Live SMS and device behavior are explicitly unproven until the founder provisions Twilio and runs the matrix above.

### Conservative completion assessment

Steps 1–3 have substantial foundations landed and all delegate gates are green, but this plan is **not honestly complete** without the device matrix and the listed polish/outbox/registry gaps. Do not mark §8 satisfied from typecheck/export alone.
