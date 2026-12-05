# Plan 09 — Live-Scan Scene ("the sift") (Wave 2+)

- **Wave:** 2+ (post-integration — gated on the scan pipeline emitting real events)
- **Depends on:** merged Wave 1 + Wave 3 reality. The historical Wave 2 integration plan is closed; do not reopen it.
- **References:** `docs/DESIGN_RESEARCH.md` (DS-14 architecture decision), `UI_GUIDELINES.md` (§5 canvas budgets, §8 motion, §12 Never list), `packages/brand/assets/mascot/sprites/README.md` (sprite pipeline spec)

---

## Objective

Build the realtime scan theater surface: a Skia `<Canvas>` scene where a paper-puppet raccoon sifts incoming listing sprites through judge stages — items enter, get evaluated, exit as keeper or junk — plus Reanimated HUD chrome (scan counter, battery-of-checks indicator, tier display). It visualizes the actual pipeline; it is theater layered on real events, never a canned animation.

---

## Exclusive Write Ownership

- `apps/mobile/src/app/(scan)/**` (or the scan/activity route group chosen at implementation time)
- `apps/mobile/src/components/sift/**`
- `packages/brand/assets/mascot/sprites/**` (generated frames + packed sheets + `atlas.json`)

## Read-Only Dependencies

- `packages/brand/**` (tokens, mascot character sheet)
- `packages/ui/**` (HUD chrome primitives: `Metric`, `Chip`, `Text`)
- `packages/contracts/**` (scan/judge event stream types)

## Do Not Touch

- `packages/contracts/**` (frozen — event-shape changes require a standalone contract PR)
- `apps/web/**`, `apps/api/**`, `apps/worker/**`
- `apps/mobile/package.json` dependency additions except via `npx @expo/agent-cli install`

---

## Deliverables

- [ ] `react-native-skia` (v3 line, Graphite — not `@shopify/react-native-skia` v2) + `react-native-worklets` bump to ≥0.14 installed via `npx @expo/agent-cli install`.
- [ ] Sprite assets: pose set per `packages/brand/assets/mascot/sprites/README.md` (8–12 poses), packed per-density sheets + generated `atlas.json` (frames, anchors, sequences, fps).
- [ ] Skia scene component: `<Atlas>` + `useRSXformBuffer` sprite rendering (one `drawVertices` call), `useFrameCallback` fixed-step loop, single shared `useTimestamp` clock, SharedValue-only animation state (no per-frame `setState`, no JS-thread shared-value reads, disposed per-frame NativeState).
- [ ] Reanimated chrome around the canvas: `Animated.Text` scan counter (`Metric` primitive for static chrome), battery-of-checks indicator, tier paw display.
- [ ] Honest-state behavior: empty/waitlist renders the existing scan-summary banner, not the scene; reduced-motion renders the static summary (§8 requirement — scene must be fully legible at zero animation).
- [ ] Token discipline: scene colors/opacity/durations from `@hoardr/brand` (`tone.ts` mappings for verdict accents); one dominant accent on screen at a time per §5.
- [ ] Web behavior decided at implementation: canvaskit-wasm (~3MB) vs. degrade-to-receipt on the EAS static export. Default: degrade — the `.web.tsx` variant renders the receipt/banner, scene is native-only.

## Verification gate

- [ ] `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` pass (token-gate test must not flag scene code — sprite colors route through tone helpers).
- [ ] EAS build artifact (never local sim — repo rule) with a screen recording proving: 60fps during a live scan, correct keeper/junk verdict flashes, honest idle state when the pipeline is quiet, reduced-motion fallback.
- [ ] No fabricated throughput: scene is demonstrably driven by the event stream (log correlation or a recorded fixture replay, not hardcoded item flow).
