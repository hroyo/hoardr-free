# UI_GUIDELINES — Hoardr Interface & Brand System

Canonical product UI guidance for Hoardr's mobile app, web surfaces, MCP App embeds, and marketing pages. This document translates the product principles in [`PRODUCT.md`](./PRODUCT.md), the positioning in [`docs/VISION.md`](./docs/VISION.md), and the execution quality of the Uncle Rudy reference site into Hoardr-specific rules.

**Authority:** this file is canonical for tokens, components, voice, and mascot/asset rules. [`docs/LANDING.md`](./docs/LANDING.md) consumes this file and owns only landing page structure and marketing copy. Where they overlap, this file wins.

> Reference reviewed: <https://www.unclerudy.app/?ref=onepagelove> on 2026-12-02. Use it as an execution-quality reference, not as a source of copied copy, layout, illustrations, or brand assets.

---

## 1. Design thesis

**Hoardr is a high-signal scavenger, not another marketplace feed.**

The interface should feel like a sharp agent already did the dirty work: scanned the pile, filtered the junk, checked freshness, and surfaced only what is worth acting on. Every screen should answer three questions quickly:

1. **What is worth my attention?**
2. **Why should I trust it?**
3. **What is the one action I can take now?**

Hoardr's personality comes from the tension between:

- **Scavenger wit** — raccoon-like resourcefulness, curiosity, and playful greed for overlooked value.
- **Early-internet honesty** — the supply is Craigslist, Freecycle, curb alerts; the brand wears that era proudly. Crude decoration, precise engineering.
- **Auditability** — receipts, evidence, freshness, provenance, and deterministic decisions.
- **Relief** — the user should feel the noise disappearing, not a new feed demanding attention.

If a design choice makes Hoardr feel like a noisy classifieds feed, a generic AI chatbot, or a meme app, it is off-brand.

**The clumsiness rule:** layout, typography rhythm, and usability are never clumsy — only the decoration is. The difference between intentional crude and accidental crude is edge discipline.

---

## 2. Locked brand decisions (2026-12-02)

These three decisions form one system and override anything elsewhere in this document or other docs:

1. **Photorealistic raccoon, collage-pasted.** A real animal cut out and pasted onto flat saturated color — no blending, no apology. The cut-and-paste crudeness IS the early-internet aesthetic, which is also the era of Hoardr's supply sources. One canonical animal across all poses and surfaces; canonical pose is paws-up, reaching for value. Never a cartoon variant of the animal. Props (trash cans, gems, receipts, badges) may be flatter/illustrated.
2. **Onest lowercase wordmark.** Onest (variable, OFL) at Black/ExtraBold weight, tight tracking, always lowercase `hoardr`. The mascot interacts with the wordmark — paws grabbing/climbing letters, peeking over the baseline — never floating beneath it as clip art.
3. **Split canvas.** Marketing/brand surfaces use saturated hyperlink blue (`brand-blue` below). Product UI (app, receipts, exchange threads, approval flows) stays dark and quiet. Onest + the raccoon + monospace numerals are the connective tissue across both.

---

## 3. What to borrow from the Uncle Rudy reference

| Reference pattern | Hoardr adaptation |
|---|---|
| High-contrast canvas with confident typography | Dark, focused product canvas so listing photos, receipts, and status accents carry the interface; saturated blue collage canvas for marketing. |
| One sharp promise above the fold | Lead with the outcome: `94 scanned · 3 worth your time` or `Free stuff you didn't know you absolutely needed.` Never open with generic AI copy. |
| Native platform feel in-product | Feel platform-native on iOS and clean/systematic on web product surfaces. Marketing may be loud; the product may not. |
| Glossy, singular primary CTA | Reserve the strongest visual treatment for the one action that matters: claim, approve, post, or connect an agent. |
| Dense visual proof instead of long explanations | Show the keeper card, receipt, scan counts, freshness, and demand proof. Let the product evidence be the marketing. |
| Mascot/sticker personality | Use the raccoon as punctuation and emotional reward, not as constant decoration. |
| Scroll reveal and pop motion | Subtle, purposeful motion with reduced-motion support. Product UI is faster and quieter than marketing UI. |

Do **not** borrow Uncle Rudy's exact purple palette, copy structure, wordmark, illustrations, black marketing canvas, or "roast" personality — nor its failure modes: full-viewport dead scroll zones, overlapping text/art collisions, and jargon-titled feature cards. Hoardr is playful, but its central trust contract is different: **proof before action**.

---

## 4. Voice and product copy

### Voice attributes

- **Concise:** prefer short declarative sentences.
- **Numeric:** concrete counts beat adjectives.
- **Proof-first:** every claim links to or previews evidence.
- **Resourceful:** clever scavenger energy without being chaotic.
- **Respectful:** never shame recipients, givers, or agents.

### Copy patterns

Use:

- `94 scanned · 3 worth your time` — canonical separator: U+00B7 middot, one space each side, everywhere
- `Worth it because it fits your crib want, is 0.8 mi away, and similar items sell for $120–$180.`
- `Verified available 6 min ago`
- `Receipt: photos sufficient · condition good · no veto flags`
- `14 people nearby want a crib`
- `Your agent found it. You approve the pickup.`

Avoid:

- "Revolutionary AI-powered marketplace"
- "Don't miss out!!!"
- "Act fast before it's gone" unless live freshness evidence supports it
- "Trust the model"
- Shame, manipulation, fake scarcity, or engagement-bait

### Microcopy rules

- Lead with the decision-relevant fact, then context.
- Use `keeper`, `pass`, `claim`, `receipt`, `freshness`, and `verified` consistently.
- Strictness tiers are named **Chill / Picky / Full Raccoon** (paw ratings 1/2/3). Never invent parallel vocabulary ("strict mode", "high threshold") in UI copy.
- Explain automation boundaries in plain language: `Physical pickup always needs your approval.`
- Never expose raw scraped PII in public UI, SEO pages, MCP responses, or marketing screenshots.

