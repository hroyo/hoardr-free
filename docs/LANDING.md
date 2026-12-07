# LANDING — Hoardr Landing Page UI/UX Plan

Recipient-side marketing one-pager. Design language and lessons adapted from the unclerudy.app review (2026-12): steal the personality-driven mascot system, avoid the broken scroll pacing and jargon-forward feature cards.

Related docs:
- Go-to-market playbook: [`GTM.md`](./GTM.md)
- Product & eval spec: [`../PRODUCT.md`](../PRODUCT.md)
- Web/GTM implementation track: [`../plans/archive/07-web-gtm.md`](../plans/archive/07-web-gtm.md)

---

## 1. Strategy & Positioning

### Audience of this page

**Recipients only.** Hoardr is three-sided (recipient / giver / buyer), but this page is the wedge. Do not dilute the funnel:

- Givers get their own page later (`/give`) — "gone fast, no flakes."
- Buyers get a separate, more restrained surface (`/brands`) — tiny-suit raccoon, verified redemption reports, no jokes about trash.
- Agent developers get `/agents` — MCP connect, REST/OpenAPI access, auth boundaries, and API keys. Because delegated agents are core demand, `connect your agent` may be the primary hero action; keep the human account path present but secondary. Never label that path a waitlist unless a real waitlist exists.

### Core positioning line (hero candidate)

> **"94 scanned · 3 worth your time."**

This is Hoardr's equivalent of "the tasks app that roasts you into getting things done." It is already the strongest copy in the product spec — it quantifies the filter, implies the noise you never see, and makes the value legible in one breath. Alternatives to test:

- "Free stuff is everywhere. The good stuff is gone in minutes. We watch so you don't have to."
- "A very picky raccoon reads every free listing in your city so you don't have to."

The raccoon IS the judge. Uncle Rudy works because the character does the thing the product does. Hoardr's mascot is a trash-savvy, impossibly picky scavenger who digs through everything and hoards only gems. Every piece of copy, every illustration, every empty state should be the raccoon doing its job.

**Art direction (locked 2026-12-02): early-internet photoreal collage.** Three decisions, one system:

