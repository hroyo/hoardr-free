# Plan 19 — Mobile Tabs Rethink: Finds + Docked Scout/Give, Projects, Inbox, Settings

**Status:** LANDED — 2026-12-08 spec; tab structure, Scout/OpenUI intake, photo-to-draft, and taste-profile endpoints all live. Designed interactively with the founder.
**Prerequisite baseline:** Plan 11 (auth guards, `(guest)/(authed)` split, `NativeTabs`, offline SQLite + Legend State cache) and Plan 18 (persisted `taste_profiles`, `browseLocalInventory`, 11-tool `agentChatWorkflow` + MCP parity).
**Native build impact:** **Zero new native modules.** Every required Expo package (`@expo/ui`, `expo-router`, `expo-image`, `expo-image-picker`, `expo-image-manipulator`, `expo-location`, `expo-haptics`, `expo-clipboard`, `expo-application`, `expo-sqlite`, `expo-symbols`, `expo-glass-effect`) is already installed in `apps/mobile/package.json`. Entire mobile surface ships as JS-only changes (OTA-compatible).
**Canonical references:** `PRODUCT.md`, `ARCHITECTURE.md`, `UI_GUIDELINES.md`, `docs/TASTE_MATCH_ENGINE.md`, `docs/METERING.md`, `apps/api/src/agent-chat/README.md`, `plans/11-mobile-native-app.md`, `plans/15-hoardr-listing-document.md`.

---

## 0. Why this plan exists

The initial 4-tab shell (`Finds`, `Wants`, `Pickups`, `Inbox`) shipped a functional proof of the free-MVP loop, but its information architecture fights how people actually use Hoardr:

1. **`Finds` is an unfiltered list** with unread notification banners pasted above the feed, a Sign-out button dumped at the bottom, and a manual 6-field `Post` form asking users for decimal latitude/longitude.
2. **`Wants` is a manual CRUD form** with raw coordinate inputs, even though real free-stuff demand happens in **life chapters** (*"I'm moving to San Francisco and need to furnish a studio"*, *"I'm going to be a dad and need baby equipment"*) rather than isolated SKU forms.
3. **`Scout` (`src/app/(authed)/chat.tsx`) is already built and wired to 11 live backend tools** (`browse_local_inventory`, `search_free_stuff`, `declare_want`, `check_matches`, `get_taste_profile`, `update_taste_profile`, `record_match_feedback`, `get_scan_stats`…), yet has **no entry point from any tab**.
4. **`Pickups` and `Inbox` split one operational queue across half the tab bar**, leaving two sparse tabs early on while **Taste profile, Strictness tier (`Chill / Picky / Full Raccoon`), Agent keys (`agent-keys.tsx`), and Account** have nowhere to live.

This plan replaces the 4 tabs with a clean, time-horizon-separated architecture that merges human browsing, quick agent shopping, and chat-generated listing creation into Tab 1, elevates multi-item life projects into Tab 2, unifies operational receipts/pickups into Tab 3, and gives Hoardr's auditable taste & account controls a native Settings home in Tab 4.

---

## 1. Target Information Architecture (4 Tabs)

Every tab owns one distinct job and time horizon:

| # | Tab | Route segment | SF Symbol / Material Icon | Time horizon | Core job |
|---|---|---|---|---|---|
| 1 | **Finds** | `(index)` | `house` / `house.fill` · `home` | Right now | Visual filtered feed (`For you` / `Fresh` + catalog spine chips) + docked **Scout bar** (quick agent search + `📷` chat-generated listing) + header **`+ Give`** button. |
| 2 | **Projects** | `(projects)` | `square.stack` / `square.stack.fill` · `workspaces` | Over weeks | Life-chapter agent workspaces (*SF Studio Move*, *Baby Prep*, *Clear out apartment*): conversational intake → editable blueprint checklist → **`Picks` \| `List` \| `Scout`** per project, plus one-off wants. |
| 3 | **Inbox** | `(inbox)` | `tray` / `tray.fill` · `inbox` | Scheduled & changed | Segmented **`Pickups`** (active claims & giver handoffs) \| **`Alerts`** (match drops, lease updates, receipts), with unread/actionable badge count. |
| 4 | **Settings** | `(settings)` | `gearshape` / `gearshape.fill` · `settings` | Always-on preferences | Native grouped settings: **Taste & Physics** (strictness `Chill / Picky / Full Raccoon`, vehicle/carry/stairs, home area, auditable taste ledger rules), **Agent & MCP keys**, **Notifications**, **Account / Sign out**, and app version/lane build info. |

### Route tree (`apps/mobile/src/app/(authed)/`)

```text
src/app/(authed)/
  _layout.tsx                                   # Auth + post-onboarding Stack.Protected boundary
  post-onboarding.tsx                           # Post-auth area/name/phone setup (redirectTo="/")
  agent-keys.tsx                                # Pushed from Settings (or moved inside shared tab stack)
  (tabs)/
    _layout.tsx                                 # NativeTabs: (index), (projects), (inbox), (settings)
    (index,projects,inbox,settings)/
      _layout.tsx                               # Per-tab native Stack + shared detail & sheet routes
      index.tsx                                 # Tab 1: Finds (Browse + docked Scout/Give bar)
      projects.tsx                              # Tab 2: Projects index + starter templates + one-off wants
      inbox.tsx                                 # Tab 3: Inbox (segmented Pickups | Alerts)
      settings.tsx                              # Tab 4: Settings (Taste & Physics, Agent keys, Account)
      project/[projectId].tsx                   # Project workspace: Picks | List | Scout
      project/new.tsx                           # Form sheet / push: Conversational project intake → Blueprint card
      scout.tsx                                 # Sheet / push: Quick Scout search session (lifted from Tab 1 bar)
      give.tsx                                  # Sheet / push: Camera-first + chat-assisted Listing Draft generator
      post.tsx                                  # Manual fallback editor (reachable from give.tsx "Edit manually")
      exchange/[claimId].tsx                    # Pickup coordination room (unchanged contract)
```