---

## 5. Color system

### Canvas decision (locked)

**Adaptive product neutrals; fixed brand colors.** Product v0 still ships with `userInterfaceStyle: "dark"` while screens migrate, but light and dark are now canonical token modes rather than a post-v0 afterthought. New mobile code must use the scheme-aware resolver (`useColorTokens()` from `@hoardr/ui`), never the static `colorTokens` dark alias. The activation sequence is deliberate: migrate navigation and pilot screens first, verify both schemes, then switch the app to `automatic` and add splash/icon/status-bar variants. Theme selection is system-by-default with a future explicit `system / light / dark` user override.

Brand identity colors do not invert or otherwise change across schemes. Product neutrals do adapt. Light mode is paper-influenced but not a mechanical inversion and does not use full `#D7D5CA` as the whole-app canvas. Public web pages and marketing surfaces remain fixed-brand compositions until their own explicit theme migration; they must not accidentally inherit product light/dark behavior.

### Product neutrals

| Token | Dark value | Light value | Use |
|---|---:|---:|---|
| `background` | `#000000` | `#F6F5F0` | Primary product canvas |
| `surface` | `#1A1A1A` | `#EFEDE6` | Cards, tiles, navigation shells |
| `surface-raised` | `#232323` | `#FFFFFF` | Sheets, drawers, hovered cards |
| `surface-input-start` | `#222222` | `#FFFFFF` | Input/top gradient stop |
| `surface-input-end` | `#343434` | `#E4E2D9` | Input/bottom gradient stop |
| `border-subtle` | `rgba(255,255,255,0.10)` | `rgba(23,21,16,0.08)` | Default card dividers |
| `border-strong` | `rgba(255,255,255,0.15)` | `rgba(23,21,16,0.14)` | Focused or elevated boundaries |
| `ink` | `#FFFFFF` | `#171510` | Primary text |
| `ink-muted` | `rgba(255,255,255,0.60)` | `rgba(23,21,16,0.62)` | Secondary text |
| `ink-placeholder` | `#8A8A8A` | `#6D6860` | Placeholder text only — never reuse for helper or body copy |
| `ink-inverse` | `#000000` | `#000000` | Text/icons on bright filled accents in both schemes |

### Adaptive accent text tokens

Fixed accent fills remain bright in both schemes. Text-sized accent usage must use these scheme-aware tokens so light mode remains AA-legible:

| Token | Dark value | Light value | Use |
|---|---:|---:|---|
| `keeper-pink-text` | `#FF6B87` | `#C81E4F` | Keeper text, chips, metadata |
| `free-green-text` | `#54EE7A` | `#157A3C` | Verified/positive text, chips, metadata |
| `scan-cyan-text` | `#38D6F6` | `#006C84` | Scanning/informational text, chips, metadata |
| `danger-red-text` | `#FF6568` | `#C52228` | Error/destructive text |
| `raccoon-gray` | `#9B9B9B` | `#6D6860` | Neutral illustration/secondary accent |

### Brand and accent colorways

| Token | Value | Use |
|---|---:|---|
| `brand-blue` | `#0B35F1` | Primary marketing canvas, brand moments, OG cards — and product utility actions (sign-in, save, submit). Pair with white ink. |
| `brand-paper` | `#D7D5CA` | Collage paper, editorial/newsprint zones, receipt stock. Pair with black/off-black ink. |
| `brand-orange` | `#FF5800` | Value actions (claim, connect agent, post a find), all marketing CTAs, found-value accent. Pair with `ink-inverse` black. |
| `keeper-pink` | `#FF6B87` | Keeper moments, gem badges, celebratory accents |
| `free-green` | `#54EE7A` | Verified availability, successful claim/redemption, positive freshness. Status semantics only — not the generic primary CTA. |
| `scan-cyan` | `#38D6F6` | Scanning, informational states, agent/system activity |
| `raccoon-gray` | scheme-aware | Neutral illustration/secondary accent; see adaptive table above. |
| `danger-red` | `#FF6568` | Errors, veto failures, destructive warnings |

### Brand color roles (locked grammar)

The three brand colors are **roles, not decorations**. The memory model:

> **Blue is the world and how you operate in it. Paper is the evidence. Orange is the treasure.**

| Color | Role | Meaning | Use | Never |
|---|---|---|---|---|
| `brand-blue` | **Identity / utility action** | "This is Hoardr" — and this is how you operate it. | Marketing canvas, splash, OG cards, logo moments — **and product utility actions**: sign-in, save, submit, next, form buttons. White text on blue fills. | Status meaning, decorative scattering, use on blue canvases (blue-on-blue is invisible — marketing actions are orange instead) |
| `brand-paper` | **Evidence / material** | "This is physical, printed, documented." | Collage paper, editorial zones, receipts, proof documents, cutout objects | Generic app background, cards that are not evidence, large product surfaces |
| `brand-orange` | **Found value / treasure action** | "This is worth something" or "this is the treasure move." | **Value actions**: claim, connect agent, post a find — and all marketing CTAs (orange is the only action color that survives on the blue canvas). Active selection, found-value highlights, rare motion hotspots | Ordinary utility buttons, form submits, errors, passive decoration, multiple competing orange elements |

Rules:

