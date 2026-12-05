# DESIGN_RESEARCH — External Reference Digest

Scratchpad for external UI/UX research inputs. Each source gets a readout; each candidate change to Hoardr's UI system gets tracked here until it is promoted into [`UI_GUIDELINES.md`](../UI_GUIDELINES.md), [`plans/`](../plans/), or rejected.

**Status legend:** `proposed` → candidate worth considering · `accepted` → promote to canonical docs · `rejected` → considered and ruled out (keep the reason).

**Not canonical.** This file informs; it does not govern. `UI_GUIDELINES.md` wins until an item here is accepted and merged into it.

---

## Where we are (updated 2026-12-03, post-#20 merge)

> **All design-system work below is merged to `main` via PR #20** (`fd34a10`). PR #23 (landing) depends on it — its `--hoardr-*` vars resolve only after this merge.

| Phase | Scope | Status |
|-------|-------|--------|
| **Token system** | Two-layer, renderer-neutral, CSS vars, easing/fluid/grain tokens, Tailwind removed | ✅ **Shipped** (`1747749`, `b8479c3`) |
| **Guidelines** | Confirmation beats, 60-30-10, grain, glass, Never list, primitives-first | ✅ **Shipped** (`be26cb9`, `5a73e37`) |
| **DS-7 gate** | `tests/unit/tokens.test.ts` — hardcoded-value scanner in `pnpm test:unit` | ✅ **Shipped** (`1747749`) |
| **A — Landing page** | `apps/web` per `docs/LANDING.md` | 🅿️ **Owned by plan 07** (Wave 1 agent) — our spec/tokens already support it |
| **B — `packages/ui`** | 9 primitives: `Stack`, `Chip`, `Metric`, `ReceiptRow`, `KeeperCard`, `Text`, `Button`, `Sheet`, `KeeperListing` | ✅ **Substantively done** (`f75f340`, `2e9518a`) — adoption is on Wave 1 app owners |
| **C — OpenUI** | Model-composed UI from the primitive set | ✅ **Proven off-DOM** — `packages/ui/test/genui-render.test.ts` renders a recorded Lang program through `<Renderer />` into our primitives via `react-test-renderer` (a non-DOM host). Package ships a dedicated `react-native` export condition. Runtime contract + `adapt()` reference adapter documented in `genui.ts`. Remaining: EAS compat check on SDK 58 |
| **D — The sift** | Skia scene, sprite pipeline, HUD | 📋 **Spec'd** (`plans/09-scan-sift-scene.md` + `assets/mascot/sprites/README.md`) — Wave 2+ |

