# @hoardr/ui — Token-bound primitives

Shared product primitives for `apps/web`, `apps/mobile`, and the Expo web export. Every component ships as platform variants: `Component.tsx` (DOM) + `Component.native.tsx` (React Native). Metro resolves `.native.tsx`; Next.js resolves `.tsx`.

## The contract

Props expose **token names, never values**. There is no `color`, `size`, `padding={17}` — only vocabulary:

- `tone` — `"surface" | "raised"` (surfaces) or accent tones
- `accent` — `"keeper" | "free" | "scan" | "danger" | "brand"` → scheme-aware semantic color tokens
- `gap` / `padding` — keys of `spacingTokens` (`1`=4px … `18`=72px)

This is deliberate: a caller — human, agent, or an OpenUI model composing screens — cannot express off-token UI through these components. Enforcement happens at the prop boundary, not at review time. Primitives resolve light/dark semantic colors internally through `useColorTokens()`; callers do not pass color schemes or raw values.

## Components

| Component | Purpose |
|---|---|
| `Stack` | Flex layout: `direction`, `gap`, `padding`, `align` |
| `Chip` | Pill label: `tone` (`AccentTone` or `"muted"`) |
| `Metric` | Mono fact pair: `label` (muted caps) + `value` (tabular-nums, optional `accent`) — the `94 scanned` pattern |
| `ReceiptRow` | Mono key/value row: `label`, `value`, optional `accent` + `divider` |
| `KeeperCard` | Surface container: `tone`, optional `accent` left strip, `padding` |
| `Text` | Type scale: `level`, `tone` (`InkTone` or `AccentTone`), `family` (`sans`/`mono`/`pixel`) |
| `Button` | Filled accent action: `label`, `tone`, `onAction` — 44px target, contrast-paired ink |
| `Sheet` | Bottom-sheet container: `tone`, `handle` bar, rounded sheet corners |
| `KeeperListing` | §10 keeper-card anatomy composed from the primitives: `title`, `distance`, `worth`, `freshnessLabel`, `actionLabel`, optional `valueLabel` + `image` slot (deterministic fallback) |

## Adding a primitive

1. Define props in `src/props.ts` — token-keyed unions only, no raw color/spacing types.
2. If it resolves tones, extend `src/tone.ts` — keep all tone→token mapping there (it's unit-tested).
3. Write `Component.tsx` + `Component.native.tsx` — identical prop signatures, with colors resolved inside the component through `useColorTokens()`.
4. Export from `src/index.ts`.
5. Extend `tests/unit/ui-primitives.test.ts` for any new tone mapping.

Never `Platform.OS` branching — file variants only (repo rule). No `style`/`className` escape hatches; if a consumer needs layout freedom, wrap the primitive in a `Stack`, don't pry it open.

## Adopting in an app

Add `"@hoardr/ui": "workspace:*"` to the app's `package.json` dependencies — the boundary DAG already permits `apps/web` and `apps/mobile` to import it. Root config (`tsconfig.base.json` paths, vitest aliases) is registered.

## OpenUI (`src/genui.ts`)

`genuiComponents` is the Hoardr-scoped spec vocabulary — one Zod schema per component (`.describe()` on every prop, flat shapes, ≤30 entries), each mapping to a primitive via `componentName`. Consumption paths:

- **Web (`/assistant`, plan 07):** wrap entries in `defineComponent` (`@openuidev/react-lang`), component = the `.tsx` primitive → `createLibrary` → CLI spec generation.
- **Native assistant:** map `componentName` → `.native.tsx` primitives over a `@openuidev/lang-core` parse — no official RN runtime exists; this spec is the shared contract either way.

`Action` is deliberately semantic: generated UI deep-links (`route` prop) back into app screens — it never mutates directly.

## Roadmap

- `spec.json` generation when plan 07's `/assistant` lands (DS-15, `docs/DESIGN_RESEARCH.md`).
- Skia scenes resolve `colorTokensByScheme` plus `tone.ts` mappings explicitly for canvas drawing (DS-14).