1. **Blue is the utility action color; orange is the value action color.** Sign-in, save, submit, and ordinary form buttons are blue (`tone="brand"`). Claim, connect-agent, and post-a-find — the actions that move treasure — are orange (`tone="value"`). If everything is orange, orange means nothing; scarcity is what makes the treasure color mean treasure.
2. **Marketing actions are always orange.** The marketing canvas is blue, so blue cannot act there. This is not a contradiction — the split-canvas doctrine already treats marketing and product as different compositions; each surface's action color is chosen against its own canvas.
3. **Paper is a material, not a neutral.** Use it when the object metaphor is paper, receipt, evidence, print, or collage — never as a generic background. In light mode, where neutrals are already paper-adjacent, paper surfaces must carry material cues (edges, rotation, shadow, texture, print layout) or the metaphor is lost.
4. **One brand color leads per composition.** Do not give blue, paper, and orange equal weight in the same viewport.
5. **Orange needs scarcity.** One dominant orange element per view — ideally the value action itself. Scarcity is even stricter on light canvases, where orange reads louder.
6. **Status colors are not brand decoration.** Pink, green, cyan, and red communicate state; they are never used merely to make a surface colorful — and never as button tones. A `free`/`scan`/`keeper` tone on an action button is drift; actions are `brand` (blue utility) or `value` (orange treasure), and status tones exist for badges, dots, and confirmations only.
7. **Brand colors stay fixed across light/dark.** Neutrals adapt; identity colors do not. In light mode, preserve the roles through hierarchy and material treatment rather than recoloring.
8. **Color never carries meaning alone.** Action and status still need labels or icons.
9. **Disabled actions go neutral.** A disabled control is not actionable, so it does not get an action color — disabled filled buttons render in neutral surface with muted text, never dimmed brand color. Opacity is pressed feedback, never a state encoding.

### Foreground on brand fills (locked pairings)

Text and icons on brand fills use these fixed pairings — never improvise:

| On fill | Foreground | Ratio | Notes |
|---|---|---:|---|
| `brand-blue` | white `#FFFFFF` | ~7.5:1 | AA at all sizes. Never black on blue. Secondary copy should not be low-opacity gray — use full-strength white or move it to a neutral surface. |
| `brand-paper` | warm black `#171510` | ~12.4:1 | Preserves the print/editorial feel. Never white on paper. Muted paper text must still pass AA. |
| `brand-orange` | black `#000000` | ~6.6:1 | The decisive action pairing. White on orange is only ~3.2:1 — **fails** for text. Action labels on orange are always full-strength black. |

The generalized rule:

> **Bright warm accents use black ink. Brand blue uses white ink. Paper uses warm black ink.**

Bright warm accents means all saturated fills except blue: `brand-orange`, `free-green`, `scan-cyan`, `keeper-pink`, `danger-red` — all take black (`ink-inverse`) foregrounds, matching what `@hoardr/ui` already does for filled tones.

### Green restraint (locked)

`free-green` means exactly one thing:

> **The system has verified something good, true, or available.**

Allowed uses:

- verified availability, freshness, or positive freshness state
- successful claim/redemption **confirmation** — after the action resolves, not the action itself
- completion/confirmed state, live/healthy operational indicators
- positive scan outcomes and verified proof markers (`proof attached`, `verified 40s ago`, checkmarks on confirmed items)

Forbidden uses:

- primary CTAs, sign-in/create-account buttons, ordinary submit buttons — that is orange's job
- loading spinners, pull-to-refresh tint, progress indicators — that is cyan's job (system working)
- decorative accents, empty-state branding, large fills, generic emphasis text
- generic "free stuff" labeling — free-ness is the product premise, not a status

The action/result distinction is the core discipline:

| Color | Meaning |
|---|---|
| `brand-orange` | **Treasure** — value actions and found-value highlights |
| `brand-blue` | **Act** — utility actions, the operator color |
| `free-green` | **Confirmed** — the positive result the system verified |
| `scan-cyan` | **Scanning** — the system is working |
| `keeper-pink` | **Keeper** — gems, desirability, celebration |
| `danger-red` | **Problem** — errors, veto, destructive |

Corollary: in marketing copy or product UI, **gems and keeper emphasis are pink, not green**. "You keep the gems" is a keeper statement — green would be decorative emphasis, which is forbidden.

### Approved contrast pairings (pre-verified — use these, don't improvise)

| Foreground | On | Ratio | Approved use |
|---|---|---:|---|
| `ink` white | `background`/`surface`/`surface-raised` | >15:1 | All text sizes ✓ |
| `ink-muted` | `background`/`surface` | ~7:1 | Body and secondary text ✓ |
| `ink-placeholder` | input gradient | ~2.9:1 | Placeholders only — never helper/body text ✗ for real content |
| black `#000000` | `free-green` | ~12:1 | Buttons, badges ✓ |
| black `#000000` | `scan-cyan` | ~11:1 | Buttons, badges ✓ |
| black/off-black | `brand-paper` | ~14.3:1 | Editorial/paper zones, all text sizes ✓ |
| black `#000000` | `brand-orange` | ~6.6:1 | Buttons, badges, large graphic accents ✓ |
| black `#000000` | `keeper-pink` | ~7:1 | Buttons, badges ✓ |
| `ink` white | `keeper-pink` | ~3.1:1 | ✗ fails for text — decorative badges only |
| `ink` white | `brand-blue` `#0B35F1` | ~7.5:1 | All text sizes ✓ — passes AA even at body size |
| `ink` white | `danger-red` | ~3.4:1 | Large/bold only — pair with icon |
| black `#000000` | `danger-red` | ~6:1 | Buttons ✓ |
| light `ink` `#171510` | light `background`/`surface`/`surface-raised` | >15:1 | All text sizes ✓ |
| light `ink-muted` | light `surface` family | ≥4.7:1 | Body and secondary text ✓ |
| light `*-text` accents | light `background`/`surface` | ≥4.5:1 | Text-sized accent usage ✓ |

Rules:

