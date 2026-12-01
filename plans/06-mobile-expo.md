# Plan 06 — Mobile Client (Expo) (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2), `ARCHITECTURE.md` (§3–§6)

---

## Objective

Build the thin Expo (React Native) recipient & giver mobile client consuming exclusively the typed HTTP client generated from `packages/contracts`, with TanStack Query + SSE/push invalidation, zero local domain logic, and offline mock-server fixtures so UI develops independently of backend readiness.

---

## Exclusive Write Ownership

- `apps/mobile/**`

## Read-Only Dependencies

- `packages/contracts/**` (generated typed client + Zod types + OpenAPI mock fixtures)

## Do Not Touch

- `packages/core/**`, `packages/db/**`, `apps/api/**`, `apps/web/**`, `apps/worker/**`, `apps/actors/**`, or root `package.json`.

---

## Deliverables

0. **Official Expo SDK Conventions (Invoke Installed Skills First)**
   - Before writing code, load the official installed Expo skills (`expo-overview`, `expo-project-structure`, `expo-router`, `expo-data-fetching`, `expo-native-ui`, `expo-ui`, `eas-simulator`).
   - Add any Expo/RN package strictly with `pnpm expo install <pkg>` — never raw `pnpm add`.
   - Use Expo Router (`src/app/_layout.tsx`), `@better-auth/expo` + `expo-secure-store`, `expo-linking` for universal links, `expo-notifications` for push, and `@expo/ui` for native sheets/pickers/toggles where available (with `FlatList`/`FlashList` for virtualized feeds).
1. **Client State & Sync Layer (`apps/mobile/src/lib/`)**
   - Typed API client wrapper with `@better-auth/expo` + `expo-secure-store` session handling and automatic `idempotencyKey` generation on mutating calls (`claim`, `approve`, `pass`, `sendMessage`, `postListing`).
   - TanStack Query hooks paired with lightweight SSE invalidation listener + `expo-notifications` push handler (invalidates affected query keys on event or foreground reconnect — no custom replica state machine).
   - Offline mock API adapter generated from `packages/contracts` schemas so every screen runs and tests deterministically without live backend services.
2. **Core Recipient Screens (`apps/mobile/src/app/`)**
   - **Keeper Feed:** Top scan summary banner (`"94 scanned · 3 worth your time"`), keeper cards showing photo, distance, estimated comp value, one-sentence worth explanation, and `verifiedAt` freshness badge.
   - **Receipt Drawer:** Expandable auditable receipt showing typed battery answers, veto checks passed, and source attribution.
   - **One-Tap Claim & Approval Flow:**
     - Scraped physical listings: shows verified external deep-link + copyable prefilled message + `"I claimed it / Still looking"` confirmation loop.
     - First-party listings: opens native DM thread inside the inbox.
     - Pending agent approvals: one-tap approve/reject card for physical items an external agent matched.
   - **Wants Manager:** Create, pause, edit strictness, or withdraw standing wants (and see wants declared by connected personal agents).
   - **Inbox & Hoard History:** Native first-party DM threads + claimed items list.
3. **First-Party Giver Composer (`apps/mobile/src/app/post/`)**
   - Photo capture/upload (via presigned R2 URL) → AI-prefilled draft form → publish structured first-party listing, plus quick `"Still available?"` push response action.
4. **Widgets & Build Profiles**
   - Home-screen widget scaffold (`"N scanned · M gems nearby"`).
   - `eas.json` configured with a `simulator` build profile (iOS `.app` / Android APK) and `.env.eas-simulator` gitignored.

---

## Definition of Done

- [ ] `apps/mobile` imports **zero** code from `packages/core` or `packages/db` (`pnpm check:boundaries` passes).
- [ ] All core user flows render cleanly against offline contract fixtures: keeper feed, receipt view, want creation, pass/claim, scraped deep-link flow, approval card, DM thread, and giver draft composer.
- [ ] `pnpm check:types` and mobile unit/component tests pass offline.
- [ ] Simulator verification flow (`pnpm verify:mobile` via local `simctl`/`adb` or EAS Simulator) captures screenshots/recording of the keeper → receipt → claim happy path.
