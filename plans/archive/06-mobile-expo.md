# Plan 06 — Mobile Client (Expo) (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2), `ARCHITECTURE.md` (§3–§6, ADR-3, ADR-7), `docs/archive/EXPO_APP_GATE_AUTH.md` (app-gate, session-transport, and universal-link research), `UI_GUIDELINES.md` (canonical for ALL in-product UI: tokens, keeper cards, receipts, tier naming, mascot usage — do not restate or reinvent)

---

## Objective

Build the thin Expo (React Native) recipient & giver mobile client consuming exclusively the typed HTTP client generated from `packages/contracts`, with TanStack Query + Expo Push / foreground refetch invalidation (no persistent mobile SSE), zero local domain logic, and offline mock-server fixtures so UI develops independently of backend readiness.

---

## Exclusive Write Ownership

- `apps/mobile/**`

## Read-Only Dependencies

- `packages/contracts/**` (generated typed client + Zod types + OpenAPI mock fixtures)<br>`packages/brand/**` (design tokens, fonts, mascot assets)

## Do Not Touch

- `packages/core/**`, `packages/db/**`, `apps/api/**`, `apps/web/**`, `apps/worker/**`, `apps/actors/**`, or root `package.json`.

---

## Deliverables

0. **Official Expo SDK Conventions (Invoke Installed Skills First)**
   - Before writing code, load the official installed Expo skills (`expo-overview`, `expo-project-structure`, `expo-router`, `expo-data-fetching`, `expo-native-ui`, `expo-ui`, `eas-simulator`).
   - Add any Expo/RN package strictly with `pnpm expo install <pkg>` — never raw `pnpm add`.
   - Use Expo Router (`src/app/_layout.tsx`), `@better-auth/expo` + `expo-secure-store`, `expo-linking` for universal links, `expo-notifications` for push, and `@expo/ui` for native sheets/pickers/toggles where available (with `FlatList`/`FlashList` for virtualized feeds).
1. **Client State & Sync Layer (`apps/mobile/src/lib/`)**
   - **Root session gate (read [`docs/archive/EXPO_APP_GATE_AUTH.md`](../docs/archive/EXPO_APP_GATE_AUTH.md) first — it is the research authority for this deliverable):** implement the root navigator gate with a session provider + `Stack.Protected` instead of per-screen ad-hoc signed-in branching. The gate must distinguish **three states — loading/unknown, authenticated, unauthenticated** — because `expo-secure-store`/Better Auth rehydration is asynchronous (async since Better Auth 1.7): while rehydration is pending the gate holds a splash/loading state and must never treat "unknown" as "unauthenticated" (valid users would bounce to sign-in on every cold start/deep link).
   - **Deep-link intent preservation:** when an unauthenticated user deep-links into a protected route, the intended destination must survive the sign-in round trip and restore afterward — `Stack.Protected` alone does not provide this; design it as an explicit product flow.
   - **Client gate ≠ security boundary:** `Stack.Protected` is navigation hygiene only; `apps/api`'s sender gate remains the sole enforcement authority. Never treat hidden screens as hidden data.
   - **Session-transport contract is a precondition, not an implementation detail:** the open `x-hoardr-session-token` vs Better Auth cookie-model decision recorded in `DECISIONS.md` must be resolved before or at the start of this deliverable — do not build more client surface on an accidental default. Whichever model wins, native storage is `expo-secure-store` (never the current in-memory `Map`, which loses sessions on every restart).
   - Typed API client wrapper with `@better-auth/expo` + `expo-secure-store` session handling and automatic `idempotencyKey` generation on mutating calls (`claim`, `approve`, `pass`, `postExchangeTurn`, `postListing`).
   - TanStack Query hooks paired with `expo-notifications` push handler + AppState foreground refetch (invalidates affected query keys when a keeper alert, approval prompt, or exchange turn push arrives — no persistent mobile SSE socket or custom replica state machine).
   - Offline mock API adapter generated from `packages/contracts` schemas so every screen runs and tests deterministically without live backend services.
2. **Core Recipient Screens (`apps/mobile/src/app/`)**
   - **Keeper Feed:** Top scan summary banner (`"94 scanned · 3 worth your time"`), keeper cards showing photo, distance, estimated fair value (plus price badge when `ask_price_cents > 0`), one-sentence worth explanation, and `verifiedAt` freshness badge.
   - **Receipt Drawer:** Expandable auditable receipt showing typed battery answers, intrinsic valuation/condition grade, veto checks passed, and source attribution.
   - **One-Tap Claim & Approval Flow:**
     - Scraped physical listings: shows verified external deep-link + copyable prefilled message + `"I claimed it / Still looking"` confirmation loop.
     - First-party listings: opens the **typed exchange room** inside the inbox (structured pickup-window proposal/accept chips + countdown lease badge + text notes).
     - Pending agent approvals: one-tap approve/reject card for physical items an external Claude/Grok/bot agent matched on the user's behalf.
   - **Wants Manager:** Create, pause, edit strictness/pickup-window mandate, or withdraw standing wants (and see wants declared by connected external agents).
   - **Inbox & Hoard History:** Native typed exchange threads + claimed items list.
3. **First-Party Giver Composer (`apps/mobile/src/app/post/`)**
   - Photo capture/upload (via presigned R2 URL) → AI-prefilled draft form → publish structured first-party listing, plus quick `"Still available?"` push response action.
4. **Widgets & Build Profiles**
   - Home-screen widget scaffold (`"N scanned · M gems nearby"`).
   - `eas.json` configured with a `simulator` build profile (iOS `.app` / Android APK) and `.env.eas-simulator` gitignored.

---

## Definition of Done

- [ ] `apps/mobile` imports **zero** code from `packages/core` or `packages/db` (`pnpm check:boundaries` passes).
- [ ] All core user flows render cleanly against offline contract fixtures: keeper feed, receipt view, want + mandate creation, pass/claim, scraped deep-link flow, approval card, typed exchange thread, and giver draft composer.
- [ ] The root session gate proves all three states: a valid stored session passes a cold-start protected deep link without bouncing to sign-in (loading state held during rehydration), an unauthenticated deep link lands on sign-in and restores the intended destination after successful sign-in, and sign-in/sign-out transitions show no blank flash or stale-screen flash (upstream SDK behavior reports exist — verify on device, not just types).
- [ ] `pnpm check:types` and mobile unit/component tests pass offline.
- [ ] EAS Cloud simulator verification flow (`pnpm verify:mobile` via **EAS Build (`simulator` profile) + EAS Simulators exclusively** — never local `simctl`/`adb` or local dev builds) captures screenshots/recording of the keeper → receipt → claim happy path.