**Working setup:** design-system work lives on branch `agent/design-ui` in worktree `../hoardr-ds` (this keeps it off Wave 1's shared checkout). All DS items DS-1…DS-15 are decided; the only open technical question left is whether a web variant of the sift exists.

**Next actions available:** `createLibrary`/`spec.json` when a web agent surface exists · more primitives as Wave 1 needs them · sprite production once `character-sheet/` assets land · keep digesting links below.

### ✅ Coordination: `origin/factory/openui-generative-ui` (unmerged, 2026-12-03) — verified correct

A factory lane added OpenUI to the wave plans: vendored `openui-forge` skills, `/assistant` in plan 07, assistant screen in plan 06. **Earlier flag retracted:** plan 06's "official OpenUI Expo/RN pattern" claim is *supported* — `thesysdev/openui` ships an official Expo example using `@openuidev/react-lang` `<Renderer />` in-app. Lanes agree; the only real risk is version drift (example: SDK 54/RN 0.83 vs ours: SDK 58/RN 0.88 — EAS-verify before plan 06 commits). `packages/ui/src/genui.ts` is the component-spec contract both surfaces should use.

---

## Sources

| # | Source | Read | Core thesis |
|---|--------|------|-------------|
| 1 | [Tubik — 7 UI Design Trends of 2026](https://tubikstudio.com/blog/ui-design-trends-2026/) | 2026-12-03 | Deliberate over decorative: AI as copilot, purposeful motion, raw/honest layouts, user-controlled motion, fluid type, authored craft, anti-liquid-glass. |
| 2 | Design tokens adoption piece (excerpt, source TBD) | 2026-12-03 | Token adoption went 56%→84% in 12 months via Figma Variables + W3C DTCG spec; payoff is build speed, not just consistency. |
| 3 | [Figma Resource Library — Design basics](https://www.figma.com/resource-library/design-basics/) (19 listed articles, all read) | 2026-12-03 | Collection; per-article verdicts below. Two standouts: design-token workflow + token architecture. |
| 4 | Animation stack research — [andreev-danila/skills](https://github.com/andreev-danila/skills) (reanimated-skia-performance), [zakariaf/ReactNative-Skills](https://github.com/zakariaf/ReactNative-Skills) (79-skill catalog), [HoangNguyen0403 common-mobile-animation](https://github.com/HoangNguyen0403/agent-skills-standard/tree/develop/skills/common/common-mobile-animation) | 2026-12-03 | Is Skia the right renderer for the game-like live-scan surface (raccoon sifting listings, judge battery visualized in realtime)? Verdict below. |

---

## Source 1 — Tubik, 7 UI Design Trends of 2026

### Full trend list vs. current state

| Trend | Hoardr status |
|-------|---------------|
| AI as copilot, not autopilot (sidebars/overlays, reactive, dismissible) | **Aligned** — approval model is the product (`Your agent found it. You approve the pickup`) |
| Purposeful motion / deliberate delay for critical actions | **Partial** — named loading states exist; no explicit "confirmation beat" rule |
| Raw aesthetics (mono type, visible grids, wireframe honesty) | **Aligned** — Geist Mono facts, receipts, crude-decoration thesis |
| Inclusive visuals (user motion control, reduced-motion) | **Aligned** — §8 requires `prefers-reduced-motion` + zero-animation legibility |
| Fluid typography (`clamp()`, no breakpoint stacks) | **Gap** — `typeScaleTokens` are fixed steps with a single `mobileSize` fallback |
| Crafted-not-prompted (provable authorship as brand signal) | **Opportunity** — real raccoon + hand-drawn glyphs exist; not yet claimed in copy |
| Anti-liquid-glass (legibility over spectacle) | **Aligned** — tonal elevation, no blur; watch iOS 26 system glass on nav surfaces |

### Worth stealing

#### DS-1. Confirmation beats for critical actions — `accepted`

- **What:** Deliberately visible "Processing…" / confirmation beat on critical, infrequent actions (claim approval, pickup confirmation, want saved). Kowalski's finding: instant confirmation on rare high-stakes actions feels *less* trustworthy than a visible beat of work.
- **Why it fits:** §8 already names the work (`Checking availability…`, `Judging photos…`). Extending that rule from loading states to *confirmation* states is a one-paragraph change.
- **Lands in:** `UI_GUIDELINES.md` §8 — add rule: critical infrequent actions get a confirmation beat (labeled intermediate state, `motion-base` minimum), never an instant silent flip. Exempt high-frequency flows (feed interactions, filters).
- **Token impact:** none — uses existing `motionTokens`.

#### DS-2. Fluid type for web display styles — `accepted`

- **What:** Emit `clamp(min, vw-formula, max)` strings alongside fixed `size` in `typeScaleTokens` for display/title on web. e.g. display: `clamp(2.125rem, 1.5rem + 2vw, 2.5rem)` covering 34→40px without a breakpoint.
- **Why it fits:** Multi-device reality (foldables, resized windows, Chromebooks) — one formula replaces the mobile/desktop pair. Per-style growth curves stay explicit in the token, so `packages/brand` remains authoritative.
- **Lands in:** `packages/brand/src/tokens.ts` (`typeScaleTokens`), optionally surfaced via `tailwindThemeTokens`/`@theme` if Tailwind is kept.
- **Token impact:** additive field (e.g. `fluidSize`); mobile keeps fixed RN values.
- **Resolved by DS-5 decision:** emit via CSS custom properties, no Tailwind dependency.

#### DS-3. Claim the craft in landing copy — `accepted`

- **What:** State authorship explicitly on marketing surfaces — photographed real raccoon, hand-drawn paw glyphs, hand-set type. The "no AI used" disclosure is now a brand asset, not a disclaimer.
- **Why it fits:** Audience will assume the mascot is AI-generated. Provable authorship reinforces auditability ("we show our work") — same instinct as receipts.
- **Lands in:** `docs/LANDING.md` copy — footer/colophon line or a dedicated craft beat. Verify claims are literally true before publishing (mascot pipeline is hand-guided).

#### DS-4. Keep iOS system glass out of dense product surfaces — `accepted`

- **What:** When iOS 26 system glass appears on native nav/tab bars in the Expo app, don't extend it to keeper feeds, receipts, or approval cards. Blur over dense data kills legibility (the article's core warning).
- **Why it fits:** Depth model is already tonal-elevation-only; this just fences off the platform default creeping in via `expo-router`/native navigators.
- **Lands in:** `UI_GUIDELINES.md` §11 mobile guidance — one line: system glass on chrome is fine, never on content surfaces.

### Explicitly rejected / not applicable

- **Raw-aesthetic "wireframe as final UI" for marketing**: partially covered already — brand is collage/brutalist, not literal blueprint. No change needed.
- **Neumorphism/glassmorphism revival elements**: contradicts dark-only, no-shadow depth model. `rejected`.

---

## Source 2 — Design tokens adoption (excerpt)

### Readout

Token systems crossed mass adoption (84% of teams, per Design Systems Report 2025) because the tooling caught up: Figma Variables for designers, W3C DTCG spec for interchange. Measured payoff: ~47% faster form development (Sparkbox), 20–30% routine-task savings (Headspace).

### Worth stealing

#### DS-5. Keep `@hoardr/brand` as the single token authority; decide the distribution format — `accepted`

- **What:** We already have the substance of a token system (see repo audit: `packages/brand/src/tokens.ts` consumed by both apps). What's missing is the *distribution* decision: Tailwind `@theme`, raw CSS vars via `brandCssCustomProperties`, or both.
- **Why it fits:** The article's point is that tokens pay off in *build speed* — which only materializes when the token path is the path of least resistance. Half-wired adapters (`tailwindThemeTokens` exists, unused) are the failure mode.
- **Lands in:** decision → `apps/web/src/app/globals.css` (`@theme` block) or delete Tailwind; record outcome in `DECISIONS.md`.
- **Decided 2026-12-03:** Tailwind removed from `apps/web`; tokens distribute as TS constants + CSS custom properties (`brandCssCustomProperties`).

#### DS-6. W3C DTCG format — deferred

- **What:** Export `tokens.json` in DTCG format for design-tool interchange.
- **Assessment:** No designer-in-Figma workflow exists yet; TS constants serve a 2-person team fine. Revisit if/when design tooling enters the pipeline. `rejected for now`. **Update after Source 3:** Figma natively imports/exports DTCG JSON per mode — so if a Figma file ever appears, the format already exists. Low cost to add a `tokens.json` generator later; keep deferred, not dead.

---

## Source 3 — Figma Resource Library, "Design basics" (19 articles)

### Per-article verdicts

| Article | Verdict | One-liner |
|---------|---------|-----------|
| How to use design tokens in Figma | **High value** | Semantic-over-primitive habit, hidden primitives, per-platform code syntax, DTCG JSON export, "Check designs" hardcoded-value scanner, token names written for human + agent readers. |
| Design token architecture | **High value** | 2-layer systems suffice for most; 3rd (component) layer only when semantics outgrow spec. Tokens belong in version control, not the design file — validates `packages/brand` exactly. Tip: a "Claude Skill for your design system" encodes taxonomy for agents — that's our AGENTS.md + UI_GUIDELINES pattern. |
| UI design best practices (7 principles) | **Medium** | Hierarchy, progressive disclosure, consistency, contrast, accessibility, proximity, alignment — all covered by UI_GUIDELINES. New nugget: design-system users finished tasks **34% faster** (Figma data). 60-30-10 color ratio. |
| Typography fundamentals | **Medium** | Validates our scale: 45–75 char line length (ours: ~70 ✓), WCAG 4.5:1 / 3:1-large (18pt/24px or 14pt bold), body 16px baseline (ours: 17 ✓), line height 120–145%, layouts must hold at 200% text resize. |
| Glassmorphism | **Medium** | Corroborates anti-glass: glass only on secondary surfaces (nav, modals), always keep a solid variant, test contrast on the *busiest* part of the backdrop, iOS Reduce Transparency cuts blur entirely → fallback required. |
| What is motion design | **Medium** | Easing roles: ease-out = entering, ease-in = exiting, spring = physical taps/drags. Choreography (staggered entrances) guides the eye. We have duration tokens but **no easing tokens** — gap. |
| AI brand guidelines | **Medium** | Write rules for tool consumption: hex+tokens not adjectives, before/after voice pairs, explicit off-limits list, owner + review cadence. UI_GUIDELINES already does most of this — the off-limits visual list could be more explicit. |
| 100 color combinations | Low | Palette is locked; only takeaway is the 60-30-10 ratio rule. |
| 24 best fonts / 37 minimalist fonts | Low | Lists; single-voice Onest decision stands. (Geist appears in the minimalist list — mono pick corroborated.) |
| UI vs UX | Low | 101-level; nothing new. |
| How to create an app | Low | Generic MVP flow; nothing. |
| Still life photography | Low-Med | Technique reference for the mascot pipeline: composing a photoreal subject on flat color IS still-life craft (light first, DoF control, background serves the story). |
| Film grain | Low-Med | Grain restores texture to AI-smooth images — a candidate *marketing-only* texture that sells the analog-collage feel. Never on listing photos (authenticity = evidence). |
| Cinemagraph | Low-Med | One looping detail in a still frame = high attention, low cost. Landing-hero candidate: static collage + one live element (scan ticker, raccoon blink). Fits `motion-marketing`. |
| Lower third | Low | Video-only, but "protect legibility over busy backdrops" reinforces the glass rule. |
| Color grading | Low | Video/photo treatment; §9 already bans treatment on listing photos. |
| Storyboarding | Low | UX storyboards = frames+notes for flows; useful technique when designing the claim/approval sequence. |
| Post-production workflow | Low | Video pipeline; irrelevant to v0. |

### Worth stealing

#### DS-7. Token lint gate — the "Check designs" analog — `accepted`

- **What:** Figma's Check designs scans for hard-coded values that should be tokens. Our equivalent: a script (or ESLint rule) that flags raw hex colors, px radii, and ms durations in `apps/web`/`apps/mobile` component code that don't come from `@hoardr/brand`. Severity: warn in PRs.
- **Why it fits:** This closes the exact enforcement gap found in the repo audit — today a hardcoded `#FF6B87` passes typecheck. This is the single highest-leverage item in the whole digest: it turns the token system from convention into mechanism (Scars principle: *rules without enforcement machinery are worse than no rules*).
- **Lands in:** new `scripts/` check + package script (e.g. `check:tokens`), maybe wired into `check` pipeline.
- **Caveat:** must allowlist legitimate non-token values (test fixtures, `transparent`, platform constants) or it teaches agents to skip the gate — same Scar as before.

#### DS-8. Formalize the two-layer token model — `accepted`

- **What:** The architecture article's rule: primitives hold raw values, semantics name intent, and **two layers are enough** until a component library outgrows them. Our `colorTokens` are already semantic-flavored (`ink`, `surface`, `keeperPink`) but flat — formalize: `primitives` (raw hexes, private-by-convention) → `semantic` (what consumers import). Only three consumers would notice: web, mobile, css.ts.
- **Why it fits:** Keeps the published surface small ("if they only see `color.background.primary` instead of 12 shades of blue, there's only one reasonable choice"). Sets up modes later if light mode ever ships.
- **Lands in:** `packages/brand/src/tokens.ts` — restructure, keep existing export names as aliases to avoid breaking the two Wave 0 consumers.
- **Effort:** small; mechanical.

#### DS-9. Easing tokens — the missing motion half — `accepted`

- **What:** We have duration tokens (150/200/250/450–700ms) but no easing curves. Add `easingTokens`: `enter: ease-out`, `exit: ease-in`, `spring: gentle` (for sheets), `linear: never-in-product`. Emit as CSS `cubic-bezier()`/spring values for web and map to RN `Easing` equivalents for mobile.
- **Why it fits:** The motion article's core point — timing is only half the spec; a 200ms linear move feels robotic vs. eased. Cheap to add; prevents per-component easing improvisation.
- **Lands in:** `packages/brand/src/tokens.ts` (`motionTokens` extension) + `UI_GUIDELINES.md` §8 note: ease-out for entrances, ease-in for exits, spring only for sheets/physical drags, never in trust-critical flows.

#### DS-10. Document the 60-30-10 split for both canvases — `accepted`

- **What:** Codify canvas ratios: product ≈ 60 `background` / 30 `surface`-family / 10 single accent; marketing ≈ 60 `brand-blue` / 30 collage+white / 10 accent. Our "one dominant accent per screen" rule is the 10% — this names the whole ratio.
- **Why it fits:** Gives agents a checkable rule ("does this screen exceed ~10% accent?") instead of a vibe.
- **Lands in:** `UI_GUIDELINES.md` §5, one line + one row in the rules list.

#### DS-11. Cinemagraph-style landing hero — `accepted`

- **What:** Static collage hero + exactly one looping live element — e.g., the `94 scanned` counter ticking in VT323, or the raccoon cutout blinking. One moving detail in a still frame is the attention mechanic.
- **Why it fits:** Cheap, on-brand (hit-counter motif already specced), respects `motion-marketing` amplitude and reduced-motion (loop simply doesn't run → static collage, which is already the requirement).
- **Lands in:** `docs/LANDING.md` hero spec. No product-UI implications.
- **Depends on:** landing build; asset availability (raccoon frame or CSS-driven blink).

#### DS-12. Film grain on the marketing canvas only — `accepted`

- **What:** Subtle grain/noise overlay on `brand-blue` collage zones to sell the analog cut-and-paste feel. Explicitly never on listing photography or product surfaces.
- **Why it fits:** "Crude decoration, precise engineering" — grain is the cheapest possible crudeness signal, and it counteracts AI-smoothness (corroborates DS-3's craft claim).
- **Lands in:** `UI_GUIDELINES.md` §9 (texture rule) + implementation detail when landing ships.
- **Risk:** easy to overdo — cap at a named token (e.g. `grainOpacity: 0.04–0.08`) so it's tunable in one place.

#### DS-13. Strengthen the explicit off-limits list — `accepted`

- **What:** The AI-guidelines article's sharpest point: *a model has no way to recognize an implied restriction.* UI_GUIDELINES has do-not rules scattered per-section; consolidate a scannable "Never" list: no glass/blur, no shadows on dark canvas, no second sans, no VT323 under 18px, no filters on listing photos, no brand-blue inside product UI (except small marks), no unapproved color pairings.
- **Why it fits:** Our guidelines are consumed by agents — the article confirms negative constraints are what agents actually need. Cheap doc edit, immediate payoff.
- **Lands in:** `UI_GUIDELINES.md` — new short section or appendix.

### Validated (no change needed)

- **Git-first tokens:** "tokens live in a git repository, not a design file; the design tool becomes the interface for proposing changes" — this is exactly `packages/brand` + `UI_GUIDELINES.md`.
- **Agent-readable guidelines:** Figma's MCP pushes token *names* to coding agents; names are "written for two readers." Our semantic naming + AGENTS.md rules file = same pattern.
- **Two-layer sufficiency:** article says skip the component-token layer until the library outgrows it — matches current flat structure; revisit when a component kit exists.
- **Reduced-transparency immunity:** iOS Reduce Transparency kills blur; our zero-blur depth model is immune by construction.
- **Line length:** §6's ~70-char cap sits inside the 45–75 / 80-max guidance.
- **Contrast pairs:** our pre-verified pairings already meet/exceed the WCAG table cited (4.5:1 / 3:1).

### Rejected / not applicable from Source 3

- **Figma-variable-mode mirroring in code:** no Figma file exists; modes map to "lanes/themes" we deliberately don't have yet (dark-only v0). Revisit post-v0.
- **Glassmorphism adoption:** rejected twice now (Tubik anti-glass + Figma's own caveats). Fermé.
- **Post-production/lower-third/cinemagraph-as-video:** video pipeline is out of scope; DS-11 keeps only the attention mechanic.

---

---

## Source 4 — Animation stack for the live-scan surface

### The question

A game-like surface where a human watches the raccoon sift through listings and the judge battery run in realtime. Options evaluated: `react-native-skia` v3 (Graphite), Rive, Lottie, Reanimated-only, spritesheet vs. rigged animation.

### Verdict: Skia v3 is the right renderer — and spritesheet is the right medium

The deciding factor is the brand constraint, not performance: **the canonical raccoon is a photograph.** You cannot bone-rig a photoreal cutout (Rive's model) — frame animation is the only medium that preserves the locked collage look. A spritesheet of hand-cut poses (idle, dig-cycle, reject-flick, keeper-grab, blink) is exactly what `Atlas` + `useRSXformBuffer` exists for: one `drawVertices` call draws every textured/rotated/scaled sprite on screen.

| Tool | Role | Verdict |
|------|------|---------|
| `react-native-skia` v3 | The scan scene itself: item sprites flowing through stages, raccoon sprite animation, HUD counters, particle/confetti on keeper hits | **Primary** — Graphite threads replay frames off the UI thread; `select()` drives many props from one SharedValue; `useFrameCallback` gives the fixed-step loop (zakariaf's `realtime-game-loop` skill describes the same pattern) |
| Reanimated 4 (installed) | Everything outside the canvas: screen transitions, card entrances, `Animated.Text` counters, gestures | **Primary** — already in the stack (4.7.1 + worklets 0.13) |
| Rive | Rigged vector mascot | **Rejected for v0** — fights the photoreal-lock; would double the asset pipeline (Rive files + photo pipeline). Revisit only if a vector mascot variant is ever approved |
| Lottie | Decorative loops | **Skip for now** — no data binding; if needed for a one-off loader, `lottie-react-native` is a dev-build-safe add later |
| Reanimated-only (no canvas) | Alternative: build the scan UI from views | **Rejected for the scene** — fine for ~dozens of views; janky and state-heavy for a flowing item stream. Use for chrome, not the scene |

### Constraints & caveats

- **No Expo Go** (already true — Vulkan/API 26+/iOS 15.1+ required for Skia v3; we ship EAS dev builds anyway).
- **Version posture:** install `react-native-skia` (v3 line, not `@shopify/react-native-skia` v2) via `npx @expo/agent-cli install` — never raw `pnpm add` in apps/mobile. Skill targets worklets 0.14+; we have 0.13 — bump together.
- **Discipline that makes it work:** all animation state as SharedValues on the UI thread; never per-frame `setState`; never JS-thread reads of shared values; dispose per-frame Skia NativeState objects; one shared `useTimestamp` clock per scene.
- **Web lane caveat:** the EAS Hosting static export (ADR-7) would need Skia's web backend (canvaskit-wasm, ~3MB) — the scan scene should degrade to a static/receipt view on web, or be excluded from the export. Decide when the surface is specced.
- **Skill asset available:** `andreev-danila/skills` (reanimated-skia-performance, MIT-style shareable) is directly installable via `npx add-skill` — worth vendoring into `.agents/skills/` when this work starts; zakariaf's catalog has `skia-canvas-rendering`, `motion-and-animation`, and a `realtime-game-loop` game skill for reference patterns.

### Worth stealing

#### DS-14. Live-scan scene architecture — `accepted`

- **What:** One Skia `<Canvas>` scene (name: e.g. "the sift" — items enter left as listing sprites, pass through judge stages, exits as keeper or junk) + Reanimated chrome (HUD: scan counter, battery-of-checks indicator, tier paw display). Data arrives as events → translated to SharedValue state → the frame loop renders. Static fallback = the existing scan-summary banner.
- **Why it fits:** It demos the actual product promise (`94 scanned · 3 worth your time`) as theater — the same instinct as receipts, but emotional. Game-feel is honest here: the user really is watching a deterministic filter run.
- **Guardrails:** it's theater layered on real data — never fake throughput. If the pipeline isn't running, show the honest state (empty/waitlist), not a canned animation. Reduced-motion → static summary. Dark canvas, mono HUD numbers, one accent — the scene obeys §5/§8 like everything else.
- **Lands in:** `apps/mobile` (new surface, likely a scan/activity route) + sprite assets under `packages/brand/assets/mascot/sprites/` — spec written (`README.md` there): paper-puppet pose set (8–12), packed sheet + `atlas.json` with anchors/sequences.
- **Cost:** real — new dependency, scene code, ~8–12 sprite poses. This is a Wave-2+ item, not foundation work; needs its own plan file before code.
- **Open:** whether the web version of this surface exists at all (see canvas-web caveat above).

### Cross-cutting constraint: tokens must triple-render + stay model-legible

User requirement (2026-12-03): the design system must serve **OpenUI** (Thesys generative-UI — a model composes screens from our component library), **Skia** (canvas scenes), and **React Native** (StyleSheet). Consequences:

- **Canonical values are renderer-neutral primitives only:** numbers, hex/rgba strings, numeric tuples. Renderer-specific formats are adapter output, never stored. Applied immediately: `easingTokens` now stores `[x1,y1,x2,y2]` tuples (spread into `Easing.bezier()` / Skia; `css.ts` derives `cubic-bezier()`), `grainOpacity` is `0.06` not `"0.06"`.
- **Web-only fields stay namespaced and must not leak into RN/Skia consumers:** `typeScale.display.fluidSize` (clamp string), `motion.shadowFloat` (box-shadow string), `typeScale.*.tracking` (em strings). If this list grows, split a `webTokens` surface to make the boundary mechanical rather than conventional.
- **Skia consumption is already free:** hex + rgba strings are valid Skia colors; spacing/radii numbers are canvas units; ms durations feed `withTiming` directly.
- **OpenUI consequence (the big one):** OpenUI's model never writes styles — it composes *components*. That means the "component layer" open question below is effectively decided in one direction: we need a small typed primitive set (`KeeperCard`, `Chip`, `ReceiptRow`, `Metric`, `Stack`…) with **semantic prop enums** (`tone="surface"|"raised"`, `tier`, `state`), tokens baked inside. Enforcement then happens at generation level — the model literally cannot emit off-token UI because hex values aren't expressible in its vocabulary. This is stronger than DS-7's lint (which only catches human/agent-written code).

#### DS-15. Token-bound component primitives, specced for OpenUI — `accepted`

- **What:** Define the minimal primitive set in `packages/brand` (or a new `packages/ui`) as platform-variant components (`.native.tsx` / `.tsx`) whose props expose token names, not values. Publish the library spec (OpenUI `createLibrary` + generated `*.spec.json`) so a future agent surface can compose screens on-token by construction.
- **Why it fits:** Hoardr is agent-native — "the model composes the interface" is likely how agent-answer surfaces, approval cards, and maybe waitlist/admin tooling get built. Skia + RN + web all need the same primitives anyway; OpenUI just makes the payoff concrete.
- **Where it lands:** `packages/ui` (new) or `packages/brand/components/`; spec JSON generated in CI.
- **Effort:** Medium-high — this is the real "component layer" decision, deferred until a wave owns it.
- **Open:** ~~OpenUI's RN runtime maturity~~ — **resolved 2026-12-03 (docs read):** `@openuidev/react-lang` **is** the RN runtime — host-agnostic React binding (no react-dom dep) rendering under RN's React host. Official Expo example at `thesysdev/openui/examples/app-frameworks/react-native` renders streamed Lang natively via `<Renderer />` (RN 0.83 / SDK 54). Earlier registry-based spike ("no RN runtime") was wrong — corrected here. Off-DOM rendering proven in `packages/ui/test/genui-render.test.ts` (Lang program → `<Renderer />` → primitives via `react-test-renderer`; package ships a `react-native` export condition). Remaining open item: EAS compat check on SDK 58 / RN 0.88 (example targets 54 / 0.83; zod ^4 required, we have 4.6.7 ✓). Pattern: backend defines library with `defineComponent` renderers → `null` for prompt generation; app defines its own library with native renderers. Plan 07's `ui://` MCP App cards are a separate generative-UI surface — evaluate both against the same `packages/ui` primitive set.

---

## Consolidated plan (agreed 2026-12-03)

All open questions resolved — see "Where we are" above for live status. Execution order, in dependency sequence:

- **Phase A — Landing page** (`apps/web`, `docs/LANDING.md`, `plans/archive/07-web-gtm`): owned by the plan 07 agent; our tokens/CSS vars/spec shipped ahead of it.
- **Phase B — Token-bound primitives** (DS-15, `packages/ui`): shipped ahead of schedule — designed abstractly rather than against real screens; expect refinement as Wave 1 adopts.
- **Phase C — Agent-composed UI** (OpenUI): spec layer + off-DOM render proof shipped (`genui.ts`, `genui-render.test.ts` — the `adapt()` wrapper is the app-side reference). What remains: `createLibrary` + `spec.json` in whichever app owns the first assistant surface (archived plans 06/07).
- **Landing token port — SUPERSEDED:** PR #23 (`feature/marketing-landing`) ported `marketing.css` onto `--hoardr-*` vars itself (including `--hoardr-radius-chip` — that var exists ✓) and annotated machine-scene raws with `/* tokens:allow */` (66 sites — a token gate with an allow-pragma exists in their lane; convention worth adopting repo-wide). **PR #23 hard-depends on this branch:** its vars have no fallbacks, so the landing renders broken colors if it merges before #20.
- **Phase D — The sift** (DS-14, Wave 2+): `plans/09-scan-sift-scene.md` spec'd; gated on the scan pipeline emitting real events.

**Resolved:** Tailwind removed (CSS vars distribute). Component layer = yes, via DS-15/OpenUI shape. Doc PR + tokens PR already shipped (`be26cb9`, `1747749`, `b8479c3`).

**Still open:** whether a web version of the sift exists (canvaskit-wasm cost vs. degrade-to-receipt); which wave file formally owns DS-15's `packages/ui`.

## Accumulated candidate list (all sources)

| ID | Item | Status | Effort |
|----|------|--------|--------|
| DS-1 | Confirmation beats for critical actions (§8) | accepted | S — doc |
| DS-2 | Fluid `clamp()` type tokens for web | accepted | S — tokens |
| DS-3 | Claim the craft in landing copy | accepted | S — copy |
| DS-4 | Keep iOS glass off dense surfaces (§11) | accepted | S — doc |
| DS-5 | Decide token distribution format (Tailwind `@theme` vs CSS vars) | accepted | S — config |
| DS-6 | W3C DTCG `tokens.json` export | rejected for now | — |
| DS-7 | Token lint gate (`check:tokens`) | accepted ★ | M — new script |
| DS-8 | Two-layer primitive→semantic restructure | accepted | S — tokens |
| DS-9 | Easing tokens (ease-out/enter, ease-in/exit, spring) | accepted | S — tokens |
| DS-10 | 60-30-10 canvas ratios documented (§5) | accepted | S — doc |
| DS-11 | Cinemagraph landing hero | accepted | M — landing build |
| DS-12 | Film grain on marketing canvas only | accepted | S — doc + CSS |
| DS-13 | Consolidated "Never" off-limits list | accepted | S — doc |
| DS-14 | Live-scan Skia scene ("the sift") | accepted | L — dep + scene + sprites |
| DS-15 | Token-bound primitives, OpenUI-spec'd | accepted | M-H — packages/ui |
