# Plan 20 — Mobile Thonk Structure: Routes-as-Pointers + Component Layers

**Status:** LANDED 2026-12-09 — all 5 phases executed in one pass; verification evidence in §10.
**Scope:** `apps/mobile` only. Zero API, contract, DB, or web changes.
**Native build impact:** **None.** Pure JS/TS file moves and re-exports — OTA-compatible, no new packages, no config plugins.
**Convention source:** `~/Documents/Thonked/thonk` (Thonk Different — same Expo Router + SDK lineage); the adopted rule subset is already codified in `apps/mobile/AGENTS.md` → **App structure (thonk convention)**.
**Behavior contract:** **No runtime behavior change.** Same routes, same screens, same guards, same bundle output. This is an ownership/layout refactor only.

---

## 0. Why this plan exists

`src/app/` currently holds ~1,650 lines of real screen JSX/logic inside route files (largest: `onboarding.tsx` 741, `scout.tsx` 544, `index.tsx` 453, `exchange/[claimId].tsx` 404). Thonk keeps route files as one-line pointers so that:

1. **Screens are components** — they can be imported, composed, and tested without the router, and a second route surface (e.g. guest vs authed detail) can point at the same page.
2. **`src/app/` is a routing table, not a codebase** — the file tree tells you navigation, `src/components/` tells you UI.
3. **Platform divergence is file-level** — `Foo.ios.tsx` / `Foo.android.tsx` / `Foo.web.tsx` extension variants resolved by Metro, never `Platform.OS` branches. Hoardr already has **zero** `Platform.OS`/`Platform.select` calls in `src/` and 13 variant files; this plan makes that the law rather than the accident.

---

## 1. Target structure

```text
apps/mobile/src/
  app/                          # ROUTES ONLY — no screen JSX, no screen logic
    _layout.tsx                 # navigator config + provider composition (may delegate to layout/)
    (guest)/_layout.tsx
    (guest)/onboarding.tsx      # → export { default } from "@/components/pages/onboarding/OnboardingPage";
    (guest)/sign-in.tsx         # → pages/auth/SignInPage
    (guest)/listing/[id].tsx    # → pages/listing/ListingDetailPage
    (authed)/_layout.tsx
    (authed)/post-onboarding.tsx      # → pages/onboarding/PostOnboardingPage
    (authed)/agent-keys.tsx           # → pages/settings/AgentKeysPage
    (authed)/(tabs)/_layout.tsx
    (authed)/(tabs)/(index,projects,inbox,settings)/
      _layout.tsx               # shared per-tab Stack config (stays)
      index.tsx                 # → pages/finds/FindsPage
      projects.tsx              # → pages/projects/ProjectsPage
      inbox.tsx                 # → pages/inbox/InboxPage
      settings.tsx              # → pages/settings/SettingsPage
      give.tsx                  # → pages/give/GivePage
      post.tsx                  # → pages/post/PostPage
      scout.tsx                 # → pages/scout/ScoutPage
      listing/[id].tsx          # → pages/listing/ListingDetailPage (same page as guest)
      project/[id].tsx          # → pages/projects/ProjectPage
      project/new.tsx           # → pages/projects/NewProjectPage
      exchange/[claimId].tsx    # → pages/exchange/ExchangePage

  components/
    pages/                      # full screens, PascalCase, *Page suffix
      finds/FindsPage.tsx
      projects/{ProjectsPage,ProjectPage,NewProjectPage}.tsx
      inbox/InboxPage.tsx
      settings/{SettingsPage,AgentKeysPage}.tsx
      give/GivePage.tsx
      post/PostPage.tsx
      scout/ScoutPage.tsx
      exchange/ExchangePage.tsx
      listing/ListingDetailPage.tsx
      auth/SignInPage.tsx
      onboarding/{OnboardingPage,PostOnboardingPage}.tsx
    ui/                         # primitives only — buttons, fields, empty states, pile photos
    auth/                       # auth-chooser, auth-item-pile, email/phone forms
    post/                       # PostForm + shared bits
    setup/                      # SetupForm + shared bits (post-onboarding)
    listing/                    # listing-detail machinery (if split from the page)
    layout/                     # navigator-level chrome (providers, header buttons)

  lib/                          # UNCHANGED — stays flat; hooks, stores, api, utils
```

### Layer rules (binding after this lands)

