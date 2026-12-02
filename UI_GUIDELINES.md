# UI_GUIDELINES — Hoardr Interface & Brand System

Canonical product UI guidance for Hoardr's mobile app, web surfaces, MCP App embeds, and marketing pages. This document translates the product principles in [`PRODUCT.md`](./PRODUCT.md), the positioning in [`docs/VISION.md`](./docs/VISION.md), and the execution quality of the Uncle Rudy reference site into Hoardr-specific rules.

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
- **Auditability** — receipts, evidence, freshness, provenance, and deterministic decisions.
- **Relief** — the user should feel the noise disappearing, not a new feed demanding attention.

If a design choice makes Hoardr feel like a noisy classifieds feed, a generic AI chatbot, or a meme app, it is off-brand.

---

## 2. What to borrow from the Uncle Rudy reference

| Reference pattern | Hoardr adaptation |
|---|---|
| Pure black canvas with high-contrast white typography | Use a dark, focused canvas so listing photos, receipts, and status accents carry the interface. |
| One sharp promise above the fold | Lead with the outcome: “94 scanned · 3 worth your time” or “Free stuff you didn't know you absolutely needed.” Never open with generic AI copy. |
| Native Apple feel: system typography, rounded rectangles, restrained chrome | Feel platform-native on iOS and clean/systematic on web. Avoid novelty UI that fights the operating system. |
| Glossy, singular primary CTA | Reserve the strongest visual treatment for the one action that matters: claim, approve, post, or connect an agent. |
| Dense visual proof instead of long explanations | Show the keeper card, receipt, scan counts, freshness, and demand proof. Let the product evidence be the marketing. |
| Feature-stack storytelling | Use modular proof cards for judge receipts, availability checks, source coverage, and agent connectivity. |
| Mascot/sticker personality | Use the raccoon as punctuation and emotional reward, not as a constant decoration. |
| Scroll reveal and pop motion | Use subtle, purposeful motion with reduced-motion support. Product UI should be faster and quieter than marketing UI. |

Do **not** borrow Uncle Rudy's exact purple palette, copy structure, wordmark, illustrations, or “roast” personality. Hoardr is playful, but its central trust contract is different: **proof before action**.

---

## 3. Voice and product copy

### Voice attributes

- **Concise:** prefer short declarative sentences.
- **Numeric:** concrete counts beat adjectives.
- **Proof-first:** every claim links to or previews evidence.
- **Resourceful:** clever scavenger energy without being chaotic.
- **Respectful:** never shame recipients, givers, or agents.

### Copy patterns

Use:

- `94 scanned · 3 worth your time`
- `Worth it because it fits your crib want, is 0.8 mi away, and similar items sell for $120–$180.`
- `Verified available 6 min ago`
- `Receipt: photos sufficient · condition good · no veto flags`
- `14 people nearby want a crib`
- `Your agent found it. You approve the pickup.`

Avoid:

- “Revolutionary AI-powered marketplace”
- “Don't miss out!!!”
- “Act fast before it's gone” unless live freshness evidence supports it
- “Trust the model”
- Shame, manipulation, fake scarcity, or engagement-bait

### Microcopy rules

- Lead with the decision-relevant fact, then context.
- Use `keeper`, `pass`, `claim`, `receipt`, `freshness`, and `verified` consistently.
- Explain automation boundaries in plain language: `Physical pickup always needs your approval.`
- Never expose raw scraped PII in public UI, SEO pages, MCP responses, or marketing screenshots.

---

## 4. Color system

The current raccoon asset explorations imply a dark neutral base with vivid scavenger colorways. Treat these as design tokens to validate in implementation, not immutable brand law.

### Core neutrals

| Token | Value | Use |
|---|---:|---|
| `background` | `#000000` | Primary app/marketing canvas |
| `surface` | `#1A1A1A` | Cards, tiles, navigation shells |
| `surface-raised` | `#232323` | Sheets, drawers, hovered cards |
| `surface-input-start` | `#222222` | Input/top gradient stop |
| `surface-input-end` | `#343434` | Input/bottom gradient stop |
| `border-subtle` | `rgba(255,255,255,0.10)` | Default card dividers |
| `border-strong` | `rgba(255,255,255,0.15)` | Focused or elevated boundaries |
| `ink` | `#FFFFFF` | Primary text |
| `ink-muted` | `rgba(255,255,255,0.60)` | Secondary text |
| `ink-placeholder` | `#8A8A8A` | Placeholder text only |

### Accent colorways