- Use one dominant accent per screen. Do not combine pink, green, and cyan at full strength in the same card cluster.
- White text on `brand-blue` `#0B35F1` passes AA at all sizes (~7.5:1). Long-form reading zones may still flip to white with off-black ink for comfort, but it's a design choice, not a contrast requirement.
- Never encode meaning by color alone; pair status color with an icon or label (`Verified`, `Stale`, `Vetoed`).
- **60-30-10 canvas budget.** Product screens: ~60% `background`, ~30% `surface`-family neutrals, ~10% single accent. Marketing: ~60% `brand-blue` or `brand-paper`, ~30% collage/negative space, ~10% `brand-orange` or one status accent. If a screen reads as more than ~10% accent color, the accent is doing layout work — pull it back.

---

## 6. Typography

| Role | Font | Use |
|---|---|---|
| Wordmark + display | **Onest** (variable font, Black/ExtraBold instances) | Wordmark always lowercase; marketing display headlines. All surfaces. |
| Body (all web surfaces) | **Onest 400/500** (same variable file as display) | Web body copy, product web UI, marketing body — single-voice system. Falls back to system stack. |
| iOS / Android product UI | **Onest** (same variable file) | Onest is the product voice on native too — the single-voice system extends into the app. System/SF/Roboto render only OS-controlled chrome we cannot style (alerts, share sheets, pickers, menus). |
| Functional mono | **Geist Mono** | Facts: receipt rows, timestamps, spend caps, ledger values, provenance, product scan counts. Quiet, engineering voice — never decorative. |
| Display pixel | **VT323** (Google Fonts, OFL) | Theater: marketing hit counters, scan tickers, rail labels, `94 scanned · 3 worth it` badges, tier-picker paw counters. Display sizes ≥18px only — never body text, never product UI facts. |

Pairing discipline — single-voice system:

- **Onest is the only sans.** Wordmark, display, and body all come from one variable file (100–900); contrast inside the system comes from weight, size, color, and the mono/pixel voices — never from a second sans. Do not introduce Inter, Geist Sans, or any other grotesque "for body text."
- Hierarchy tools in order: weight (Black display / 500 emphasis / 400 body) → size/tracking → `ink` vs `ink-muted` → mono/pixel voices.
- **Geist Mono is for facts, VT323 is for theater.** These two carry all typographic contrast. Never mix the two in the same component; never use VT323 where accuracy/trust is the point.
- **Form field labels are machine annotations, not sans microcopy.** Every labeled input renders its label in Geist Mono, lowercase (`email`, `want`, `latitude`) — the quiet engineering voice of the machine requesting evidence. This is a system-level voice decision implemented once in the shared form control; never hand-style field labels in Onest, never title-case them, and no decorative prefixes or numbered rails — the mono voice carries the texture on its own.
- Onest is slightly wide at small sizes — if dense product surfaces (tables, receipt rows) feel cramped, give Geist Mono more of the load there rather than reintroducing a second sans.
- VT323 minimum size 18px — pixel fonts have no small-size hinting and turn to noise below that.
- Onest + Geist Mono ship via `next/font` self-hosted (Onest as the variable file — one payload covers wordmark, display, and body); VT323 loads on marketing routes only (subset to numerals + needed glyphs where possible — it's decoration, don't pay full font cost for it).
- Max 3 custom families total (Onest, Geist Mono, VT323). No additions without a documented role.
- **Native font loading (locked, verified against Expo SDK 58):** the variable `Onest-Variable.ttf` is the correct shipping form on iOS and Android — do not split it into static instances. iOS resolves `fontWeight` to the closest named instance and our file declares all nine (Thin 100 → Black 900), so every weight the type scale uses (400/500/600/700/800) renders exactly. Android reads the `wght` axis directly. Use round-hundred `fontWeight` values only; if a non-round weight is ever needed, use `fontVariationSettings` (e.g. `"'wght' 750"`) rather than letting iOS snap implicitly. Geist Mono and VT323 ship as bundled fonts in the app the same way.

### Type scale

| Style | Size / line | Weight | Use |
|---|---:|---:|---|
| Display | 40 / 44 max on web hero; 34 / 40 mobile | 800 | Marketing promise, major empty states |
| Title | 28 / 34 | 800 | Screen titles |
| Headline | 20 / 26 | 700 | Card titles, section headers, drawer titles |
| Body | 17 / 24 | 400 | Default reading text |
| Label | 15 / 20 | 700 | Buttons, chips, interactive labels |
| Caption | 13 / 18 | 400 | Timestamps, provenance, helper copy, machine annotations |

**Scale logic (locked, evidence-based 2026-12):** the scale is a usage-verified inventory — every stop exists because product screens already reached for it, and every weight is the weight those screens actually rendered. High contrast comes from the **missing middle**: nothing exists between headline 20 and title 28, or between title 28 and display 40. The mush steps (18, 22, 24) are banned — sizes that close read as accidents, not hierarchy. The small end (13/15/17) is deliberately dense: those voices separate through weight, color, and the mono/pixel families rather than size. Three weights only — **400 quiet reading, 700 interactive/evidence, 800 titles and display** — because weight is a hierarchy channel, and if everything is bold nothing is. Never invent in-between sizes or weights at the usage site: if the scale feels wrong for a surface, the scale is wrong — change it in `@hoardr/brand`, not locally.

Rules:

- Negative tracking (`≈ -0.015em`) on Display/Title only. Body text uses default tracking.
- Keep body copy under ~70 characters per line on web.
- Scan counts use monospace/tabular figures always — `94 scanned · 3 worth your time` should feel like a hit counter.
- Do not use all-caps for long explanatory text; reserve it for tiny metadata labels.

---

## 7. Shape, spacing, and depth

### Grid and spacing