**Route hygiene (per `expo-router` skill):**
- Remove obsolete tab routes `wants.tsx`, `pickups.tsx`, `notifications.tsx`, and the orphaned root `chat.tsx` once migrated — never leave dead route files behind.
- Keep `src/app/(guest)/listing/[id].tsx` as the single shared listing detail route (Plan 11 decision).
- Update deep-link targets in `inbox.tsx` (formerly `notifications.tsx`) and `post-onboarding.tsx`: `/wants` → `/projects`, `/pickups` → `/inbox?segment=pickups`, `/notifications` → `/inbox?segment=alerts`.
- All non-route UI components, hooks, and helpers live in `apps/mobile/src/components/**` and `apps/mobile/src/lib/**` — never co-located in `src/app/`.

---

## 2. Screen-by-Screen Product & Interaction Spec

### 2.1 Tab 1 — Finds (`index.tsx`): Browse + Docked Scout + Chat-to-Give

**Design principle:** Feed-first and fast. Never render chat bubbles inline inside the scrolling photo feed. Browsing and deterministic filtering stay instant; conversational search and photo-to-listing live one tap away in a docked Scout bar (and a top-right `+ Give` toolbar button).

#### Layout & chrome
- **Header (`Stack`):**
  - Title: `hoardr` (large title on iOS, `headerLargeTitleEnabled: true`).
  - Right toolbar: **`Give`** button (`plus` / `camera` SF Symbol) → opens `/give` (chat-assisted photo-to-listing).
  - Native search bar (`Stack.SearchBar`) optional or folded into the docked Scout bar so the screen does not show two competing text inputs. **Decision:** remove `Stack.SearchBar` from `index.tsx` and make the **docked Scout bar** at the bottom of `index.tsx` (above the tab bar) the single unified entry for keyword/natural-language search, agent shopping, and camera-to-give.