| Token | Value | Use |
|---|---:|---|
| `keeper-pink` | `#FF6B87` | Keeper moments, gem badges, celebratory brand accents |
| `free-green` | `#54EE7A` | Verified availability, successful claim/redemption, positive freshness |
| `scan-cyan` | `#38D6F6` | Scanning, informational states, agent/system activity |
| `raccoon-gray` | `#9B9B9B` | Neutral illustration/secondary accent |
| `danger-red` | `#FF6568` | Errors, veto failures, destructive warnings |

Rules:

- Use one dominant accent per screen. Do not combine pink, green, and cyan at full strength in the same card cluster.
- Primary action buttons may use `free-green` or `scan-cyan` with black text when contrast passes WCAG AA.
- Use pink as a badge/accent color, not as a large white-text button unless contrast is verified.
- Never encode meaning by color alone; pair status color with an icon or label (`Verified`, `Stale`, `Vetoed`).

---

## 5. Typography

Use platform-native type unless a later brand decision introduces a licensed typeface.

| Context | Font stack |
|---|---|
| iOS / Expo | `System` / SF Pro Text; rounded variant only for display and CTA moments when available |
| Web | `-apple-system`, `BlinkMacSystemFont`, `SF Pro Text`, `system-ui`, `Segoe UI`, sans-serif |
| Numeric receipts | Tabular/system monospace where useful for counts, timestamps, caps, and ledger values |

### Type scale

| Style | Size / line | Weight | Use |
|---|---:|---:|---|
| Display | 40 / 44 max on web hero; 34 / 40 mobile | 650–700 | Marketing promise, major empty states |
| Title | 28 / 34 | 650 | Screen titles |
| Headline | 22 / 28 | 600 | Card groups, drawer titles |
| Body | 17 / 24 | 400–500 | Default reading text |
| Label | 15 / 20 | 600 | Buttons, chips, metadata labels |
| Caption | 13 / 18 | 400–500 | Timestamps, provenance, helper copy |

Rules:

- Use tight but readable tracking: approximately `-0.015em` for display/body on dark backgrounds.
- Keep body copy under ~70 characters per line on web.
- Numbers in scan summaries and receipts should use tabular figures where available.
- Do not use all-caps for long explanatory text; reserve it for tiny metadata labels if needed.

---

## 6. Shape, spacing, and depth

### Grid and spacing

- Use a 4 pt/px base grid.
- Common spacing steps: 4, 8, 12, 16, 20, 24, 32, 40, 56, 72.
- Card padding: 16 on compact mobile, 20–24 on larger surfaces.
- Dense feed items may use 12–16 internal spacing, but never compress tap targets below accessibility minimums.

### Radii

| Token | Radius | Use |
|---|---:|---|
| `radius-chip` | 999 px | Pills, status chips, filter chips |
| `radius-control` | 12–14 px | Inputs, small buttons |
| `radius-card` | 18–22 px | Keeper cards, receipt rows, feature tiles |
| `radius-sheet` | 28–34 px | Bottom sheets, drawers, modals |
| `radius-icon` | platform squircle approximation | App icons and mascot tiles |

### Depth

- Prefer subtle tonal separation and 1 px translucent borders over heavy shadows.
- Inputs and primary CTAs may use the reference-inspired vertical gradient trick: slightly lighter top edge, darker middle, controlled highlight at the bottom.
- Use shadows sparingly on dark UI; a soft `0 8px 15px rgba(0,0,0,0.05–0.20)` is enough for raised CTAs or sheets.

---

## 7. Motion and feedback

- Product UI transitions: 150–250 ms.
- Marketing reveals: 450–700 ms, low-amplitude fade/rise only.
- Modal/sheet entrances may use a gentle spring, but avoid bounce in trust-critical flows.
- Support `prefers-reduced-motion` / platform reduced-motion settings by removing transforms and nonessential animation.
- Haptics on mobile should be reserved for meaningful state changes: claim approved, want saved, verification complete.
- Loading states should name the work being done: `Checking availability…`, `Judging photos…`, `Scanning new listings…`.

---

## 8. Core component guidance

### Scan summary banner

Canonical pattern: `94 scanned · 3 worth your time`.

- Put the scan count and keeper count first.
- Use `scan-cyan` for scanning state and `keeper-pink` or `free-green` for completed keeper discovery.
- Include time scope or freshness when relevant: `in the last hour`, `updated 2 min ago`.
- Never show a bare feed without explaining whether the system is scanning, waiting, or empty.

### Keeper card

Required information hierarchy:

1. Photo or listing visual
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

- Use exactly one dominant primary action per step.
- Physical claims always require visible human approval; do not hide this boundary.
- Approval cards should show the item, fit reason, value estimate, freshness, and consequences of approving.
- Use typed choices before free text: pickup windows, accept/decline, still-looking states.
- Destructive or irreversible actions need explicit confirmation and `danger-red` treatment.