- 4 pt/px base grid; steps 4, 8, 12, 16, 20, 24, 32, 40, 56, 72.
- Card padding: 16 compact mobile, 20–24 larger surfaces.
- Never compress tap targets below accessibility minimums.

### Radii (exact values — no ranges)

| Token | Radius | Use |
|---|---:|---|
| `radius-chip` | 999 px | Pills, status chips, filter chips — machine vocabulary |
| `radius-control` | 2 px | Inputs, buttons — sharp early-internet form surfaces |
| `radius-card` | 8 px | Keeper cards, receipt rows, feature tiles |
| `radius-card-compact` | 6 px | Dense feed items |
| `radius-sheet` | 30 px | Bottom sheets, drawers, modals |
| `radius-icon` | platform squircle | App icons (use platform masking, no manual radius) |

**Shape semantics (locked): sharp is structure, round is machine.** Evidence/document surfaces — inputs, buttons, cards, paper — use sharp corners: crisp rectangles are the early-internet form era, and cut paper does not have rounded edges. Capsule is reserved for machine vocabulary: hit counters, scan badges, status pills, filter chips. Medium rounding (10–16 px controls) is banned as a shape-agnostic default: it is the generic template signature and belongs to no part of Hoardr's grammar. Tension is deliberate — soft Onest letterforms inside crisp rectangular containers.

**Scoped exception — the auth threshold is hospitality, not workbench.** On the pre-auth surfaces (sign-in, sign-up, phone verification) primary action buttons are fully rounded pills (`shape="pill"`, radius 999). The guest has not entered the machine yet: the doorstep is a consumer invitation, and the pill is the friendliest possible shape for the one decision we are asking them to make. The moment they are inside, sharp evidence-world takes over. This exception covers action buttons on auth surfaces only — inputs stay sharp, in-product actions stay sharp, and the chooser's neutral provider buttons follow the surface they sit on.

### Depth

- Depth on dark UI comes from tonal elevation + 1 px translucent borders, not shadows — black shadows on `background` are nearly invisible.
- Shadows are reserved for elements floating over imagery or the marketing collage (CTAs, sticker edges): single soft `0 8px 15px rgba(0,0,0,0.18)`.
- Inputs and primary CTAs may use the vertical gradient trick: slightly lighter top edge, darker middle, controlled bottom highlight.

---

## 8. Motion and feedback

Motion is part of the product's evidence system, not decoration. Product motion is quiet, fast, and spatially meaningful; brand motion may be tactile and scrappy, but never makes the interface feel like a casino or blocks the task.

Motion tokens (exact values):

| Token | Value | Use |
|---|---:|---|
| `motion-fast` | 150 ms | Micro-interactions, hover/press |
| `motion-base` | 200 ms | Product UI transitions |
| `motion-slow` | 250 ms | Sheets, larger product state changes |
| `motion-marketing` | 450–700 ms | Marketing and first-run brand-theater reveals only, low-amplitude fade/rise |

### Choosing the motion pattern

Use the pattern that matches the relationship being communicated. Do not apply one blanket transition everywhere.

| Situation | Canonical pattern | Rule |
|---|---|---|
| Push/back navigation | Platform-native slide/parallax | Preserve hierarchy; reverse direction on exit |
| Peer navigation or ordered steps | Shared-axis slide | Movement direction must match forward/backward order |
| Sheet, modal, drawer | Vertical slide plus scrim | The surface has a physical offscreen origin |
| Persistent container changing state | Container transform or in-place transition | Keep the object stable while its contents/state change |
| Unrelated destinations or content replacement | Fade-through | No meaningful spatial relationship exists |
| Image or state swap inside a stable frame | Fade/crossfade | The container persists; sliding implies false motion |
| Inserted list item or inline notice | Small rise + fade, or layout transition | Show where content appeared without theatrical travel |
| Frequent controls and dense product surfaces | Usually no enter animation | Press/selection feedback is enough |
| Direct manipulation | Spring/finger-following motion | Motion must track the gesture and preserve velocity |

Fades are not forbidden. A fade is correct when elements merely replace one another or when translation would communicate a location change that did not happen. Slides are correct when position itself carries meaning. Component-level movement should normally combine only a small translation (about 2–8 px) with opacity; never send small controls on screen-scale journeys.

### Canonical rules

- **No motion without a job.** Every animation must communicate continuity, causality, hierarchy, status, or feedback. If removing it loses no information, remove or minimize it.
- **Movement means location.** Do not translate an element unless its position, origin, or navigation relationship is meaningful.
- **Ease motion in and out by default.** Ordinary UI should accelerate and settle naturally rather than moving at a constant robotic speed or stopping abruptly. Constant velocity is reserved for continuous mechanical/physical systems — conveyors, tickers, spins, and authored object physics.
- **Spring only for physical gestures or intentionally physical brand objects** — sheets, drags, direct manipulation, mascot/collage objects. Never spring ordinary programmatic product transitions.
- **Motion must reverse coherently.** Whatever direction a surface enters from, it exits back toward. Do not reveal from the top and dismiss sideways.
- **Do not block interaction.** Users can tap through, interrupt, or cancel nonessential animation; critical state remains visible even if animation is skipped.
- **Frequent interactions stay nearly instant.** Feed browsing, filtering, typing, tabs, and repeated rows do not perform entrance choreography.
- **Small components use small motion.** Cards, chips, badges, inputs, and buttons do not slide across the screen; use opacity, tiny translation, scale limited to a few percent, or color/state feedback.
- **Activation is a deliberate beat.** When a disabled action control becomes enabled — the moment a form turns valid — the control acknowledges with one small pulse: scale 1 → 1.035 → 1 over ~220 ms (enter easing up, standard easing down), paired with the neutral-to-brand color snap. This is causal feedback, not decoration: the machine confirming the evidence is complete. It fires only on the disabled→enabled transition of a mounted control — never on mount, never as entrance choreography — and is skipped entirely under reduced motion.
- **Depth must be coherent.** Near objects are larger, faster, more opaque, and visually in front; far objects are smaller, slower or lower-amplitude, less opaque, and visually behind. Do not run the same motion unchanged at every depth.
- **Modal/sheet entrances may use a gentle spring**; no bounce in trust-critical flows.
- **Brand theater is scoped.** Mascot, collage, and scanning motion may be expressive in marketing, first-run onboarding, empty states, and rare celebration moments. It must not leak into high-frequency product workflows.
- **Bespoke authored set-pieces are exceptions, not a third system.** A deliberately choreographed mascot/onboarding sequence may use an authored timeline outside the reusable duration tokens, but it must be documented in `docs/MOTION.md`, remain nonblocking, respect reduced motion, and not establish a new general-purpose duration.