1. **Photorealistic raccoon, collage-pasted.** A real animal cut out and pasted onto flat saturated color — no blending, no apology. This cut-and-paste crudeness IS the early-internet aesthetic (which is also the aesthetic of Hoardr's supply: Craigslist, Freecycle, curb alerts). One canonical animal across all poses and surfaces; the reference pose is paws-up, reaching for value. Never a cartoon variant.
2. **Onest lowercase wordmark.** Onest variable font at Black/ExtraBold weight, tight tracking, always lowercase `hoardr`. Warm, chunky, hoard-pile letters. The mascot must interact with the wordmark — paws grabbing or climbing letters, peeking over the baseline — never floating beneath it like clip art.
3. **Hyperlink-blue marketing canvas.** Saturated blue (`#0B35F1`) for marketing surfaces, not the black canvas every AI product uses. Product UI stays dark and quiet (see UI_GUIDELINES); blue + collage + Onest are the connective tissue for brand moments.

Edge discipline is what separates intentional crude from accidental crude: fur cutouts on saturated blue show fringing mercilessly. Every cutout gets automated edge cleanup and a consistent thin keyline/sticker outline. Layout and usability are never clumsy — only the decoration is.

### Voice rules

1. **The raccoon is picky, not mean.** Rudy roasts the user; our raccoon judges *stuff*, never the person. Warm, discerning, slightly feral.
2. **Every joke must demo the product.** If a line couldn't exist in the actual app, cut it.
3. **No jargon, ever.** Not "pgvector matching" — "the lamp you wanted, before anyone else sees it." Not "3-tier dedupe" — "never the same couch twice."
4. **Receipts are the roast notifications.** The auditable verdict receipt is Hoardr's personality surface, same as Rudy's notification copy.

---

## 2. Information Architecture (single scroll)

```
0. Nav (minimal, sticky)
1. Hero — positioning line + phone mockup + primary CTA
2. The Problem — noise, speed, junk (sticker-driven, light)
3. How it works — Watch → Judge → Alert (3 steps, raccoon does each)
4. Keeper alert anatomy — receipt breakdown, interactive
5. Strictness tiers — Chill / Picky / Full Raccoon picker
6. Feature cards — 4-6 benefit-titled cards
7. Agent-native note — one quiet band, not a section
8. Social proof / numbers band
9. Final CTA + footer
```

**Pacing rule learned from unclerudy:** no full-viewport dead zones. Every scroll increment must land on content. No scroll-jacking animations that can fail into blackness; use progressive disclosure that is safe when JS/animation fails (content visible by default, animation as enhancement).

---

## 3. Section-by-Section Spec

### 0. Nav

- Left: raccoon app icon + "Hoardr" wordmark (SVG).
- Right: `The Judge` (anchor), `Worth it?` (anchor), `Get the app` (small pill).
- Sticky, translucent dark blur. Under 64px tall. No Discord/community links here — footer only.

### 1. Hero

**Layout:** centered text top, phone mockup emerging bottom (the thing unclerudy's hero lacks — first impression must include product).

- Eyebrow: small paw glyph + `FREE STUFF, FILTERED`
- H1: `94 scanned. 3 worth your time.` — the "3" in accent color.
- Sub: `Hoardr reads every free listing in your city, throws out the junk, and pings you only for gems — before anyone else sees them.`
- CTA: primary accent pill — `connect your agent` → `/agents`. Secondary quiet action — `create account` for the human approval/app path. Do not use fake waitlist copy: if the action creates an account or opens the app, say that plainly.
- Visual: giant lowercase Onest `hoardr` wordmark with the photoreal raccoon interacting — paws gripping a letter or peeking over the baseline. Phone mockup showing a keeper alert + receipt. Tilted badge sticker overlapping: `94 SCANNED · 3 WORTH IT` (hit-counter styling welcome).
- Background: hyperlink blue (`#0B35F1` token) for the hero/marketing canvas. Optional brutalist side rails with vertical monospace labels — but labels must be functional (nav anchors, live scan-count ticker), never decorative noise. Slow subtle parallax on scroll, max 8px — decorative only.

**UX details:**
- CTA is a real button ≥48px touch target, focus-visible ring, `aria-label="Download Hoardr"`.
- Above-fold content must render without JS; phone mockup as optimized WebP with explicit width/height (no CLS).
- LCP budget: hero image prioritized (`fetchpriority="high"`), target LCP < 2.5s on 4G.
- **Cinemagraph mechanic (preferred live element):** the hero is a still collage with exactly one looping detail — the `94 scanned` counter ticking upward in VT323, or a raccoon blink/tail-flick on the cutout. One moving element in a static frame is the attention mechanic; it must be low-amplitude, sit inside `motion-marketing` ranges, and resolve to the static frame under `prefers-reduced-motion`. If it can't be built tastefully, ship the fully static hero — a bad loop is worse than none.

### 2. The Problem

Short, punchy, three beats — stickers do the lifting:

1. `Free stuff is everywhere.` — pile of listings illustration.
2. `Most of it is junk.` — raccoon #3 rejecting a broken couch.
3. `The gems are gone in 20 minutes.` — raccoon #6 alert pose, clock motif.

No walls of text. Each beat: one line, one sticker, done. Max ~1.2 viewports total.

### 3. How It Works — Watch → Judge → Alert

Three horizontal cards (stack on mobile), each with raccoon in action:

| Step | Title | Body (outcome language) | Art |
|---|---|---|---|
| Watch | `We never stop digging` | `Every curb alert, every free feed, every giveaway — scanned around the clock.` | #10 digging in trash can |
| Judge | `A very picky raccoon` | `Each item passes a fixed gauntlet: condition, value, effort. Junk dies here.` | #1 judging pose |
| Alert | `You only see gems` | `One push with the verdict, the evidence, and exactly why it's worth your time.` | #2 triumphant gem |

### 4. Keeper Alert Anatomy (the centerpiece)

Interactive or annotated breakdown of an actual receipt — this is Hoardr's "Dynamic Profiles" moment. Annotated phone UI:

```
🦝 WORTH IT — Mid-century tufted sofa
   Hayes Valley · posted 6 min ago · verified still there 40s ago

   "Clean lines, no stains, real tweed. Comp value ~$650.
    You wanted a reading corner that feels permanent."

   [ Claim it ]    [ Pass ]
```

Callouts pointing at each line:

- **"verified still there 40s ago"** → *Re-checked before we bug you. Stale supply is a bug, not a caveat.*
- **the reason line** → *Every verdict explains itself. Auditable, evidence-backed.*
- **[ Pass ]** → *Passes teach the judge. It gets pickier in the right direction.*

Interaction: toggle between 2–3 real-example verdicts (lamp, moving boxes, promo credits). Must degrade to static tabs without JS.

### 5. Strictness Tiers

The personality-tier card, direct analog to Rudy's Tough Love/Sarcastic/Full Rudy:

| Tier | Art | Paw rating | One-liner |
|---|---|---|---|
| **Chill** | #11 relaxed | 🐾 | `send the decent stuff. i contain multitudes.` |
| **Picky** | #12 arms crossed | 🐾🐾 | `free is good. good is better.` |
| **Full Raccoon** | #13 monocle energy | 🐾🐾🐾 | `i’d rather have nothing than almost anything.` |

Middle tier pre-selected inside a dark native-feeling grouped selection surface — product UI evidence embedded in the paper collage, not a black marketing bento. Copy answers the polarizing-concept objection up front: *you control how picky.* Caption under the card: `Change it any time. The raccoon doesn't judge you — only the stuff.`

### 6. Feature Cards (benefit-titled, never jargon)

4–6 cards, two-column grid on desktop (do NOT copy unclerudy's endless single-column stack). Each: a miniature dark native-product proof tile + benefit title + one outcome sentence. The paper card remains collage; only the evidence UI inside it feels iOS-native.

| Card title (benefit) | Body | Maps to (internal, never shown) |
|---|---|---|
| `Never the same couch twice` | `Duplicates across every feed collapse into one listing.` | 3-tier dedupe |
| `Verified before it pings you` | `Re-checked moments before the alert. No dead links, no already-gone.` | point revalidate, `verifiedAt` |
| `Your agent can watch too` | `Claude, Grok, whatever you run — declare your wants via API and never open the app.` | MCP/REST standing wants |
| `Digital loot, instant` | `Promo credits, compute grants, coupons — no pickup required.` | digital lane, instant redemption |
| `Receipts for everything` | `Every verdict: the evidence, the reasoning, the outcome. Audit anytime.` | judge receipts, trajectories |
| `Gone fast when you give` | `Post once, matched to people who actually want it. Fewer flakes.` | giver flow — links to `/give` |

### 7. Agent-Native Band

One quiet horizontal band, darker, mono-accent, pointing to `/agents`: `Running your own agent? Hoardr is agent-native — REST exposes the v0 demand surface today; MCP auth is live, with native domain tools rolling out.` + `See agent access →`. Recipients who don't care scroll past in one beat; agents self-select. The dedicated `/agents` surface owns the full connect experience; this band is only the bridge. Capability copy must match the actual REST/MCP surface at ship time.

### 8. Numbers / Proof Band

Self-referential honesty in brand voice — even pre-launch:

`0 gems shipped so far. The raccoon is hungry.` (pre-launch) → rotating live stats post-launch: `12,408 scanned this week · 311 worth it · median 14 min to claim`.

Avoid fake testimonials. If quoting users post-launch, real attribution only.

### 9. Final CTA + Footer

- Full-width closing: big raccoon hoarding-pile sticker (#4), line: `The raccoon digs. You keep the gems.` + the same agent-first action pair as the hero (identical style — one CTA system page-wide, lesson from unclerudy).
- Footer: giant lowercase Onest `hoardr` wordmark (their oversized-footer trick — worth stealing), then a clean row: `Give` · `Brands` · `Agents` · `Privacy` · `Terms` · socials. Legal links must be legible — minimum 14px, AA contrast (unclerudy gets this wrong).
- **Colophon line (craft claim):** visitors will assume the mascot is AI-generated — head it off with a small footer/colophon line stating authorship plainly, e.g. `Mascot: one real raccoon, photographed and hand-cut. Type set by hand. No generative art on this page.` — publish only once the asset pipeline makes that literally true; adjust the wording to match what is actually hand-made.

---

## 4. Design System Notes

Token authority: [`../UI_GUIDELINES.md`](../UI_GUIDELINES.md) is canonical for product tokens, components, and voice; this file owns only landing page structure and marketing-surface treatment. Where they overlap, UI_GUIDELINES wins.

| Token | Direction |
|---|---|
| Background | marketing: `brand-blue` `#0B35F1` with white type — passes AA at all sizes (~7.5:1). Editorial/long-form zones use `brand-paper` `#D7D5CA` with black/off-black ink for reading comfort. Product UI uses the adaptive product tokens in UI_GUIDELINES and remains dark by default during migration |
| Accent | `brand-orange` `#FF5800` is the primary CTA/found-value accent; status accents (`free-green` verified, `keeper-pink` gem moments) per UI_GUIDELINES, used sparingly on blue or paper |
| Text | `#FAFAFA` primary, `#A1A1AA` secondary — verify 4.5:1 AA for body, 3:1 for large |
| Type | Onest variable everything — Black/ExtraBold lowercase wordmark + display, 400/500 body; single-voice system, no second sans. VT323 (≥18px) for hit counters, scan tickers, and rail labels — theater only, never facts (facts are Geist Mono per UI_GUIDELINES). Full pairing rules in UI_GUIDELINES §6. |
| Radius | chunky radii on cards/stickers (16–24px), pill CTAs; product specimens use larger continuous-feeling iOS radii |
| Product specimens | use the system/SF-like voice inside simulated app UI. Liquid Glass is reserved for controls, navigation pills, floating notifications, and primary actions — never every content card. Web approximation: small-radius saturated backdrop blur, translucent tint, bright upper-left specular rim, hairline edge, and reduced-transparency fallback; do not ship generic frosted-glassmorphism |
| Stickers | consistent white outline width (proportional ~3–4% of asset width), consistent soft drop shadow, transparent WebP at 1x/2x/3x |
| Motion | subtle, ≤300ms, `prefers-reduced-motion` fully respected — no parallax, no autoplay video when reduced |

**Hard rules carried from the unclerudy review:**
1. No full-viewport empty/dead sections. Ever.
2. No text-overlapping-art collisions — text and sticker art are in separate layout lanes; overlap only via deliberate, tested sticker badges.
3. Feature cards get benefit titles. The internal architecture names never leak.
4. Product visual appears above the fold.
5. The objection-handler (strictness control) is section 5 of 9, not buried — consider moving higher in testing.

---

## 5. Asset Dependencies

All generated per the asset inventory — sticker pipeline: photorealistic character sheet first (the canonical animal, multiple angles), automated edge cleanup + white-outline + shadow treatment, transparent WebP. The raw cutout in `assets/ChatGPT Image Nov 23, 2026, 01_05_36 PM.png` has visible edge fringing and is a reference/starting point only, not production art. Landing-page-specific needs:

- Poses: #1 judging, #2 triumphant gem, #3 rejecting junk, #4 hoarding pile, #6 alert, #10 digging, #11–13 tier poses
- Props: #15 trash can + gem, #16 scanned-count badge, #17 receipt scroll, #18 gem, #20 recurring motif
- Landing: #21 hero phone mockup, #22 notification stack, #23 feature card art ×6, #24 footer sticker, #25 wordmark SVG, #33 OG card
- Video (phase 2): 10–15s screen-capture loop of a real claim flow in a phone frame — the `snap.mp4`/`yap.mp4` equivalent. Static fallbacks required.

---

## 6. Technical & Measurement Notes

- Ships inside `apps/web` (Next.js) per `07-web-gtm` — static/SSG, no auth gates on marketing routes.
- Performance budget: LCP < 2.5s, CLS < 0.05, total hero-blocking JS < 100KB. All sticker art lazy below fold.
- PostHog events: `landing_cta_click` (position-aware), `tier_card_interact`, `receipt_example_toggle`, `agent_docs_click`, scroll depth quartiles. Funnel: landing → app store / agent docs.
- A/B candidates (post-launch only): hero line ("94 scanned" vs. raccoon-forward), strictness section position.
- Accessibility: semantic landmarks, alt text that carries the joke (`alt="Raccoon rejecting a sagging couch"`), keyboard-navigable tier picker and receipt toggle, AA contrast verified in CI (Playwright + axe — fits the existing `verify:web` contract).