- **Top controls (below header, above cards):**
  1. **Lens segmented pill:** `For you` (taste-ranked keepers) | `Fresh` (newest verified keepers from `browseLocalInventory`).
  2. **Horizontal filter chip rail** (driven by `CatalogCanonicalCategory`, `CatalogMaterial`, `CatalogSizeClass`, and distance — zero free-text coordinate inputs):
     - Category: `All`, `Furniture`, `Baby & Kids`, `Home Goods`, `Tools & Outdoor`, `Appliances`, `Electronics`, `Materials`
       - Mapping UI labels to spine prefixes: `Furniture` → `furniture.*` (`furniture.seating`, `furniture.sleeping`, `furniture.storage`, `furniture.surface`); `Baby & Kids` → `baby_kids`; `Home Goods` → `home_goods`; `Tools & Outdoor` → `outdoor`; `Appliances` → `appliance`; `Electronics` → `electronics`; `Materials` → `materials`.
     - Physics / Fit: `Fits my car` (caps `maxSizeClass` from the user's `taste_profiles.physicsJson` vehicle, defaulting to `car_fit`), `Hand carry` (`hand_carry`).
     - Material: `Solid wood`, `Metal`, `Fabric`.
     - Distance: `< 5 km`, `< 15 km` (uses stored home area lat/lng from `taste_profiles` / user area, or prompts once for approximate area via `readApproximateArea()`).
     - Active filter count + `Reset` chip when any filter is active.
  3. **Compact sift strip (monospace tabular figures):** e.g. `94 scanned · 12 keepers near Mission` (from `/v1/judge/scan-stats` or cached count, rendered on solid fill per `UI_GUIDELINES.md`).
- **Feed cards (FlatList / FlashList, NOT ScrollView `.map`):**
  - Full-bleed `4:3` `expo-image` with `thumbhash` / `dominantHex` placeholder.
  - Title + `FREE` chip.
  - Judge/freshness receipt line in `functionalMono`: `Verified 14m ago · 1.4 km · fits car · solid wood`.
  - Tap card → `/listing/[id]` (with `Link.Preview` + `Link.Menu` context actions on iOS: `Open`, `Pass — not my style`, `Pass — too big/far`, `Save to project…`, `Share`).
  - **Removed from Tab 1:** unread notification cards (belong in Tab 3 `Inbox`) and `Signed in as ... / Sign out` footer (belongs in Tab 4 `Settings`).
- **Docked Scout bar (bottom, floating above tab bar; glass chrome permitted on bar container per `UI_GUIDELINES.md`, solid fills inside sheets):**
  - Left button: **`📷`** (opens `/give` directly to camera/photo picker → chat-generated listing draft).
  - Center pressable input: `"Ask Hoardr or snap to give…"` (tap opens `/scout` sheet with keyboard focused; starter chips inside `/scout`: `What's good today?`, `Fits in my car`, `Start a project`, `Post a photo`).
  - Right button: Send / Mic-future icon.

#### Quick Scout sheet (`scout.tsx`)
Reuses and upgrades the existing SSE client (`streamAgentChat` + `agentChatWorkflow`):
- Opens as a `formSheet` (or pushed screen) with a clean `✕` back to browsing.
- Streams **inline interactive artifacts**, not walls of text:
  - **Keeper Cards (`match` / `listing` events):** Photo, title, `FREE`, fit %, distance, worth receipt, **`Open`**, **`Pass`** (opens 1-tap `MatchPassReason` sheet: *Not my style*, *Too far or heavy*, *Bad condition*, *Already have*), and **`Add to project`**.
  - **Want Artifact Card:** emitted when Scout calls `declare_want` — shows query, area, strictness tier, `Edit` / `Pause`.
  - **Taste Rule Pill:** emitted when Scout calls `update_taste_profile` — shows e.g. `Saved rule: compact car, no flatpack · Undo`.
  - **Project Handoff Card:** when a user describes a multi-item goal in Quick Scout (*"I'm moving to SF and need to furnish a studio"*), Scout emits a `project_suggestion` card with **`Start project →`** that navigates straight into `/project/new` pre-seeded with the prompt.
- Resumes the user's latest non-project general thread (`GET /v1/agent/chat/threads/latest?kind=general`) with a `+ New chat` button in the header.

#### Chat-generated Give (`give.tsx`) — Photo + Chat → Editable Listing Draft Card
Replaces the 6-field manual form (`post.tsx`) as the primary posting path while keeping `post.tsx` reachable as an escape hatch:
1. **Capture step (fast entry):**
   - Immediately offers **`Take photo`** / **`Choose photos (up to 4)`** + optional 1-line note (*"solid oak side table on my porch in Mission, tiny scratch on top, pickup before 6pm"*).
   - Compresses via `expo-image-manipulator` (1280px max, JPEG 0.72) and uploads immediately via existing `uploadListingPhoto`, while reading approximate area (`readApproximateArea()`).
2. **Drafting step (model drafts, human confirms):**
   - Calls `POST /v1/supply/draft-from-photos` with `{ photoIds, note?, neighborhood?, latitude?, longitude?, previousDraft?, refinementMessage? }`.
   - Backend runs a single metered multimodal vision call (AI Gateway model, recorded per `docs/METERING.md`) over the `model.jpg` renditions of the uploaded `photoIds` + user note, returning a strict Zod-validated `ListingDraft`:
     ```ts
     {
       title: string;
       description: string;
       canonicalCategory: CatalogCanonicalCategory;
       subcategory?: CatalogSubcategory;
       conditionGrade: ConditionGrade;
       sizeClass: CatalogSizeClass;       // hand_carry | car_fit | truck_required
       carryCrew: CatalogCarryCrew;       // one_person | two_person | crew_or_movers
       material?: CatalogMaterial;
       neighborhood?: string;
       pickupWindowHint?: string;
       caveats: string[];                 // honest defects spotted in photo ("minor scratch on corner")
       assistantReply: string;            // 1-2 short sentences in Hoardr's voice
     }
     ```
   - Renders an **interactive Listing Draft Card** inside the Give chat stream:
     - Photo strip (`+` to add more photos, `×` to remove)
     - Every extracted field (`Title`, `Category`, `Condition`, `Carry size`, `Neighborhood`, `Description`) is **tappable to edit inline** (respecting `UI_GUIDELINES.md`: *"Show extracted title/category/condition as editable fields"*).
     - Below the card: lightweight chat composer (*"actually it's walnut, pickup Saturday morning only"*) — sending calls `draft-from-photos` with `previousDraft` + `refinementMessage` and patches the draft card in place.
3. **Confirm & Publish step (explicit human authority):**
   - Single primary button: **`Post for free`**.
   - Shows a deliberate confirmation beat (`motion-base`, `UI_GUIDELINES.md`) while calling existing `POST /v1/supply/commands/create-listing` with `photoIds` and the human-confirmed fields (`author_declared` provenance per Plan 15 — the listing still enters the normal judge pipeline honestly).
   - On success: haptic feedback + navigate to `/listing/[id]`.

---

### 2.2 Tab 2 — Projects (`projects.tsx` + `project/[projectId].tsx` + `project/new.tsx`)

**Core concept:** A **Project** is a life-chapter container (`want_bundles` row) owning:
- a shared **brief** (title, goal, approximate area + radius, strictness tier `Chill / Picky / Full Raccoon`, shared aesthetic/physics constraints, optional target date),
- a **checklist of real `Want` rows** linked via the existing `wants.bundle_id` column,
- **one durable `agentChatWorkflow` thread** (`projects.thread_id`) scoped to that project.

Because every checklist item is a first-class `Want`, the existing demand-embedding, match-search, worth-scoring, stale-sweep, and alert pipelines work with zero duplication.

#### Tab Root (`projects.tsx`)
- **Header:** Title `Projects`, right toolbar `+` button (`plus`) → opens `/project/new`.
- **Active Project Cards:**
  - Title + progress pill (`3 / 8 found`, `functionalMono`, tabular numerals) + visual progress bar.
  - Brief subtitle: `Mission, SF · 10 km · Picky 🐾🐾`.
  - Live drop summary: `● 4 new picks (Desk, Lamp, Rug)` with up to 3 square photo thumbnails of top unreviewed matches, OR `Watching 5 items · 112 scanned` when quiet.
  - Tap card → `/project/[projectId]`.
- **One-off Wants collapsible section** (`wants` where `bundleId IS NULL`):
  - Keeps standalone wants created from Quick Scout or legacy accounts visible and editable (pause/resume, tap to view matches, or "Move into a project").
- **Empty state / Starter shelf (always accessible at bottom or when 0 projects):**
  - Prompt: `"What are you putting together?"`
  - 1-tap starter templates that pre-seed `/project/new`:
    - **Furnish a place** (*"Moving into a new apartment or studio"*)
    - **New baby** (*"Crib, stroller, carrier, and nursery gear"*)
    - **Home office** (*"Desk, ergonomic chair, monitor, lighting"*)
    - **Workshop / Hobby** (*"Tools, bikes, gardening, music gear"*)
    - **Clear out a space** (*"Moving out — turn room photos into free listings"*, routes to batch Give mode in Phase 4)

#### Project Intake (`project/new.tsx`)
30-second conversational setup — no giant form:
1. User types or taps a starter: *"Moving to a studio in SF Mission next month. 3rd floor walk-up, Honda Fit, warm wood, no IKEA flatpack."*
2. Agent asks **at most one compact follow-up** if area or key physics is missing (auto-suggests the user's saved home area / vehicle from `taste_profiles` so returning users don't repeat themselves).
3. Agent emits an **editable Project Blueprint Card** right in the stream:
   - **Title** (editable): `SF Studio Move`
   - **Shared brief** (tappable pills): `Mission, SF · 10 km` · `Compact car · 3rd floor` · `Warm wood · no flatpack` · `Picky 🐾🐾`
   - **Proposed checklist** (checkbox list — user unchecks what they already own, taps `+ Add item` or replies in chat to adjust):
     - `[x]` Compact desk (≤120 cm)
     - `[x]` Solid wood nightstand
     - `[x]` Floor lamp
     - `[x]` Dining table + 2 chairs
     - `[x]` Coffee table
     - `[ ]` Bed frame *(unchecked)*
4. User taps **`Start hunting`** (explicit confirmation beat):
   - Creates `want_bundles` row + batch-declares each checked item as a `Want` with `bundleId = project.id` (inheriting the project's geo, radius, strictness tier, and exclusions in `mandateJson`) + links the intake `threadId` to the project.
   - Navigates immediately to `/project/[projectId]` on the **`Picks`** tab so live matches appear right away.

#### Project Workspace (`project/[projectId].tsx`)
- **Header:** Project title + menu (`Edit brief`, `Pause all`, `Archive project`).
- **Compact status bar:** Progress (`3 / 8 found`) + shared brief chips (`Mission · 10 km · Picky 🐾🐾`).
- **3-way segmented control:** **`Picks`** | **`List`** | **`Scout`**
  1. **`Picks` (default):**
     - Live matches for all `wants` with `bundleId === projectId`, grouped by checklist item (*"For Compact desk"*, *"For Floor lamp"*).
     - Each card shows photo, title, `FREE`, fit %, distance, worth explanation, **`Open / Claim`**, and **`Pass`** (1-tap `MatchPassReason` → `record_match_outcome` / `passMatch` → updates taste ledger).
     - Empty state: honest sift counter (`Watching 5 items · no keepers worth your time yet`) + button to tweak in `Scout`.
  2. **`List`:**
     - Structured checklist of every `Want` in the project, ordered: `Has picks ●` → `Watching ○` → `Paused` → `Found ✓`.
     - Row actions (swipe or menu): `Mark found` (`FILLED`), `Pause / Resume` (`PAUSED` / `ACTIVE`), `Remove` (`WITHDRAWN`), plus `+ Add item` inline.
     - **Auto-completion hook:** When a claim on a listing matching a project's want transitions to `FULFILLED` (handoff completed in `transactions`), the corresponding `Want` is automatically marked `FILLED` (or offers a 1-tap prompt if multiple wants matched).
  3. **`Scout`:**
     - Resumes the project's dedicated `agentChatWorkflow` thread (`project.threadId`), with project context (`projectId`, title, brief, checklist status) injected into the workflow turn.
     - Natural steering: *"My sister gave us a crib — cross that off and start watching for a double stroller"* or *"Keep everything under 40 inches wide"*.
     - Every mutation calls the real demand/project tools (`update_want`, `declare_want`, `update_project`, `update_taste_profile`) and renders an inline receipt card in the thread while refreshing `Picks` and `List`.

---

### 2.3 Tab 3 — Inbox (`inbox.tsx`): Unified Pickups + Alerts

Combines the existing `pickups.tsx` and `notifications.tsx` into one coherent action queue:

- **Header:** Title `Inbox`, optional right action `Mark all read` when on `Alerts` with unread items.
- **NativeTab badge:** Total count of active actionable pickups (e.g. `RESERVED` / pending turn) + unread alerts (`NativeTabs.Trigger.Badge`).
- **Top segmented control:** **`Pickups (N)`** | **`Alerts (M)`**
  - **`Pickups` segment:**
    - Reuses `fetchClaims()` + `offlineCache$.claims`.
    - Active claims first (`RESERVED` / `CONFIRMED` with lease countdown in `functionalMono` + giver/recipient role pill), completed/released history collapsed or below a divider.
    - Tap row → `/exchange/[claimId]`.
  - **`Alerts` segment:**
    - Reuses `fetchNotifications()` + `offlineCache$.notifications`.
    - Match drops (`demand.match_alerted`) show which project/want they matched and open `/listing/[id]` (or `/project/[projectId]`); exchange updates open `/exchange/[claimId]`.
    - Tapping marks read optimistically + calls `markNotificationRead`.
- **Deep-link support:** Accepts `?segment=pickups|alerts` query param so push/in-app routes land on the right segment.

---

### 2.4 Tab 4 — Settings (`settings.tsx`): Taste & Physics, Agent Keys, Account

Uses `@expo/ui` grouped list sections on iOS (`Host` + `List` + `Section`, with clean RN fallback in `.tsx` / `.ios.tsx` pair per `expo-ui` skill) so it feels genuinely native while showcasing Hoardr's auditable taste model:

1. **Strictness & Taste Profile** *(reads/writes via new `GET/PATCH /v1/demand/taste-profile`)*
   - **Strictness tier picker:** **Chill** (`🐾`), **Picky** (`🐾🐾`), **Full Raccoon** (`🐾🐾🐾`) — exact canonical copy per `UI_GUIDELINES.md`.
   - **Pickup physics:**
     - Vehicle / transport capacity (`On foot / bike` → `hand_carry`, `Compact / sedan` → `car_fit`, `SUV / truck` → `truck_required`)
     - Carry crew (`Solo` → `one_person`, `Two people` → `two_person`)
     - Stairs / walk-up notes
   - **Home area:** Approximate neighborhood + default radius (`5 km`, `10 km`, `25 km`), updated via `readApproximateArea()` or place search (`findAreaByName`) — never raw lat/lng text boxes.
   - **Visible Taste Ledger:** Displays the human's persisted `constitutionJson` rules (e.g. *"No IKEA flatpack"*, *"Prefer solid wood"*) and top learned `tagWeightsJson` signals, with tap/swipe to remove or override any rule (provenance-honest: *"nothing hidden"*).
2. **Agent & MCP Access**
   - Row: **`Agent keys`** → pushes `/agent-keys` (makes the Wave 3 MCP key management screen discoverable!).
3. **Notifications**
   - Push notification permission status + open iOS Settings shortcut (wiring push token registration remains scoped to Plan 11 §9 / Notification Engine).
4. **Account**
   - Name, email, verified phone number.
   - **`Sign out`** (destructive button with confirmation alert; clears `clearAppCache()` + signs out Better Auth session).
5. **About / Build info**
   - App version & native build number via `expo-application`, plus active lane indicator (`dev` / `prod`) for device-test debugging (Plan 11 §1a).

---

## 3. Data Model, Contracts & API Specification

### 3.1 Database schema (`packages/db/src/schema/demand.ts`)

Add `wantBundles` (`want_bundles`) table — linking directly to the **already-existing** `wants.bundle_id` column and `agent_threads.id`:

```sql
CREATE TABLE want_bundles (
  id text PRIMARY KEY,                                  -- prefix: bdl_...
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,                                  -- e.g. "SF Studio Move"
  goal_prompt text NOT NULL DEFAULT '',                 -- original natural-language brief
  status text NOT NULL DEFAULT 'ACTIVE',                -- ACTIVE | PAUSED | COMPLETED | ARCHIVED
  area_label text,                                      -- e.g. "Mission, San Francisco"
  latitude double precision,
  longitude double precision,
  radius_km double precision NOT NULL DEFAULT 15,
  strictness_tier text NOT NULL DEFAULT 'picky',        -- chill | picky | full_raccoon
  constraints_json jsonb NOT NULL DEFAULT '{}'::jsonb,  -- { styleNotes, exclusions, maxSizeClass, targetDate }
  thread_id text REFERENCES agent_threads(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX want_bundles_user_status_idx ON want_bundles (user_id, status, updated_at DESC);
CREATE INDEX wants_bundle_idx ON wants (bundle_id) WHERE bundle_id IS NOT NULL;
```

Also add a lightweight `kind` column on `agent_threads` (`packages/db/src/schema/conversation.ts`):
- `kind: text("kind", { enum: ["general", "project", "give"] }).notNull().default("general")`
- `bundleId: text("bundle_id").references(() => wantBundles.id, { onDelete: "set null" })`

This cleanly separates Tab 1 Quick Scout threads (`general`), Tab 2 Project threads (`project`), and Give draft threads (`give`) so resuming the latest thread in Tab 1 never pulls up an unrelated project conversation.

### 3.2 Shared contracts (`packages/contracts/`)

> **Governance rule (`AGENTS.md` / `plans/README.md`):** Contract edits land in a dedicated, small contract+migration commit/PR before feature slices depend on them.

- `packages/contracts/src/domains/demand.ts`:
  - `ProjectStatusSchema = z.enum(["ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"])`
  - `ProjectConstraintsSchema` (`styleNotes?: string`, `exclusions: string[]`, `maxSizeClass?: CatalogSizeClass`, `targetDate?: string`)
  - `WantBundleSchema` (a.k.a. `Project`) + `CreateProjectInputSchema` + `UpdateProjectInputSchema` + `ProjectSummaryViewSchema` (includes `totalItems`, `filledItems`, `activeMatchCount`, `previewPhotos`).
  - `TasteProfileViewSchema` + `UpdateTasteProfileInputSchema` (strictness tier, `physicsJson` typed fields, home area, readable constitution rules & top ledger tags, rule deletion).
- `packages/contracts/src/domains/supply.ts`:
  - `ListingDraftSchema` (for `POST /v1/supply/draft-from-photos` response) + `BrowseListingsFilterSchema` (`lens?: "for_you" | "fresh"`, `query?`, `categoryGroup?`, `canonicalCategory?`, `material?`, `maxSizeClass?`, `latitude?`, `longitude?`, `maxDistanceKm?`, `limit?`).

### 3.3 API endpoints (`apps/api/src/`)

#### A. Browse & Give (`apps/api/src/routes/supply.ts`)
1. **Upgrade `GET /v1/supply/listings`** (backwards-compatible):
   - Accept optional query params: `lens` (`for_you` | `fresh`), `query`, `categoryGroup` (expands `furniture` → `furniture.*`), `canonicalCategory`, `material`, `maxSizeClass`, `latitude`, `longitude`, `maxDistanceKm`, `limit`.
   - When facet filters or `lens=fresh` are present without a keyword `query`, delegate to `browseLocalInventory` (already in `packages/core/src/read-models/match-search.ts`, extended to support `categoryPrefix` for `furniture.*` and photo hydration via `photosByListingId`).
   - When `lens=for_you`, re-rank the returned verified keepers using the caller's `taste_profiles` ledger affinity (existing `taste-ledger.ts` scorer) + physics feasibility check.
2. **Add `POST /v1/supply/draft-from-photos`** (`supply:write` scope, human session required):
   - Request: `{ photoIds: string[] (1..4), note?: string, neighborhood?: string, latitude?: number, longitude?: number, previousDraft?: ListingDraft, refinementMessage?: string }`.
   - Security: Verify every `photoId` belongs to the authenticated user (or unattached upload owned by caller — prevent IDOR across users' uploaded photos).
   - Execution: Fetch the `model.jpg` (max 768px) renditions for the `photoIds` from R2, invoke AI Gateway multimodal model (`generateObject` / JSON schema over `ListingDraftSchema`) with strict untrusted-input wrapping on `note` / `refinementMessage`.
   - **Metering (`docs/METERING.md`):** Emit a structured model-usage receipt (`inputTokens`, `outputTokens`, `costMicros`, `model`, `surface: "give_draft"`) recorded in logs/observability — never silently unmetered.
   - Response: `{ draft: ListingDraft, assistantReply: string }`.
   - **No side effects:** Does NOT create a listing. The client renders the editable `ListingDraftCard`; publishing requires the human to tap **`Post for free`**, which calls the existing idempotent `POST /v1/supply/commands/create-listing`.

#### B. Projects & Taste Profile (`apps/api/src/routes/demand.ts`)
1. **`GET /v1/demand/projects`** (`demand:read`) — returns user's `want_bundles` enriched with item counts (`filled / total`), active match counts, and up to 3 preview photo URLs, plus standalone wants count.
2. **`GET /v1/demand/projects/:projectId`** (`demand:read`) — returns the project, its ordered `wants`, its grouped `matches` (with photos + worth explanations), and its `threadId`.
3. **`POST /v1/demand/commands/create-project`** (`demand:write`, idempotent) — atomically creates the `want_bundles` row, optionally links an existing `threadId`, and declares an initial batch of `wants` with `bundleId = project.id` (triggering standard demand embedding + initial match evaluation).
4. **`PATCH /v1/demand/projects/:projectId`** (`demand:write`) — updates title, status (`ACTIVE | PAUSED | COMPLETED | ARCHIVED`), area/radius, strictness tier, or shared constraints (and propagates shared constraint/status changes to child wants when requested).
5. **`GET /v1/demand/taste-profile`** (`demand:read`) — returns the caller's `taste_profiles` row in a clean, human-readable UI shape (strictness tier, physics, home area, explicit constitution rules, top learned tags).
6. **`PATCH /v1/demand/taste-profile`** (`demand:write`) — updates strictness tier, physics (vehicle/carry/stairs), home area, or adds/removes an explicit constitution rule (audited with provenance `source: "settings_ui"`).
7. **Auto-fill hook (`apps/api/src/routes/transactions.ts` / fulfillment handler):** When a recipient completes a handoff (`FULFILLED`), check if the claimed listing has an active/alerted `match` whose `want` belongs to a project (`bundle_id IS NOT NULL`), and mark that `want` as `FILLED` (updating `projects.updated_at`).

#### C. Agent Chat & MCP Parity (`apps/api/src/agent-chat/` + `apps/api/src/mcp/`)
Remember `apps/api/src/agent-chat/workflow.test.ts` enforces strict tool-name parity between `agent-chat/tools.ts` and `MCP_TOOL_REQUIRED_SCOPES`. Every domain tool we add gets full parity:

1. **New domain tools (in both `agent-chat/tools.ts` and `mcp/registry.ts` + `mcp/scopes.ts`):**
   - `list_projects` (`mcp:read`) — lists the human's active projects with checklist progress.
   - `create_project` (`mcp:write`) — creates a `want_bundle` + initial checklist wants through the demand service (never geocodes; requires explicit confirmation or concrete brief).
   - `update_project` (`mcp:write`) — updates project status/brief/constraints.
   - Extend `declare_want` input with optional `bundleId` so Scout can add an item directly to an active project checklist.
2. **Thread history read endpoints (`apps/api/src/agent-chat/routes.ts`):**
   - `GET /v1/agent/chat/threads/latest?kind=general|project&bundleId=...` — returns `{ threadId, messages }` so mobile resumes conversations instead of starting blank on every mount.
   - `GET /v1/agent/chat/threads/:threadId/messages` — loads persisted history for a project's `Scout` tab.
3. **Stream contract extensions (`apps/api/src/agent-chat/contract.ts`):**
   - Extend `context` on `POST /v1/agent/chat/stream`:
     ```ts
     context: {
       surface: "mobile_chat" | "mobile_project_intake" | "mobile_project_scout",
       projectId?: string
     }
     ```
   - Add typed rich-artifact SSE events (non-breaking additive union members on `AgentChatStreamEvent`):
     - `{ type: "want_artifact"; action: "created" | "updated" | "filled" | "withdrawn"; want: Want }`
     - `{ type: "taste_artifact"; ruleSummary: string; field: string }`
     - `{ type: "project_blueprint"; blueprint: { title: string; areaLabel?: string; radiusKm?: number; strictnessTier: StrictnessTier; constraints: ProjectConstraints; items: Array<{ query: string; category?: string; note?: string; selected: boolean }> } }`
     - `{ type: "project_suggestion"; prompt: string; suggestedTitle: string }`

---

## 4. Offline Cache & Preload Updates (`apps/mobile/src/lib/`)

Extend `apps/mobile/src/lib/app-cache.ts` and `preload.ts` cleanly without breaking Plan 11's O3/O4 generation-guarded SQLite hydration:

- Add two cache branches to `CacheShape`:
  - `projects: ProjectSummaryView[]`
  - `tasteProfile: TasteProfileView[]` (single-entry map keyed by `userId`)
- Preload on authed boot (`preloadGate`): fetch `listings`, `projects`, `wants`, `matches`, `claims`, `notifications`, and `tasteProfile` in parallel so all 4 tabs render instantaneously from warm cache with zero spinners on tab switch.
- Ensure `useColorTokens()` replaces remaining static `colorTokens` imports in every touched screen so light & dark schemes stay contrast-compliant (`UI_GUIDELINES.md` §5).

---

## 5. Phased Execution Plan (Shippable Slices)

Each slice is independently deployable to the `dev` lane, testable, and passes all root gates (`pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`).

### Slice 0 — Contracts & Schema Foundation (isolated commit/PR)
**Scope:** `packages/contracts/**`, `packages/db/**`
1. Add `WantBundleSchema`, `ProjectConstraintsSchema`, `TasteProfileViewSchema`, `ListingDraftSchema`, and `BrowseListingsFilterSchema` to `@hoardr/contracts`.
2. Add `wantBundles` table in `packages/db/src/schema/demand.ts`, add `wants_bundle_idx`, and add `kind` + `bundleId` columns to `agentThreads` in `packages/db/src/schema/conversation.ts`.
3. Generate and apply Drizzle SQL migration to `hoardr-dev` via the lane wrapper (`pnpm db:migrate:dev` — never raw `drizzle-kit push`).
4. **Gate:** `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`.

### Slice 1 — New 4-Tab Shell, Browse Filters, Unified Inbox & Settings
**Scope:** `packages/core/src/read-models/match-search.ts`, `apps/api/src/routes/supply.ts`, `apps/api/src/routes/demand.ts`, `apps/mobile/**`
1. **Backend:**
   - Extend `browseLocalInventory` with `categoryPrefix` support (`furniture.*`) and expose facet query params + `lens=for_you|fresh` on `GET /v1/supply/listings`.
   - Add `GET /v1/demand/taste-profile` and `PATCH /v1/demand/taste-profile`.
   - Add `GET /v1/agent/chat/threads/latest` so Quick Scout resumes threads.
2. **Mobile:**
   - Restructure `src/app/(authed)/(tabs)/_layout.tsx` and shared stack layout to the 4 tabs: **`Finds` · `Projects` · `Inbox` · `Settings`**.
   - **Tab 1 (`index.tsx`):** Convert to `FlatList`, add `For you | Fresh` lens, catalog-spine filter chip rail, compact monospace sift strip, `Link.Menu` quick-pass actions, `+ Give` header toolbar button, and the **docked Scout bar** (`[📷] Ask Hoardr or snap to give…`). Remove unread banners and Sign out from `Finds`.
   - **Quick Scout (`scout.tsx`):** Move `chat.tsx` into the shared stack as `scout.tsx`, wire thread resumption, `Pass` reason picker, and `want_artifact` / `taste_artifact` cards.
   - **Tab 2 (`projects.tsx` interim):** Clean host screen showing current `wants` + `matches` grouped cleanly with a `Coming in Slice 3` or starter entry into Scout so no tab is broken between Slice 1 and Slice 3.
   - **Tab 3 (`inbox.tsx`):** Merge `pickups.tsx` + `notifications.tsx` behind a `Pickups | Alerts` segmented control with `?segment=` deep-link support and `NativeTabs.Trigger.Badge` count.
   - **Tab 4 (`settings.tsx` + `settings.ios.tsx`):** Native grouped settings for **Strictness (`Chill / Picky / Full Raccoon`)**, **Pickup Physics**, **Home Area**, **Visible Taste Ledger**, **Agent keys** (`/agent-keys`), **Notifications**, **Account / Sign out**, and **Build info**.
   - Delete obsolete `wants.tsx`, `pickups.tsx`, `notifications.tsx`, and root `chat.tsx`; update redirects in `post-onboarding.tsx` and `_layout.tsx`.
3. **Gate:** Root checks + `npx @expo/agent-cli typecheck` + `npx @expo/agent-cli lint` + dev-lane API smoke test for filtered `/listings` and `/taste-profile`.

### Slice 2 — Chat-Generated Give (`give.tsx`: Photo + Chat → Listing Draft Card)
**Scope:** `apps/api/src/routes/supply.ts` (+ new `apps/api/src/supply/draft-from-photos.ts`), `apps/mobile/src/app/(authed)/(tabs)/(index,projects,inbox,settings)/give.tsx`, `apps/mobile/src/components/listing-draft-card.tsx`
1. **Backend:**
   - Implement `POST /v1/supply/draft-from-photos` with photo ownership check, `model.jpg` rendition fetch, AI Gateway structured vision draft, untrusted-input wrapping, and `docs/METERING.md` usage receipt.
   - Unit tests for schema validation, refinement merging, ownership rejection (403), and metering emission.
2. **Mobile:**
   - Build `give.tsx`: camera/library capture (1–4 photos) + optional note → immediate upload (`uploadListingPhoto`) + approximate area (`readApproximateArea`) → streams editable `ListingDraftCard`.
   - Inline tap-to-edit controls on Title, Category, Condition, Carry Size, Neighborhood, Description + chat refinement input (*"actually oak, pickup after 5"*).
   - Explicit **`Post for free`** button with `motion-base` confirmation beat calling existing `createListing` → routes to `/listing/[id]`.
   - Keep `Edit manually` link to `post.tsx` as fallback if the model is unavailable (graceful degradation).
   - Wire both Tab 1 `+ Give` toolbar button and docked Scout bar `📷` button to `/give`.
3. **Gate:** Root checks + unit tests + live dev proof (upload real photo → draft generated → refine once → publish → listing visible and enters judge pipeline).

### Slice 3 — Tab 2: Projects (`want_bundles`, Intake Blueprint, `Picks | List | Scout`)
**Scope:** `packages/core/src/domains/demand/**`, `apps/api/src/routes/demand.ts`, `apps/api/src/routes/transactions.ts`, `apps/api/src/agent-chat/**`, `apps/api/src/mcp/**`, `apps/mobile/src/app/(authed)/(tabs)/(index,projects,inbox,settings)/projects.tsx` + `project/[projectId].tsx` + `project/new.tsx`
1. **Backend:**
   - Implement `createProject`, `listProjects`, `getProjectDetail`, `updateProject` in `@hoardr/core` + SQL repository + `apps/api/src/routes/demand.ts`.
   - Add `list_projects`, `create_project`, `update_project` (and `bundleId` on `declare_want`) in **both** `apps/api/src/agent-chat/tools.ts` and `apps/api/src/mcp/registry.ts` + `scopes.ts` (preserving `workflow.test.ts` parity lock).
   - Add `project_blueprint` and `project_suggestion` SSE events + project-context system prompt injection in `agent-chat/workflow.ts`.
   - Wire handoff-completion auto-fill: fulfilling a claim marks the matched project `Want` as `FILLED`.
2. **Mobile:**
   - Upgrade `projects.tsx`: Active Project cards (`3/8 found` progress bar, live pick preview strip), Starter templates (*Furnish a place*, *New baby*, *Home office*, *Workshop*), and collapsible One-off Wants section.
   - Build `project/new.tsx`: 30-second conversational intake → editable **Project Blueprint Card** (checkbox list + shared brief pills) → **`Start hunting`** creates bundle + child wants + opens workspace.
   - Build `project/[projectId].tsx`: Header + progress bar + **`Picks` | `List` | `Scout`** segmented control:
     - `Picks`: slot-grouped Keeper Cards with `Open` / `Pass (with reason)`.
     - `List`: checklist with `Found ✓` / `Watching ○` / `Paused`, swipe/menu actions, and `+ Add item`.
     - `Scout`: project-scoped durable chat thread (`project.threadId`) that mutates the real checklist & brief with inline receipt cards.
   - Wire `project_suggestion` handoff card from Tab 1 Quick Scout into `/project/new`.
3. **Gate:** Root checks + `workflow.test.ts` MCP parity green + live dev proof (conversational intake → blueprint confirmed → 5 wants created under 1 `bundleId` → matches grouped by slot → Scout turn marks 1 filled and adds 1 new want → checklist reflects both).

### Slice 4 (Follow-on, Optional) — Batch "Clear Out" Projects (Supply-Side Mirror)
- Extend Tab 2 starter *"Clear out a space"* and `/give` to accept a batch of room photos (e.g. 6–10 photos of separate items when moving out), cluster them into multiple `ListingDraftCard`s in one thread, and publish each with one tap. Deferred until Slices 1–3 are live and verified with real users.

---

## 6. Verification & Review Checklist

Before closing any slice:

- [ ] **Root gates:** `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` all green.
- [ ] **Mobile gates (in `apps/mobile`):** `npx @expo/agent-cli typecheck` and `npx @expo/agent-cli lint` exit 0; `npx @expo/agent-cli status --assert js-only` confirms zero native-build drift.
- [ ] **UI guidelines (`UI_GUIDELINES.md`):**
  - Strictness uses only **Chill / Picky / Full Raccoon** (🐾 / 🐾🐾 / 🐾🐾🐾).
  - Scheme-aware `useColorTokens()` on every screen; solid fills under all keeper cards, receipts, checklists, and draft cards (no text-over-glass).
  - `functionalMono` + `tabular-nums` for counts, progress ratios, distances, and scan receipts.
  - Confirmation beat (`motion-base`) on **`Post for free`**, **`Start hunting`**, and claim approvals.
- [ ] **Architecture & security:**
  - `agent-chat/workflow.test.ts` passes (100% MCP tool parity).
  - Model never auto-publishes a listing and never auto-claims an item.
  - `draft-from-photos` validates photo ownership and emits a `docs/METERING.md` usage receipt.
  - All API/DB work runs on the `dev` lane via lane wrappers; no local Xcode/simulator builds initiated by agents.
- [ ] **Visual verification:** Deploy to `dev` (`hoardr-api-dev` + `hoardr-free--dev.expo.app` / EAS Simulator via maintainer-approved build) and verify all 4 tabs on both light and dark schemes.