### Hoardr motion personality

- **Scanning is precise and mechanical.** Counters, scan states, and verification progress feel like a machine processing evidence.
- **Found objects are physical.** Cards, collage scraps, and mascot interactions may rotate, fall, or settle with weight.
- **Receipts and verdicts are deliberate.** A keeper verdict, approval, or pickup confirmation should feel recorded, not flashy.
- **The raccoon may be playful; the evidence must stay sober.** Never decorate listing photos, receipts, verification states, prices, or trust-critical copy with distracting motion.

### Reduced motion and feedback

- Respect `prefers-reduced-motion` and the platform reduced-motion setting everywhere.
- Reduced motion does not mean missing feedback. Replace movement with instant state changes or simple opacity transitions while preserving labels, state, ordering, and completion feedback.
- Remove nonessential transforms, large travel, rotation, parallax, oscillation, and repeated motion. Marketing pages and onboarding must render complete and legible with zero animation.
- Haptics on mobile are reserved for meaningful state changes: claim approved, want saved, verification complete. They supplement visual feedback; they do not replace accessible visual state.
- Loading states name the work being done: `Checking availability…`, `Judging photos…`, `Scanning new listings…`
- **Confirmation beats on critical actions.** Claim approvals, pickup confirmations, and other infrequent high-stakes actions show a labeled intermediate state (≥ `motion-base`) before resolving — never an instant silent flip. Perceived reliability beats raw speed here; an approval that resolves in 0 ms reads as if nothing happened. High-frequency flows (feed, filters, browsing) are exempt — speed still wins there.

### Implementation boundary

- Reusable durations and easing values come only from `motionTokens` and `easingTokens` in `@hoardr/brand`; do not hardcode one-off durations or cubic-bezier values in screens or shared primitives.
- Animate compositor-friendly properties — opacity and transform — rather than layout properties such as width, height, top, or left.
- React state owns product truth; animation libraries own transient motion. Do not mirror animation frames back into product state.
- Web brand theater must render a useful static first or final frame before JavaScript. Hydration either continues the existing timeline or skips forward; it never visibly restarts the same cinematic.
- Large set-pieces need a complete reduced-motion, no-JS, and constrained-viewport representation. Do not shrink chaotic theater until it becomes illegible.
- Exactly one representation of a motion scene is active and accessible at a time. Decorative duplicates and animated mascot layers are non-interactive and hidden from assistive technology.
- Text reveals are accessibility content, not visual tricks: assistive technology receives the complete text, and reduced motion shows the complete text immediately.
- Set-piece lifetimes derive from the authored timeline — maximum delay plus duration plus intentional trailing tail — never from an unrelated hardcoded timeout. Re-triggering is guarded so taps cannot stack duplicate instances.
- Motion systems sleep when offscreen, clamp large frame-time deltas, cache measurements outside per-frame layout reads, use passive listeners where possible, and clean up animation frames, observers, listeners, timers, and generated DOM on teardown.
- Reduced-motion behavior is part of the component contract, not an afterthought.
- Detailed rationale, examples, and the review checklist live in [`docs/MOTION.md`](./docs/MOTION.md); this section remains the binding rule on conflict.

---

## 9. Iconography and imagery

- **Glyph source:** SF Symbols on iOS/Expo; Lucide (or nearest-equivalent open set) on web. Do not mix additional icon sets.
- **Custom glyphs** are limited to brand marks: paw print (1/2/3 filled states for strictness tiers), scan-counter motif. Draw once as SVG master, export per platform.
- **Listing photography** is user-shot and ugly by nature. Treatment rules: uniform aspect ratio (4:3) with center crop in feeds; full aspect preserved in detail view; no duotone, filters, or heavy treatment on item photos (authenticity is evidence); blur-pad rather than crop when the full object shape matters for judgment.
- **Raccoon cutouts never overlay listing photography** — they sit on flat color or brand surfaces only.
- **Film grain is a marketing-only texture.** A subtle grain overlay (`grainOpacity` token, ~4–8%) may sit on `brand-blue` collage zones to sell the analog cut-and-paste feel. Never on product UI, listing photos, or receipts — there it would fake evidence, not sell personality.

---

## 10. Core component guidance

**Primitives first.** Shared primitives live in `packages/ui` (`@hoardr/ui`): `Stack`, `Chip`, `Metric`, `ReceiptRow`, `KeeperCard`. Their props take token names (`tone="raised"`, `accent="keeper"`, `gap={4}`), never raw values. Prefer them over hand-rolled markup; when a needed primitive doesn't exist, add it to `packages/ui` with `.tsx`/`.native.tsx` variants rather than inlining a one-off. Raw token consumption (§5–§8) is still correct for page-level layout and bespoke marketing collage — primitives are for repeated product surfaces.

### Scan summary banner