### Wants manager

- Present wants as standing mandates, not ephemeral search queries.
- Make strictness legible in human language: `Only alert me for excellent fits` rather than exposing only numeric thresholds.
- Pickup windows, max distance, and exclusions should be editable in structured controls.
- Agent-declared wants need provenance: `Declared by Claude on your behalf`.

### Empty, waitlist, and low-density states

- Never present a ghost-town feed as if it were a failure of the user.
- Use demand proof where available: `14 people nearby are waiting for a crib.`
- Outside active zones, route to waitlist state with clear activation criteria.
- Empty states may use the raccoon sketch or mascot as light personality, but the copy must remain useful.

### Giver composer

- AI prefill is assistance, not authority.
- Show extracted title/category/condition as editable fields.
- Photo upload state must make publication status obvious.
- Use `Still available?` responses as quick structured actions before free-form messaging.

---

## 9. Platform guidance

### Mobile (Expo)

- Prioritize native feel: platform navigation expectations, bottom sheets, large tap targets, Dynamic Type where supported.
- Minimum tap target: 44 × 44 pt.
- Keep primary actions within thumb reach for claim/approval flows.
- Use virtualized feeds for keeper/history lists.
- Use Expo/system primitives where available before custom visual clones.
- Simulator verification runs exclusively through EAS Cloud; never local Xcode, `simctl`, `adb`, or local dev builds.

### Web (Next.js)

- Marketing pages may use the reference site's dramatic spacing, dark canvas, and scroll reveals.
- Product/public utility pages — receipts, giver replies, takedown, agent connection — should be more compact and task-oriented.
- Public receipt and SEO pages must render useful content without requiring sign-in.
- Demand pages should lead with aggregate proof (`14 people in San Francisco want a crib`) and a clear giver CTA.
- Do not publish raw scraped PII in any SEO, public receipt, or marketing surface.

### MCP App embeds

- MCP App cards are glanceable action surfaces, not miniature versions of the whole app.
- Show one keeper, one receipt summary, and one action cluster.
- Use compact type, obvious buttons, and stateful confirmations.
- External agents must be able to complete canonical tasks without hidden browser-only assumptions.

---

## 10. Mascot and asset usage

Current asset observations:

- `assets/icon-1024.png` is the most app-icon-ready candidate: black rounded-square background with the photorealistic raccoon.
- `assets/mascot-sketch.png` is promising for empty states, editorial moments, or a lo-fi scavenger texture, but not as a finished app icon.
- The pink, green, cyan, white, and gray icon variants are useful colorway explorations, not a license to use every color at once.
- The raw transparent raccoon cutout (`assets/ChatGPT Image Nov 23, 2026, 01_05_36 PM.png`) has visible edge/fringing artifacts and must be cleaned before production use.

Rules:

- Treat the raccoon as a clever scavenger reaching for value — curious, quick, and resourceful.
- Do not make it mean, mocking, or overly childish.
- Use the black icon as the default recommendation until a formal brand asset decision replaces it.
- Preserve clear space around the mascot; do not crop paws or face in small icon usage.
- Avoid placing photorealistic mascot art over busy listing photography.
- Do not use AI-generated placeholder art as final production imagery without cleanup and explicit approval.

---

## 11. Accessibility and trust requirements

- Meet WCAG AA contrast for text and interactive controls.
- Never rely on color alone for verdicts, freshness, or errors.
- Every image needs meaningful alt text or an explicit decorative designation.
- Focus states must be visible on web and keyboard-navigable surfaces.
- Respect dynamic type/text scaling without truncating critical claim/approval copy.
- Support reduced motion.
- Keep error messages specific and actionable: `We couldn't verify availability. Try again or pass.` rather than `Something went wrong.`
- Trust-critical UI must survive offline/mock verification: keeper feed, receipt, claim approval, pass, want creation, exchange thread, and giver composer.

---

## 12. UI review checklist

Before approving any product UI screenshot or implementation PR, confirm:

- [ ] The screen answers what is worth attention in under 5 seconds.
- [ ] The one-sentence worth explanation is visible or one tap away.
- [ ] Freshness/verification state is explicit.
- [ ] The strongest CTA maps to the user's next real action.
- [ ] Physical claims clearly require human approval.
- [ ] Receipts expose evidence without leaking scraped PII.
- [ ] Color accents are restrained and accessible.
- [ ] Motion is subtle and reduced-motion safe.
- [ ] Mascot usage adds personality without reducing trust.
- [ ] The screen still works with empty, stale, insufficient-evidence, and out-of-zone states.