- **`src/app/` route files contain exactly one statement**: `export { default } from "@/components/pages/<area>/<Name>Page";` — plus `unstable_settings`/anchor exports only where Expo Router requires them (currently none on leaf screens; they live on `_layout.tsx`, which is allowed to keep real navigator JSX).
- **Dynamic params move into the page.** A pointer route cannot pass props, so `ListingDetailPage`, `ProjectPage`, `ExchangePage` call `useLocalSearchParams` internally. This also collapses the guest/authed `listing/[id]` pair onto one page file — today they already share `ListingDetailScreen`.
- **`components/pages/`** — one folder per route area, `*Page.tsx` naming. Screen-private sub-components live beside their page (e.g. `pages/settings/components/` only when a page gets too big).
- **`components/ui/`** — reusable primitives; `components/<feature>/` — cross-screen feature surfaces; `components/layout/` — navigator chrome. Nothing imports a page from another page except through composition.
- **Platform differences = extension variants.** `Foo.ios.tsx`, `Foo.android.tsx`, `Foo.web.tsx`, `Foo.native.tsx`. Base `.tsx` is the shared/default implementation; create a variant only when a real divergence exists — never ship empty triads. `Platform.OS`/`Platform.select` in `src/` remains at zero; lint-visible violation.
- **PascalCase file names** for all component files (`.tsx` under `components/`). `lib/` keeps its existing kebab-case.
- **`lib/` stays flat** — no `hooks/`/`stores/`/`services/` split (thonk has them; we deliberately don't — see §5).

---

## 2. Route → page mapping (the whole `src/app/` diff)

| Route file | Lines | Becomes | Target page |
|---|---|---|---|
| `_layout.tsx` | 65 | unchanged shape | — (navigator config; may delegate provider tree to `layout/AppProviders`) |
| `(guest)/_layout.tsx` | 46 | unchanged | — |
| `(guest)/onboarding.tsx` | 741 | pointer | `pages/onboarding/OnboardingPage.tsx` |
| `(guest)/sign-in.tsx` | 206 | pointer | `pages/auth/SignInPage.tsx` |
| `(guest)/listing/[id].tsx` | 10 | pointer | `pages/listing/ListingDetailPage.tsx` |
| `(authed)/_layout.tsx` | 60 | unchanged | — (auth guard + Stack.Protected stays) |
| `(authed)/post-onboarding.tsx` | 353 | pointer | `pages/onboarding/PostOnboardingPage.tsx` |
| `(authed)/agent-keys.tsx` | 204 | pointer | `pages/settings/AgentKeysPage.tsx` |
| `(authed)/(tabs)/_layout.tsx` | 34 | unchanged | — (NativeTabs config) |
| `(i,p,i,s)/_layout.tsx` | 92 | unchanged | — (shared Stack + `unstable_settings` anchor map) |
| `(i,p,i,s)/index.tsx` | 453 | pointer | `pages/finds/FindsPage.tsx` |
| `(i,p,i,s)/projects.tsx` | 237 | pointer | `pages/projects/ProjectsPage.tsx` |
| `(i,p,i,s)/inbox.tsx` | 243 | pointer | `pages/inbox/InboxPage.tsx` |
| `(i,p,i,s)/settings.tsx` | 267 | pointer | `pages/settings/SettingsPage.tsx` |
| `(i,p,i,s)/give.tsx` | 287 | pointer | `pages/give/GivePage.tsx` |
| `(i,p,i,s)/post.tsx` | 167 | pointer | `pages/post/PostPage.tsx` |
| `(i,p,i,s)/scout.tsx` | 544 | pointer | `pages/scout/ScoutPage.tsx` |
| `(i,p,i,s)/listing/[id].tsx` | 9 | pointer | `pages/listing/ListingDetailPage.tsx` |
| `(i,p,i,s)/project/[id].tsx` | 250 | pointer | `pages/projects/ProjectPage.tsx` |
| `(i,p,i,s)/project/new.tsx` | 344 | pointer | `pages/projects/NewProjectPage.tsx` |
| `(i,p,i,s)/exchange/[claimId].tsx` | 404 | pointer | `pages/exchange/ExchangePage.tsx` |

15 screens → 12 page files (the two `listing/[id]` routes share one page). ~1,400 screen-lines move to `components/pages/`; ~290 lines of navigator config stays in `src/app/`.

## 3. Existing components → new layers + PascalCase

| Today (`src/components/`) | Target | Layer |
|---|---|---|
| `controls.tsx` | `ui/Controls.tsx` | ui |
| `native-back-button.{,ios,android}.tsx` | `ui/NativeBackButton.{tsx,ios.tsx,android.tsx}` | ui |
| `native-empty-state.{,ios}.tsx` | `ui/NativeEmptyState.{tsx,ios.tsx}` | ui |
| `native-locate-button.{,ios}.tsx` | `ui/NativeLocateButton.{tsx,ios.tsx}` | ui |
| `native-plus-button.{,ios}.tsx` | `ui/NativePlusButton.{tsx,ios.tsx}` | ui |
| `native-remove-button.{,ios}.tsx` | `ui/NativeRemoveButton.{tsx,ios.tsx}` | ui |
| `auth-pile-photo.{,web}.tsx` | `ui/AuthPilePhoto.{tsx,web.tsx}` | ui |
| `share-listing-button.tsx` | `layout/ShareListingButton.tsx` | layout (header chrome) |
| `auth-chooser.tsx` | `auth/AuthChooser.tsx` | auth |
| `auth-item-pile.tsx` | `auth/AuthItemPile.tsx` | auth |
| `email-auth-form.tsx` | `auth/EmailAuthForm.tsx` | auth |
| `phone-auth-form.tsx` | `auth/PhoneAuthForm.tsx` | auth |
| `sign-in-form.{,ios}.tsx` | **deleted** — already 2-line re-exports of `email-auth-form`; update the two import sites | — |
| `post-form{,-shared}{,.ios}.tsx` | `post/PostForm.{tsx,ios.tsx}` + `post/PostFormShared.tsx` | post |
| `setup-form{,-shared}.tsx` | `setup/SetupForm.tsx` + `setup/SetupFormShared.tsx` | setup |
| `listing-detail-screen.tsx` | `pages/listing/ListingDetailPage.tsx` (absorbed as the page) | pages |

Named exports keep their names; only paths change. Import sites: all `@/components/<kebab>` imports in `src/app`, `src/components`, `src/lib` get rewritten to the new PascalCase paths (mechanical; ~25 import sites).

## 4. Platform-variant policy

- **Resolution order** (Metro): `Foo.ios.tsx` → `Foo.native.tsx` → `Foo.tsx` on iOS; `Foo.web.tsx` → `Foo.tsx` on web.
- **Where variants already exist** (keep, rename per §3): `post-form.ios`, the four `native-*-button.ios`, `native-back-button.{ios,android}`, `auth-pile-photo.web`, `sign-in-form.ios`.
- **New variants:** created on demand when iOS/Android/web genuinely diverge — candidates already visible: `FindsPage` (headerTransparent scroll behavior is iOS-specific), `GivePage`/`PostPage` (formSheet detents are iOS-only; Android gets plain modal), `ExchangePage` (keyboard handling), `OnboardingPage` (slide carousel). Do **not** pre-create them.
- **The `sign-in-form` precedent dies** — today `sign-in-form.ios.tsx` is a 2-line re-export shim. Variants must hold real platform code or not exist.

## 5. What we deliberately do NOT take from thonk

- **No `hooks/` `stores/` `services/` `contexts/` `utils/` `styles/` split.** `src/lib/` stays one flat directory (56 files). Thonk's multi-directory non-UI layout is a bigger repo's solution; ours is a monorepo app where `@hoardr/*` packages already carry the design system.
- **No `app/api/*+api.ts` routes.** ADR-1: `apps/api` on Vercel is the only backend.
- **No `components/harness-v2/`-scale feature dir** until a feature actually needs 100+ files.
- **No web-only page tree** (`pages/marketing/`, `download.tsx`) — the marketing surface is `apps/web`, not the mobile app.
- **`__tests__/` colocation** under components is allowed but not required; repo test convention lives in `packages/`/`apps/api` today.

## 6. Execution order

Work in five phases; each phase ends with gates green before the next starts. Commit per phase so every diff is reviewable and bisectable.

- **P0 — Scaffolding + moves-only.** Create `components/{pages,ui,layout,auth,post,setup}/`. `git mv` all non-page components to their §3 targets (kebab→PascalCase rename in the same commit), rewrite all `@/components/*` import sites. No route changes yet — screens still live in `src/app/`. Gates: `tsc --noEmit`, lint.
- **P1 — Guest pages.** `(guest)/onboarding` → `OnboardingPage`, `sign-in` → `SignInPage`, both `listing/[id]` → `ListingDetailPage` (param read moves inside the page). Gates: typecheck, lint, web smoke (`export:dev` + dev server).
- **P2 — Tab pages.** The four tab roots + `scout`/`give`/`post`/`project/*`/`exchange/*`. Largest diff; do it in route-tree order (index → projects → inbox → settings → sheets). Gates: typecheck, lint.
- **P3 — Authed non-tab pages.** `post-onboarding` → `PostOnboardingPage`, `agent-keys` → `AgentKeysPage`; delete `sign-in-form.*` shims. Gates: typecheck, lint, `pnpm check:types` root.
- **P4 — Sweep + freeze.** Grep gate: zero `export default function` in `src/app` outside `_layout.tsx`; zero `Platform.OS` in `src/`; every `src/app` leaf file is a single re-export line. Update `plans/README.md` status.

Per-screen mechanical recipe (identical for all 15):

1. `git mv` the route file to its `pages/<area>/<Name>Page.tsx` target; rename default export function to `<Name>Page`.
2. If the route read `useLocalSearchParams` for props, move that read inside the page (`[id]`/`[claimId]` cases).
3. Write the pointer route: `export { default } from "@/components/pages/<area>/<Name>Page";`
4. Fix imports inside the moved file (`../components/…` → `@/components/…`).
5. `npx @expo/agent-cli typecheck` before the next file.

## 7. Verification

- `npx tsc --noEmit` (apps/mobile) and `pnpm check:types` (root) — required after every phase.
- `npx @expo/agent-cli lint`.
- **Route-diff proof:** regenerate Expo Router typed routes before/after and diff the route list — must be identical (same set of public paths, same anchors).
- `npm run export:dev` + `node scripts/devLane.js audit dist-dev dev` — web bundle builds and is dev-lane clean (proves pages resolve on the web lane too).
- `pnpm check:boundaries` — confirms no mobile file reached outside its ownership glob.
- Manual smoke on physical device per AGENTS.md device rules (no local sims): sign-in sheet, onboarding, four tabs, listing detail from both guest and authed routes, exchange room, give/post sheets.

## 8. Risks / gotchas

- **Shared-route group `(index,projects,inbox,settings)`** — pointer routes work identically per segment; no special handling needed, but `_layout.tsx`'s `unstable_settings` anchor map must not move into a page.
- **`useLocalSearchParams` inside pages** — pages render inside the navigator so the hook resolves normally; keep the guest+authed `listing/[id]` unification (one page, two routes).
- **Import churn** — `@/components/*` renames touch ~25 sites; do the rename in P0's single commit so later phases don't fight stale paths.
- **Dead-route check** — `(authed)/_layout.tsx` references `name="chat"` but no `chat.tsx` exists; confirm intentional (Plan 19 replaced it with `scout.tsx`) and remove the stale `Stack.Screen` while touching that file.
- **`export const unstable_settings` / `export const screenOptions`** must stay in `src/app/` files (router reads them from route modules, not pages).

## 9. Non-goals

- No visual/UX changes, no copy changes, no navigation changes.
- No `lib/` reorganization, no new dependencies, no test framework additions.
- No restructuring of `apps/web` or `apps/api`.
- No `.ios/.android/.web` pre-creation — variants appear only when a real divergence lands.

## 10. Landed verification record (2026-12-09)

Executed on `feature/judge-catalog-m1` over the user's uncommitted WIP (changes left uncommitted for maintainer review).

- `npx tsc --noEmit` (apps/mobile): clean after every phase.
- `pnpm check:types` (root turbo): **11/11 packages pass**.
- `npx expo lint` + `npx eslint "apps/mobile/**"`: clean.
- `node scripts/lane/check-platform-variants.mjs`: **passed files=122** — also forced a pre-existing fix: four `src/lib` variant families had `.ts` fallbacks (`device-location`, `share-listing`, `strictness-store`, `taste-signals`), renamed to `.tsx` (the gate bans `.ts` fallbacks; Metro can shadow `.web.tsx`).
- `check-boundary-negative.mjs` + `check-ci-secrets.mjs`: passed.
- `pnpm export:web:dev`: **full bundle success** — all 16 route chunks emitted; first run caught broken relative `require("../../assets/…")` paths in 4 moved files, fixed to the `@/assets/` alias (a latent fragility the move exposed).
- `node scripts/lane/audit-artifacts.js dev`: passed (935 artifact files).
- Structural gates: `Platform.OS`/`Platform.select` count in `src/` = **0**; every `src/app` leaf file is a single-line `export { default }` pointer; zero `export default function` outside `_layout.tsx`.
- Stale `chat` Stack.Screen removed from `(authed)/_layout.tsx` (dead route — Plan 19 replaced it with `scout`).
- `components/` final shape: `pages/` 15 pages in 11 areas · `ui/` 14 · `auth/` 4 · `post/` 3 · `setup/` 2 · `finds/` 2 · `layout/` 1 — all PascalCase.
- **iOS Metro export** (`expo export --platform ios`, dev.env, throwaway `/tmp` artifact): **bundled 2,397 modules clean** — proves `.ios`/`.native` variant resolution; distinctive page strings verified present in the Hermes bundle.
- **DS-7 token ratchet updated** (`tests/unit/tokens.test.ts`): `legacyMobileStaticColorTokenUsage` rebased to the new page paths with actual current counts (was keyed to old route-file paths).
- **Known pre-existing failures outside scope (all predate the refactor, all in user WIP/committed files this plan doesn't own):**
  - `dependency-cruiser`: circular import `packages/core/judge/live-replay.ts ↔ service.ts` (uncommitted WIP).
  - `tokens.test.ts` hardcoded-token scan: `src/lib/openui/library.tsx` (committed WIP, 22 findings).
  - `catalog.test.ts` ×3: taxonomy count drift (uncommitted catalog WIP on this branch).
- **Device smoke not run** (no local sims per repo rules) — physical-device pass is the maintainer's.