Canonical pattern: `94 scanned · 3 worth your time` (U+00B7 middot, one space each side).

- Scan count and keeper count first, monospace numerals.
- `scan-cyan` for scanning state; `keeper-pink` or `free-green` for completed keeper discovery.
- Include time scope or freshness when relevant: `in the last hour`, `updated 2 min ago`.
- Never show a bare feed without explaining whether the system is scanning, waiting, or empty.

### Keeper card

Required information hierarchy:

1. Photo or listing visual (4:3 crop, per §9)
2. Title/category
3. Distance and neighborhood-level location cue for physical items
4. Estimated fair value and price badge when applicable
5. One-sentence worth explanation
6. Freshness badge (`Verified 6 min ago`)
7. Primary action (`Claim`, `Review approval`, `View receipt`)

Rules:

- The worth explanation is not optional metadata; it is part of the product promise.
- Photos must have deterministic fallback states.
- Do not expose exact scraped-giver contact details in public cards.

### Receipt drawer

Receipts are the trust centerpiece.

- Group evidence into scannable sections: verdict, fit, condition, freshness, vetoes, provenance.
- Show typed battery answers as labeled rows, not raw model transcripts.
- Make deterministic checks visually distinct from model judgment.
- Include source attribution and verification timestamps.
- Strip or redact scraped PII before rendering public/shared receipts.
- Empty or insufficient evidence must say so plainly; never imply confidence the system does not have.

### Claim and approval flow

- Exactly one dominant primary action per step.
- Physical claims always require visible human approval; do not hide this boundary.
- Approval cards show the item, fit reason, value estimate, freshness, and consequences of approving.
- Typed choices before free text: pickup windows, accept/decline, still-looking states.
- Destructive or irreversible actions need explicit confirmation and `danger-red` treatment.

### Wants manager

- Wants are standing mandates, not ephemeral search queries.
- Strictness uses the named tiers: **Chill / Picky / Full Raccoon** with paw ratings 🐾/🐾🐾/🐾🐾🐾. Numeric thresholds may exist underneath but are never the primary interface.
- Pickup windows, max distance, and exclusions editable in structured controls.
- Agent-declared wants need provenance: `Declared by Claude on your behalf`.

### Empty, waitlist, and low-density states

- Never present a ghost-town feed as if it were a failure of the user.
- Use demand proof where available: `14 people nearby are waiting for a crib.`
- Outside active zones, route to waitlist state with clear activation criteria.
- Empty states may use the raccoon as light personality (sleeping pose for quiet days), but the copy must remain useful.

### Giver composer

- AI prefill is assistance, not authority.
- Show extracted title/category/condition as editable fields.
- Photo upload state must make publication status obvious.
- `Still available?` responses are quick structured actions before free-form messaging.

---

## 11. Platform guidance

### Mobile (Expo)

- Platform navigation expectations, bottom sheets, large tap targets, Dynamic Type where supported.
- Minimum tap target: 44 × 44 pt.
- Primary actions within thumb reach for claim/approval flows.
- Virtualized feeds for keeper/history lists.
- Expo/system primitives before custom visual clones.
- Simulator verification runs exclusively through EAS Cloud; never local Xcode, `simctl`, `adb`, or local dev builds.
- **System glass stays on chrome, never on content.** Whatever translucency the platform applies to nav/tab bars is fine, but keeper feeds, receipts, approval cards, and any dense data surface render on solid fills. Blur under dense content kills legibility, and iOS Reduce Transparency strips it anyway — a surface that only reads well through glass reads badly for someone.
- **Navigation chrome is platform-native, always.** Back buttons, close buttons, and toolbar controls use the platform's own idioms through `NativeBackButton`-style platform variants: liquid glass chevron (`GlassView isInteractive` + SF Symbol `chevron.left`) on iOS 26+, plain native symbol button on older iOS, Material ripple icon button on Android. Never colored text links as back controls (`← back` in an accent color is doubly wrong: hand-rolled chrome plus a misused status color), never SF Symbols on Android or Material glyphs on iOS, and never one platform's chrome idiom on the other.

### Web (Next.js)

- Marketing pages use the collage/blue/brutalist treatment — dramatic spacing, side rails, hit-counter motifs. Crude decoration, precise engineering: rails labels must be functional (anchors, live tickers), never decorative noise.
- Product/public utility pages — receipts, giver replies, takedown, agent connection — are compact and task-oriented, using product tokens (dark by default until their explicit adaptive migration).
- Public receipt and SEO pages must render useful content without sign-in, with no dependence on JS animation for content visibility.
- Demand pages lead with aggregate proof (`14 people in San Francisco want a crib`) and a clear giver CTA.
- Do not publish raw scraped PII in any SEO, public receipt, or marketing surface.

### MCP App embeds

- Glanceable action surfaces, not miniature versions of the whole app.
- One keeper, one receipt summary, one action cluster.
- Compact type, obvious buttons, stateful confirmations.
- External agents must be able to complete canonical tasks without hidden browser-only assumptions.

---

## 12. Never list (quick reference)

Consolidated off-limits — the per-section rules above remain canonical, this list exists so an agent (human or otherwise) can scan the boundaries in one place. If a rule would need a follow-up question to apply, it isn't specific enough yet.

