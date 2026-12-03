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

**Dark-only for product v0.** The app, receipts, and approval flows ship dark-only in v0; light mode is an explicit post-v0 decision, not an accident. Public web pages (shared receipts, SEO) render dark regardless of system preference — verify legibility in light-mode browsers with bright surroundings. Marketing surfaces use `brand-blue` and collage zones, not the product dark canvas.

### Product neutrals

| Token | Value | Use |
|---|---:|---|
| `background` | `#000000` | Primary product canvas |
| `surface` | `#1A1A1A` | Cards, tiles, navigation shells |
| `surface-raised` | `#232323` | Sheets, drawers, hovered cards |
| `surface-input-start` | `#222222` | Input/top gradient stop |
| `surface-input-end` | `#343434` | Input/bottom gradient stop |
| `border-subtle` | `rgba(255,255,255,0.10)` | Default card dividers |
| `border-strong` | `rgba(255,255,255,0.15)` | Focused or elevated boundaries |
| `ink` | `#FFFFFF` | Primary text |
| `ink-muted` | `rgba(255,255,255,0.60)` | Secondary text |
| `ink-placeholder` | `#8A8A8A` | Placeholder text ONLY — fails AA on input backgrounds; never reuse for helper or body copy |

### Brand and accent colorways

| Token | Value | Use |
|---|---:|---|
| `brand-blue` | `#0B35F1` | Marketing canvas, brand moments, OG cards. Not used inside product UI except small brand marks. |
| `keeper-pink` | `#FF6B87` | Keeper moments, gem badges, celebratory accents |
| `free-green` | `#54EE7A` | Verified availability, successful claim/redemption, positive freshness |
| `scan-cyan` | `#38D6F6` | Scanning, informational states, agent/system activity |
| `raccoon-gray` | `#9B9B9B` | Neutral illustration/secondary accent |
| `danger-red` | `#FF6568` | Errors, veto failures, destructive warnings |

### Approved contrast pairings (pre-verified — use these, don't improvise)

| Foreground | On | Ratio | Approved use |
|---|---|---:|---|
| `ink` white | `background`/`surface`/`surface-raised` | >15:1 | All text sizes ✓ |
| `ink-muted` | `background`/`surface` | ~7:1 | Body and secondary text ✓ |
| `ink-placeholder` | input gradient | ~2.9:1 | Placeholders only — never helper/body text ✗ for real content |
| black `#000000` | `free-green` | ~12:1 | Buttons, badges ✓ |
| black `#000000` | `scan-cyan` | ~11:1 | Buttons, badges ✓ |
| black `#000000` | `keeper-pink` | ~7:1 | Buttons, badges ✓ |
| `ink` white | `keeper-pink` | ~3.1:1 | ✗ fails for text — decorative badges only |
| `ink` white | `brand-blue` `#0B35F1` | ~7.5:1 | All text sizes ✓ — passes AA even at body size |
| `ink` white | `danger-red` | ~3.4:1 | Large/bold only — pair with icon |
| black `#000000` | `danger-red` | ~6:1 | Buttons ✓ |

Rules:

- Use one dominant accent per screen. Do not combine pink, green, and cyan at full strength in the same card cluster.
- White text on `brand-blue` `#0B35F1` passes AA at all sizes (~7.5:1). Long-form reading zones may still flip to white with off-black ink for comfort, but it's a design choice, not a contrast requirement.
- Never encode meaning by color alone; pair status color with an icon or label (`Verified`, `Stale`, `Vetoed`).
- **60-30-10 canvas budget.** Product screens: ~60% `background`, ~30% `surface`-family neutrals, ~10% single accent. Marketing: ~60% `brand-blue`, ~30% collage/white space, ~10% accent. If a screen reads as more than ~10% accent color, the accent is doing layout work — pull it back.

---

## 6. Typography

| Role | Font | Use |
|---|---|---|
| Wordmark + display | **Onest** (variable font, Black/ExtraBold instances) | Wordmark always lowercase; marketing display headlines. All surfaces. |
| Body (all web surfaces) | **Onest 400/500** (same variable file as display) | Web body copy, product web UI, marketing body — single-voice system. Falls back to system stack. |
| iOS / Expo product UI | `System` / SF Pro Text | Platform-native rule — Geist is the web voice, SF is the iOS voice. Onest display may be bundled for brand moments in-app. |
| Functional mono | **Geist Mono** | Facts: receipt rows, timestamps, spend caps, ledger values, provenance, product scan counts. Quiet, engineering voice — never decorative. |
| Display pixel | **VT323** (Google Fonts, OFL) | Theater: marketing hit counters, scan tickers, rail labels, `94 scanned · 3 worth it` badges, tier-picker paw counters. Display sizes ≥18px only — never body text, never product UI facts. |

Pairing discipline — single-voice system:

- **Onest is the only sans.** Wordmark, display, and body all come from one variable file (100–900); contrast inside the system comes from weight, size, color, and the mono/pixel voices — never from a second sans. Do not introduce Inter, Geist Sans, or any other grotesque "for body text."
- Hierarchy tools in order: weight (Black display / 500 emphasis / 400 body) → size/tracking → `ink` vs `ink-muted` → mono/pixel voices.
- **Geist Mono is for facts, VT323 is for theater.** These two carry all typographic contrast. Never mix the two in the same component; never use VT323 where accuracy/trust is the point.
- Onest is slightly wide at small sizes — if dense product surfaces (tables, receipt rows) feel cramped, give Geist Mono more of the load there rather than reintroducing a second sans.
- VT323 minimum size 18px — pixel fonts have no small-size hinting and turn to noise below that.
- Onest + Geist Mono ship via `next/font` self-hosted (Onest as the variable file — one payload covers wordmark, display, and body); VT323 loads on marketing routes only (subset to numerals + needed glyphs where possible — it's decoration, don't pay full font cost for it).
- Max 3 custom families total (Onest, Geist Mono, VT323), plus system SF on iOS. No additions without a documented role.

### Type scale

| Style | Size / line | Weight | Use |
|---|---:|---:|---|
| Display | 40 / 44 max on web hero; 34 / 40 mobile | 800–900 (Onest Black/ExtraBold for marketing display) | Marketing promise, major empty states |
| Title | 28 / 34 | 600 | Screen titles |
| Headline | 22 / 28 | 600 | Card groups, drawer titles |
| Body | 17 / 24 | 400–500 | Default reading text |
| Label | 15 / 20 | 600 | Buttons, chips, metadata labels |
| Caption | 13 / 18 | 400–500 | Timestamps, provenance, helper copy |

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
| `radius-chip` | 999 px | Pills, status chips, filter chips |
| `radius-control` | 12 px | Inputs, small buttons |
| `radius-card` | 20 px | Keeper cards, receipt rows, feature tiles |
| `radius-card-compact` | 16 px | Dense feed items |
| `radius-sheet` | 30 px | Bottom sheets, drawers, modals |
| `radius-icon` | platform squircle | App icons (use platform masking, no manual radius) |

### Depth

- Depth on dark UI comes from tonal elevation + 1 px translucent borders, not shadows — black shadows on `background` are nearly invisible.
- Shadows are reserved for elements floating over imagery or the marketing collage (CTAs, sticker edges): single soft `0 8px 15px rgba(0,0,0,0.18)`.
- Inputs and primary CTAs may use the vertical gradient trick: slightly lighter top edge, darker middle, controlled bottom highlight.

---

## 8. Motion and feedback

Motion tokens (exact values):

| Token | Value | Use |
|---|---:|---|
| `motion-fast` | 150 ms | Micro-interactions, hover/press |
| `motion-base` | 200 ms | Product UI transitions |
| `motion-slow` | 250 ms | Sheets, larger product state changes |
| `motion-marketing` | 450–700 ms | Marketing reveals only, low-amplitude fade/rise |

Easing roles (paired with the duration tokens — easing values live in `easingTokens`):

- **Ease-out for entrances** — elements arriving on screen start fast and settle.
- **Ease-in for exits** — elements leaving accelerate away; never ease-out an exit.
- **Spring only for physical gestures** — sheets, drags, direct manipulation. Never spring a programmatic transition.
- **Linear is for tickers and spins only** — a linear move anywhere else reads as robotic.

- Modal/sheet entrances may use a gentle spring; no bounce in trust-critical flows.
- `prefers-reduced-motion` / platform reduced-motion: remove transforms and nonessential animation entirely. Marketing pages must render complete and legible with zero animation.
- Haptics on mobile reserved for meaningful state changes: claim approved, want saved, verification complete.
- Loading states name the work being done: `Checking availability…`, `Judging photos…`, `Scanning new listings…`
- **Confirmation beats on critical actions.** Claim approvals, pickup confirmations, and other infrequent high-stakes actions show a labeled intermediate state (≥ `motion-base`) before resolving — never an instant silent flip. Perceived reliability beats raw speed here; an approval that resolves in 0 ms reads as if nothing happened. High-frequency flows (feed, filters, browsing) are exempt — speed still wins there.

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

### Web (Next.js)

- Marketing pages use the collage/blue/brutalist treatment — dramatic spacing, side rails, hit-counter motifs. Crude decoration, precise engineering: rails labels must be functional (anchors, live tickers), never decorative noise.
- Product/public utility pages — receipts, giver replies, takedown, agent connection — are compact and task-oriented, dark product tokens.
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
- No `brand-blue` inside product UI except small brand marks. (§5)
- No unapproved foreground/background pairings — use the pre-verified contrast table. (§5)
- No more than one dominant accent per screen; never combine pink+green+cyan at full strength in one cluster. (§5)
- No all-caps for long explanatory text; tiny metadata labels only. (§6)
- No meaning encoded by color alone — pair with icon or label. (§5)
- No instant silent resolution of critical actions — confirmation beats required. (§8)
- No decorative motion in product UI; no bounce in trust-critical flows. (§8)
- No film grain outside marketing collage zones. (§9)
- No hardcoded colors/radii/durations in app code — values come from `@hoardr/brand` tokens. (enforced by `check:tokens`)
- No `Platform.OS` branching in shared mobile components — platform file variants only. (§11, AGENTS.md)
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