- No glassmorphism, backdrop blur, or translucency on content surfaces — tonal elevation + borders only. (§7, §11)
- No shadows on the dark product canvas; `shadowFloat` is for elements floating over imagery/collage only. (§7)
- No second sans serif — Onest is the only sans. No Inter, Geist Sans, or other grotesques. (§6)
- No VT323 below 18px, and never for facts — facts are Geist Mono. (§6)
- No duotone, filters, or heavy treatment on listing photography. (§9)
- No raccoon cutouts over listing photography. (§9)
- No orange on ordinary utility buttons — orange is the treasure action (claim, connect agent, post a find) and marketing CTAs only; utility actions are blue. (§5)
- No green CTAs, green loading/refresh indicators, or decorative green emphasis — `free-green` is verified-positive system truth only; utility actions are blue, treasure actions are orange, scanning is cyan, gems/keepers are pink. (§5)
- No white text on `brand-orange` or `brand-paper` — bright warm fills take black ink, blue takes white, paper takes warm black. (§5)
- No unapproved foreground/background pairings — use the pre-verified contrast table. (§5)
- No more than one dominant accent per screen; never combine pink+green+cyan at full strength in one cluster. (§5)
- No all-caps for long explanatory text; tiny metadata labels only. (§6)
- No meaning encoded by color alone — pair with icon or label. (§5)
- No instant silent resolution of critical actions — confirmation beats required. (§8)
- No decorative motion in high-frequency product UI; brand theater stays scoped, and trust-critical flows never bounce. (§8)
- No film grain outside marketing collage zones. (§9)
- No medium-rounded (10–16 px) controls or inputs — sharp corners are the structural shape; capsule belongs to machine vocabulary only. (§7)
- No hardcoded colors/radii/durations in app code — values come from `@hoardr/brand` tokens. New mobile code uses `useColorTokens()`; new static `colorTokens` imports are ratcheted by `check:tokens`. (enforced by `check:tokens`)
- No `Platform.OS` branching in shared mobile components — platform file variants only. (§11, AGENTS.md)
- No text-link or hand-drawn back controls in product UI — navigation chrome is platform-native: liquid glass chevron on iOS, Material ripple icon on Android. (§11)
- No raw scraped PII in public UI, receipts, SEO pages, or marketing. (§4, §11)
- No parallel vocabulary for strictness tiers — Chill / Picky / Full Raccoon only. (§4)

---

## 12. Mascot and asset usage

**Art direction (locked):** photorealistic raccoon, collage-pasted on flat saturated color. One canonical animal; canonical pose is paws-up, reaching for value. The cut-and-paste crudeness is the point — but edges are always clean.

Current asset state (2026-12): the pre-pipeline `assets/` exploration folder was removed from the repo — exploration binaries don't belong in the product repo. Reference material is preserved outside the repo at `~/Documents/Hoardr-brand-scratch/`:

- `raccoon-cutout-raw.png` — generation reference for the character sheet; visible edge fringing, never production art.
- `icon-1024-candidate.png` — most app-icon-ready exploration (black rounded-square, raccoon); interim direction until the pipeline produces finals.
- `mascot-sketch.png` — does not fit the locked direction for product/marketing use. If kept at all, caged to editorial "field notes" contexts.
- `icon-variant-01.png` — one colorway exploration kept as a sample; the rest were discarded. Colorways are explorations, not a license to use every color at once.

Production brand assets ship through `packages/brand` (Wave 0 deliverable 1b), generated by the character-sheet-first pipeline — never committed as loose binaries in repo root folders.

Rules:

- The raccoon is a clever scavenger reaching for value — curious, quick, resourceful. Never mean, mocking, or childish.
- One canonical animal everywhere: app icon, product empty states, marketing, push art. Never a cartoon variant. Props may be flatter/illustrated; the animal never is.
- The mascot interacts with the Onest wordmark — paws grabbing/climbing letters or peeking over the baseline — never floating beneath it as clip art.
- Production pipeline: photorealistic character sheet first (canonical animal, multiple angles, passed as reference for all pose generation) → automated edge cleanup → consistent thin white keyline/sticker outline when overlapping busy areas (~3–4% of asset width) → transparent WebP at 1x/2x/3x.
- Test every cutout on `brand-blue` and on black — fringing invisible on white screams on saturated color.
- Clear space around the mascot; never crop paws or face in small icon usage.
- No AI-generated placeholder art ships without edge cleanup and explicit approval.

---

## 13. Accessibility and trust requirements

- WCAG AA for text and interactive controls, using the pre-verified pairings in §5.
- Never rely on color alone for verdicts, freshness, or errors.
- Every image: meaningful alt text or explicit decorative designation. Alt text carries the personality: `Raccoon reaching up with both paws`, not `raccoon image`.
- Visible focus states on web and keyboard-navigable surfaces.
- Dynamic type/text scaling without truncating critical claim/approval copy.
- Reduced motion supported everywhere; marketing renders complete with zero animation.
- Error messages specific and actionable: `We couldn't verify availability. Try again or pass.` — never `Something went wrong.`
- Trust-critical UI must survive offline/mock verification: keeper feed, receipt, claim approval, pass, want creation, exchange thread, giver composer.

---

## 14. UI review checklist

This checklist is part of the PR template for any PR touching `apps/web`, `apps/mobile`, or `assets/`; reviewers confirm each item against the `verify:web` / `verify:mobile` screenshot artifacts.

- [ ] The screen answers what is worth attention in under 5 seconds.
- [ ] The one-sentence worth explanation is visible or one tap away.
- [ ] Freshness/verification state is explicit.
- [ ] The strongest CTA maps to the user's next real action.
- [ ] Physical claims clearly require human approval.
- [ ] Receipts expose evidence without leaking scraped PII.
- [ ] Color accents are restrained and use approved pairings (§5).
- [ ] Motion is subtle and reduced-motion safe.
- [ ] Mascot usage is the canonical photoreal animal, edge-clean, personality without trust cost.
- [ ] Strictness uses the named tiers (Chill / Picky / Full Raccoon), not invented vocabulary.
- [ ] The screen still works with empty, stale, insufficient-evidence, and out-of-zone states.
- [ ] Layout and usability are precise — clumsiness lives only in the decoration.
