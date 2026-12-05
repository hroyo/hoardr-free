# LANDING_REVIEW — brutally honest review of the marketing landing page

**Status:** directional review, not canonical. `UI_GUIDELINES.md` and `docs/LANDING.md` remain the authorities; `plans/archive/07-web-gtm.md` is historical implementation context.

**Reviewed object:** draft PR [#23 — “Add the marketing raccoon machine landing page”](https://github.com/hroyo/hoardr-free/pull/23), branch `feature/marketing-landing`, tip `c28dec295e33438082f7a5de81603b64c357ce66` (`c28dec2`).

**Reviewed on:** 2026-12-03. Source inspection plus protected preview HTML inspection of deployment `dpl_9HUF7GYpaN6g3qcueNo3XrXP9LyN` (`hoardr-cwaw0se0e-hroyos-projects.vercel.app`). No dependencies or skills were installed; no product code was changed. No browser-automation screenshot pass was available in this worker, so animation/mobile findings are derived from source geometry, live HTML, asset inspection, and measured payload data rather than pixel screenshots.

---

## Executive verdict

This is a striking interactive brand artifact. It is **not yet a landing page**.

The raccoon conveyor is memorable, ownable, and genuinely product-relevant. It demonstrates filtering better than a generic SaaS illustration ever could. But the page around it is currently **all hook, no argument**: it attracts attention, then fails to explain the product, establish trust, answer objections, or capture the conversion.

Cold visitors can tell that Hoardr involves free stuff and a picky raccoon. They cannot reliably tell:

- what exactly Hoardr monitors;
- that it filters continuously rather than merely listing free stuff;
- why an alert is trustworthy;
- whether the numbers and example items are real or simulated;
- whether they are downloading an app or joining a waitlist;
- whether this works in their city;
- what happens after entering an email;
- how much control they have over alert strictness or frequency.

The brutal summary: **the machine is a good demo trapped inside an unfinished marketing page.** I would not ship this as the public landing page in its current form.

### Scorecard

| Dimension | Honest score | Notes |
|---|---:|---|
| Brand distinctiveness | 8/10 | Blue canvas, raccoon, counters, junk inventory are memorable and differentiated. |
| Product metaphor | 8/10 | Conveyor → raccoon → phone is the right metaphor. |
| Visible product explanation | 2/10 | The metaphor exists, but the mechanism is not explained in crawlable, legible copy. |
| Conversion readiness | 1/10 | The only form is non-functional and the final CTA is absent. |
| Mobile experience | 1/10 | The desktop diorama scales down into illegibility. |
| Accessibility | 2/10 | Mouse-only moving interaction, hidden counters, poor focus model, contrast failures. |
| Spec fidelity | 2/10 | Most of the canonical 9-section architecture is missing. |
| Engineering hygiene | 4/10 | Good island/fallback instincts, but real rAF leak, dead CSS, token violations, excessive font/JS weight. |
| Trust/credibility | 2/10 | Simulated proof is not labeled; no receipt anatomy, freshness evidence, or honest launch state. |

---

## What is genuinely good

1. **The central metaphor is strong.** `RaccoonMachine.tsx` implements junk flowing toward a phone while the raccoon removes bad items and gems survive. This is the correct kind of brand theater: it demonstrates the product rather than decorating around it.

2. **The joke inventory is excellent.** “half a kayak,” “mattress, no questions,” “300 piece puzzle, 298 pieces,” and “free dirt” are specific, funny, and product-relevant (`RaccoonMachine.tsx:14-31`). They judge stuff, not people, which matches the voice rules.

3. **The page is recipient-focused.** It does not dilute the hero with giver, brand, or agent CTAs. That is correct for the wedge audience.

4. **The blue collage direction is right.** The saturated `brand-blue` canvas and lowercase Onest wordmark are directionally consistent with the locked brand system.

5. **The server/client split is sensible.** The page is server-rendered and only the machine is a client island. The static shell is present in the initial HTML rather than depending on a client-only blank canvas.

6. **There is an intentional reduced-motion/no-JS concept.** `RaccoonMachine.tsx:125-126` detects reduced motion and `:488-543` renders a static composition. The execution is incomplete, but the instinct is correct.

7. **Procedural listing art is clever.** The deterministic data-URI “listing photos” avoid network cost and PII risk while evoking ugly marketplace imagery (`RaccoonMachine.tsx:53-76`).

8. **The simulation has good details.** Cards are spaced to avoid overlap, belts are pre-seeded, junk cannot enter the phone even if the raccoon misses it, and animation timing is clamped.

These are real strengths. The problem is that they currently serve the demo more than the landing page.

---

## P0 — ship blockers

### 1. The only conversion mechanism is functionally broken

The hero form is:

- `action="#"` (`page.tsx:21`);
- no submit handler or server action;
- no endpoint;
- no success or error state;
- no `required`;
- no `autoComplete="email"`;
- most importantly, the input has **no `name`** (`page.tsx:22-27`), so even a future normal form post would omit the email.

The CTA language is also inconsistent:

- nav: “get the app” (`page.tsx:14`);
- button: “join the waitlist” (`page.tsx:28`);
- href target: `#get-the-app`, which is actually the waitlist form (`page.tsx:21`).

“Get the app” and “join the waitlist” are different promises. One implies availability; the other admits non-availability. Pick one. Pre-launch, the honest action is probably “join the waitlist” everywhere.

**Why it matters:** the page’s single job is to capture intent. Right now it cannot.

---

### 2. Most of the canonical landing page does not exist

The implemented page is nav → headline → form → machine → one clever line → footer (`page.tsx:11-44`).

The canonical architecture in `docs/LANDING.md:50-63` is a 9-section narrative:

1. hero,
2. problem,
3. Watch → Judge → Alert,
4. keeper-alert anatomy,
5. strictness tiers,
6. benefit-titled feature cards,
7. quiet agent-native band,
8. proof/numbers band,
9. final CTA + footer.

Almost all of that is missing. There is no problem section, no how-it-works section, no legible receipt anatomy, no Chill/Picky/Full Raccoon control card, no benefit cards, no agent band, no honest numbers band, and no functional final CTA.

This is not a polish gap. It is the difference between a mascot demo and a landing page.

---

### 3. The hero fails the five-second comprehension test

The visible H1 is:

> “free stuff you didn’t know you absolutely needed.”

It is charming, but it does not explain the mechanism or the recipient outcome. There is no subheading at all, even though `.mkt-sub` exists unused in `marketing.css:81-88`.

The strongest positioning line — `94 scanned · 3 worth your time` — appears in metadata (`page.tsx:4-7`) but not as the visible hero promise. The concrete explanation specified in `docs/LANDING.md:81-85` is absent:

> Hoardr reads every free listing in your city, throws out the junk, and pings you only for gems — before anyone else sees them.

The current line can survive as a flourish, but it cannot carry the hero alone. Pair it with a concrete sentence such as:

> Hoardr watches Craigslist, Freecycle, and curb alerts, throws out the junk, and pings you only when something nearby is worth picking up.

Without that, the page asks for email before earning it.

---

### 4. Mobile is effectively unreadable

The machine is authored in a fixed 1200×620 coordinate system (`machine.css:12-21`) and scaled by `wrap.clientWidth / 1200` (`RaccoonMachine.tsx:118-121`).

At a 375px phone viewport, the scale is about **0.31**:

- card copy designed at 10.5px renders around 3px;
- the central phone becomes roughly 75px wide;
- moving gem targets become far below accessible touch-target size;
- the machine becomes visual noise rather than explanation.

The only mobile adaptation is a changed aspect ratio (`machine.css:372-376`), which does not recompose anything and can leave dead vertical space. This violates the project rule that layout and usability are precise; clumsiness belongs only in decoration.

A mobile-heavy free-stuff product cannot have a mobile landing experience this weak. The answer is not “shrink the desktop diorama harder.” Use a simplified mobile composition: one dominant phone, one belt or static listing strip, large scan counts, and legible examples.

---

### 5. The machine is inaccessible as both content and interaction

Specific failures:

- Hit counters are `aria-hidden="true"` (`RaccoonMachine.tsx:493-496`), hiding the meaningful scan ratio.
- Gem cards are clickable `<div>`s created imperatively, not buttons (`RaccoonMachine.tsx:171-187`, `:260-270`).
- There is no keyboard path to open or close the receipt.
- There is no visible instruction that clicking a moving gem is possible.
- The receipt has no close button, focus management, or Escape behavior.
- Captions depend on mouse hover (`RaccoonMachine.tsx:272-284`).
- Junk cards have `pointer-events: none` (`machine.css:51-68`), so their hover captions cannot even fire.
- Touch users cannot hover at all.
- The raccoon image has empty alt text (`RaccoonMachine.tsx:506`). If decorative, the surrounding content must carry the meaning; currently it does not.

If the machine is decorative theater, mark it appropriately and provide the same facts in real text. If it is meaningful product content, it needs semantic controls. Right now it is neither accessible content nor honest decoration.

---

### 6. Simulated proof is presented without being labeled as simulation

The machine starts at `088 scanned` / `02 worth your time` (`RaccoonMachine.tsx:493-496`) and the phone says “worth your time this week” and “of 88 scanned” (`RaccoonMachine.tsx:526-533`). It displays plausible high-value finds: Herman Miller Aeron, Leica M3, Miele espresso machine, jazz vinyl (`RaccoonMachine.tsx:33-39`).

Nothing says this is a simulation. A visitor can reasonably believe these are real scan counts or real historical alerts. Pre-launch, that is dangerously close to fake proof.

The canonical docs already know the honest version:

> `0 gems shipped so far. The raccoon is hungry.`

Use explicit labels such as “simulated demo,” “example alert,” or “illustrative scan.” Do not imply operational proof that does not exist.

---

### 7. The final CTA section contains no CTA

The closing section is only:

> “the belt is sparse because the filter is brutal.”

Good line. No action.

A user who becomes persuaded after watching the machine must scroll back up to convert. The spec explicitly requires a final CTA using the same page-wide CTA system (`docs/LANDING.md:173-176`). Repeat the waitlist action there.

---

### 8. The PR is red in CI despite the claimed verification

PR #23 reports local verification, but the GitHub `wave0-verify / verify` check failed. The failure is real and small:

```text
apps/web/src/components/machine/RaccoonMachine.tsx
error  505:16  error  Definition for rule '@next/next/no-img-element' was not found  @next/next/no-img-element
ELIFECYCLE  Command failed with exit code 1.
```

This is not a UX issue, but it is a delivery-trust issue. A draft landing page with a red verify gate is not ready for design approval, let alone merge.

---

## P1 — major persuasion, trust, and brand gaps

### 9. The most persuasive copy is hidden or impossible to reach

The junk/gem titles exist in data, but rendered cards are abstract procedural images with no visible titles (`RaccoonMachine.tsx:171-187`). Their text appears only in hover captions, and junk cards cannot be hovered because of `pointer-events: none`.

Result: users see colored rectangles, not “free dirt,” “broken printer,” or “craigslist · 4mi.” The best evidence of taste and product understanding is functionally invisible.

Put titles/source labels directly on some cards, or rotate large examples beside/below the machine. Do not hide the product explanation behind hover.

---

### 10. The receipt interaction does not carry the trust story

The receipt says “every verdict is auditable” (`RaccoonMachine.tsx:252`), but the page never proves what that means. There is no visible evidence model: no neighborhood, distance, posted age, verified-at timestamp, value estimate, personalized reason, or claim/pass action.

The phone alert currently says only:

```text
herman miller aeron
size b, mesh intact.
score 96/100 · just now
```

That is flavor, not proof. A score without evidence is just a number.

The keeper-alert anatomy section from `docs/LANDING.md:114-134` should be a real, legible, static section. The machine interaction can remain as enhancement, but it cannot be the only path to the trust story.

---

### 11. There is no objection handling

The page never answers the normal recipient objections:

- Will this spam me?
- Can I control how picky it is?
- Is it local to me?
- Is it live in my city?
- Is pickup required?
- Does it cost anything?
- How fresh are alerts?
- Can I pass and improve future alerts?
- Is this another feed I have to monitor?

The missing strictness tier section is therefore not optional flavor. **Chill / Picky / Full Raccoon** is core objection handling: it tells users they control the filter.

---

### 12. Continuous motion and composition overwhelm the intended attention mechanic

The docs prefer a mostly static hero with one low-amplitude moving detail. This implementation runs a full simulation: spawning cards, moving belts, chasing raccoon, falling particles, flashing phone, and ticking counters. There is also no user-facing pause control despite continuous motion.

It is impressive, but it monopolizes attention while the page under-explains the product. Consider moving the full machine lower as a “watch the judge work” demo and keeping the hero calmer and clearer.

The static geometry also collides with the product evidence: the initial raccoon rig hangs over the upper phone screen because the raccoon occupies roughly the same x/y region as the phone and renders above it. That violates the spec’s rule that text and art stay in separate layout lanes except for deliberate, tested badges. In the reduced-motion/no-JS state, the mascot can obscure the very alert the page is supposed to explain.

---

### 13. Reduced-motion and no-JS fallbacks are not content-equivalent

The fallback static shell includes counters, belts, raccoon, and phone, but not the stream of listings or the junk-removal story. A reduced-motion user sees a decorative machine shell, not the explanation animated users receive.

There is a second progressive-enhancement problem: even the scaling logic depends on JS. With JS disabled, the fixed 1200px scene is not rescaled at all and can crop inside `overflow: hidden`; with reduced motion, it is scaled but empty. The fallback should server-render visible example listings, a concise text explanation, and a layout that is legible before any client-side effect runs. Animation must enhance an already understandable message.

---

### 14. Navigation and footer links are dead

The footer links “the judge” and “worth it?” point to `href="#"` (`page.tsx:40-43`). Dead links are worse than missing links. They advertise content that does not exist and erode trust.

Either implement the sections and anchors or remove the links.

The footer also uses 12px text (`marketing.css:143-146`), below the landing spec’s 14px minimum for legal/trust links, and lacks the specified privacy/terms/social/giver/agent surface links.

---

### 15. Canonical numeric language is inconsistent

The canonical copy system uses `94 scanned · 3 worth your time`. The metadata uses that, but the machine starts at `088` / `02` and the phone says “of 88 scanned.”

If the numbers are arbitrary simulation state, the mismatch dilutes a strong brand asset. If they are canonical, use them consistently or make the simulation visibly build toward them.

The simulation math also tells the wrong story: gems spawn at probability `0.18` (`RaccoonMachine.tsx:198`), so over time roughly 18% of scanned items become keepers. The canonical ratio `3 / 94` is about 3.2%. The machine therefore makes the “brutal” filter look more than five times more permissive than the brand promise.

---

### 16. The raccoon asset is not production-clean

Visual inspection of `apps/web/public/mascot/raccoon-dangle-640.webp` shows red edge fringing around the cutout. That directly undermines the asset rule: cut-and-paste crudeness is intentional only when edges are disciplined.

The CSS attempts to fake a keyline with five chained `drop-shadow()` filters (`machine.css:131-140`). The guidelines call for the keyline/sticker edge to be produced by the asset pipeline and baked into transparent WebP exports. Clean the alpha edge; do not hide extraction artifacts under runtime filters.

Also, `raccoon-dangle.png` is a 2.0MB unreferenced public asset. It does not affect the initial page payload if unreferenced, but it is dead repo weight and should not ship as loose production art.

---

### 17. Token usage violates the token system in the machine

`machine.css` contains many `/* tokens:allow */` exceptions, including literal duplicates of existing brand tokens:

- `#54ee7a` duplicates `free-green`;
- `#38d6f6` duplicates `scan-cyan`;
- `#0b35f1` duplicates `brand-blue`.

The marketing stylesheet correctly uses `var(--hoardr-color-*)`; the machine should do the same for brand colors. Machine-specific cardboard/photo colors can be a documented token extension rather than a blanket hardcoded escape hatch.

---

### 18. Several contrast choices fail or skim AA

Measured contrast using the specified colors:

| Pair | Approx. ratio | Verdict |
|---|---:|---|
| white on `brand-blue` | 7.52:1 | passes |
| `free-green` on `brand-blue` | 4.97:1 | passes, but use sparingly |
| black on `free-green` | 13.89:1 | passes |
| dark green `#0a8a3c` on hit-counter grey | 2.85:1 | fails even the 3:1 large-text threshold |
| white 55% over blue footer copy | ~3.18:1 at 12px | fails normal-text AA |
| white 70% over blue CTA copy | ~4.33:1 at 14px | slightly below 4.5:1 |

The email placeholder is also doing visible-label work while sitting around the contrast floor; `aria-label` helps screen readers but does not solve the visible-label problem for sighted users. The approved pairings table exists precisely to avoid this improvisation. Use it.

---

### 19. Typography violates the system in small ways

- `.hc-label` uses VT323 at 15px (`machine.css:41-44`), below the 18px minimum.
- The H1 clamps up to 64px (`marketing.css:64-74`), while the canonical web display scale caps at 40/44. If marketing intentionally needs a larger display style, the token system should be amended explicitly rather than bypassed.
- The H1 tracking is approximately `-0.035em` (`marketing.css:71`), much tighter than the canonical roughly `-0.015em` display guidance.
- Receipt/alert text inside the machine is around 9.5–10.5px before scene scaling, below the 13px caption floor; on mobile scaling it becomes effectively unreadable.
- VT323 is loaded as a full font rather than subsetted to the numerals/glyphs needed for counters.

---

## P1/P2 — engineering and performance findings

### 20. The animation loop cannot actually be cancelled

`RaccoonMachine.tsx:473-478` stores only the first `requestAnimationFrame` id:

```text
requestAnimationFrame(tick) inside tick
const raf = requestAnimationFrame(tick) outside
```

After the first frame, that id is stale. Cleanup calls `cancelAnimationFrame(raf)`, but the loop has already re-scheduled itself under a new id. On unmount or Fast Refresh, the loop can keep running against detached DOM.

This is a real bug, not a style issue.

---

### 21. Initial JS and font payloads exceed the plan’s budgets

Measured from the protected preview deployment with `vercel curl`:

| Asset group | Raw bytes | Compressed bytes |
|---|---:|---:|
| Initial JS assets total | 584,620 | 182,520 |
| Onest variable TTF | 193,056 | 108,586 |
| Geist Mono variable TTF | 171,948 | 89,413 |
| VT323 TTF | 153,116 | 44,702 |
| Font total | 518,120 | 242,701 |

`plans/archive/07-web-gtm.md:51` targeted total custom font payload under 100KB on marketing routes. The current compressed font total is about **242.7KB**, before considering whether all three need to be render-critical.

`docs/LANDING.md:217-219` also sets a total hero-blocking JS budget under 100KB. Measured compressed initial JS is about **182.5KB**. Some of that is framework cost rather than machine code, but the budget is still missed.

This does not mean the page is doomed; it means the current implementation is not yet inside the agreed performance contract.

---

### 22. Continuous rendering work is higher than necessary

- Five chained `drop-shadow()` filters move with the raccoon every frame (`machine.css:131-140`).
- Belt dots animate `backgroundPositionX` (`RaccoonMachine.tsx:335-336`), forcing repeated paint rather than transform compositing.
- The wire mutates `height` during animation (`RaccoonMachine.tsx:470`), a layout property.
- There is no `IntersectionObserver` pause when the machine leaves the viewport.
- `.card` uses `will-change` on an unbounded population of animated elements (`machine.css:66`).

Individually these are not catastrophic at this scene size. Together they show the machine is not yet engineered to the “precise engineering” standard the brand requires.

---

### 23. `<img>` handling and metadata are incomplete

The raccoon uses a plain `<img>` with an eslint disable (`RaccoonMachine.tsx:505-506`). If `next/image` is awkward inside the fixed coordinate system, the image should at least carry explicit priority/decoding decisions appropriate for an LCP-adjacent asset.

Metadata is similarly skeletal:

- page title/description only (`page.tsx:4-7`);
- no Open Graph tags;
- no Twitter card tags;
- no canonical URL;
- no structured data;
- no icon/OG card wiring;
- root fallback metadata still says “Wave 0 web shell” (`app/layout.tsx:12-15`).

Live HTML inspection confirmed zero `og:`, zero `twitter:`, zero canonical, and zero JSON-LD occurrences.

---

### 24. Dead code and dead features create maintenance noise

Examples:

- `.scanning` / `scan-sweep` exist but nothing adds the `scanning` class (`machine.css:290-297`).
- `.pc-head`, `.pc-meta`, and `.held-card` have no matching markup.
- `.card` CSS says 108×74 while JS always writes 96×68 inline.
- `.mkt-eyebrow` and `.mkt-sub` are styled but unused.
- `innerHTML` interpolates receipt content (`RaccoonMachine.tsx:246-252`); safe only because data is currently hardcoded, but an XSS-shaped pattern if dynamic data arrives.

None of these alone block the design. Together they make the implementation feel like a demo snapshot rather than a production surface.

---

## Comparison with broadly accepted landing-page best practices

| Best practice | Current state | Verdict |
|---|---|---|
| One clear audience and goal | Audience is recipient-focused, but goal is confused between app download and waitlist | **Partial** |
| Concrete value proposition above fold | Clever but vague H1; no explanatory subhead | **Fail** |
| Product visual above fold | Strong visual exists, though legibility varies | **Pass/partial** |
| Explain mechanism simply | Machine implies filtering; explicit Watch → Judge → Alert copy missing | **Fail** |
| Evidence before claims | No legible receipt, freshness proof, or audit example | **Fail** |
| Authentic proof | Simulated numbers/items are unlabeled | **Fail** |
| Objection handling | No strictness, city, cost, noise, or control reassurance | **Fail** |
| One consistent CTA system | CTA copy conflict; bottom CTA absent | **Fail** |
| Low-friction form | One field is right, but form cannot submit data | **Fail** |
| Mobile-first legibility | Fixed desktop coordinate scene scaled to ~31% | **Fail** |
| Accessible interaction | Mouse-only moving targets; weak semantics | **Fail** |
| Fast, stable rendering | Good CLS instincts, but JS/font budgets missed | **Partial/fail** |
| SEO/social sharing | Minimal metadata, little crawlable persuasive copy | **Fail** |
| Distinctive brand execution | Raccoon/conveyor/blue canvas are strong | **Pass** |

The pattern is consistent: **brand and metaphor pass; conversion, trust, accessibility, and mobile fail.**

---

## Recommended iteration order

Do not polish the machine further until the page argument exists. Recommended order:

1. **Decide the conversion promise.** If pre-launch, use “join the waitlist” consistently.
2. **Make the form real.** `name`, `required`, autocomplete, endpoint/action, success and error states, expectation copy.
3. **Add the concrete hero subhead.** Explain sources, filtering, locality, and alert outcome in one sentence.
4. **Use the canonical scan-ratio visibly and consistently.** Either commit to `94 scanned · 3 worth your time` or clearly label demo numbers.
5. **Add a legible keeper alert / receipt section.** Include location, distance, freshness, value, evidence, verdict reason, claim/pass, and audit link.
6. **Repeat the CTA at the bottom.**
7. **Fix mobile as a separate composition.** Do not scale the 1200px desktop machine into unreadability.
8. **Add Watch → Judge → Alert.** Three steps, plain language, no jargon.
9. **Add strictness/control messaging.** Chill / Picky / Full Raccoon answers the noise objection.
10. **Add honest launch proof.** “0 gems shipped so far. The raccoon is hungry.” is better than ambiguous simulated proof.
11. **Remove dead links and dead CSS.**
12. **Fix accessibility semantics and contrast.**
13. **Clean the raccoon asset edge through the asset pipeline.**
14. **Only then optimize animation engineering and payload.**

---

## What not to do

- Do not respond by adding more machine detail.
- Do not add more jokes before adding comprehension.
- Do not ship fake-looking scan counts or example items without labeling them.
- Do not turn the page into a generic pastel SaaS template; the distinctiveness is worth keeping.
- Do not solve mobile by hiding the machine without replacing its explanatory role.
- Do not let design skills or external references override `UI_GUIDELINES.md` and `docs/LANDING.md`.

---

## UI/UX/design skills worth considering later

Per the request, nothing was installed. Hoardr already has strong local implementation skills (`next-best-practices`, `vercel-react-best-practices`, `vercel-composition-patterns`, `vercel-optimize`, `posthog-instrumentation`, `email-best-practices`, and protected-deployment guidance). The real gap is not basic React knowledge; it is a rigorous visual/UX/conversion/accessibility review loop with rendered evidence.

Ranked candidates from read-only research:

| Rank | Skill/resource | Best use | Caution |
|---:|---|---|---|
| 1 | `GoogleChrome/modern-web-guidance` | Build-time modern web-platform guidance: forms, accessibility, responsive primitives, CWV/INP/LCP/CLS, image priority, motion, sanitization. Strong complement to the existing React/Next skills. | Guidance lookup, not taste or CRO. Pin a version/commit rather than using mutable `@latest` flows; disable telemetry if adopted. |
| 2 | `vercel-labs/agent-skills` — `web-design-guidelines` | Final broad UI audit: accessibility, keyboard focus, forms, semantics, typography, images, motion, touch, and navigation state. Very strong ecosystem/reputation signal (official Vercel collection; hundreds of thousands of installs reported). | Audit checklist, not brand or conversion strategy. Generic Vercel rules must remain subordinate to Hoardr's locked lowercase/blue/collage system. |
| 3 | `coreyhaines31/marketingskills` — selectively `copywriting` + `cro` | Strongest conversion/copy resource found: value proposition, headline/subheadline/CTA, objection handling, proof placement, friction reduction, experiment hypotheses. | Community-authored. Do not install the whole marketing pack. Never let it invent proof, testimonials, scan counts, urgency, or a competing positioning source of truth. |
| 4 | `addyosmani/agent-skills` — selectively `frontend-ui-engineering` + `accessibility-engineering` | Production UI engineering discipline, responsive/stateful UI quality, WCAG audit/remediation workflow. | Large overlapping skill pack; install only a reviewed subset. Reconcile any WCAG 2.1 references upward to WCAG 2.2. |
| 5 | `anthropics/skills` — `frontend-design` | Anti-generic visual-direction pass: typography, palette, layout, motion restraint, distinctive rather than templated design. Strong adoption/reputation signal. | Hoardr's aesthetic is already locked. Use only as a constrained critic/variant generator, never as license to reopen the raccoon/Onest/blue brand system. |
| 6 | `jakubkrehel/skills` — selectively `better-interface` or one targeted craft skill | Final polish pass over spacing, alignment, type rendering, color/contrast, resilient layout, interface copy, and motion. | Community-authored and overlaps with the Vercel/Anthropic/Addy options. Use as a second opinion, not authority. |
| 7 | `AccessLint/skills` | Deepest accessibility-specialist workflow: keyboard/focus order, names/roles/states, zoom/reflow, reduced motion, form errors, target size. | Much smaller adoption signal; vet carefully. Automated accessibility scanning is evidence, not proof of conformance. |
| 8 | `microsoft/playwright-cli` **or** Vercel `next-dev-loop`/`agent-browser` | Rendered verification: screenshots, traces, accessibility tree, responsive checks, protected-preview workflows. Playwright aligns especially well with plan 07's required `verify:web` gate. | Choose one browser-control approach, not both initially. Adapt everything to lane wrappers and dev-lane targets only. |

Lower-priority or skip for now: whole multi-skill repositories, generic low-star landing-page/CRO skills, `shadcn/ui` guidance (not Hoardr's stack), and documentation-writing skills that do not understand conversion copy.

If adopting only a small set later, the sane minimal stack is:

1. `modern-web-guidance` while building;
2. selective `copywriting`/`cro` for the conversion argument;
3. `web-design-guidelines` as the final broad UI audit;
4. Playwright-based rendered verification aligned with `verify:web`;
5. `frontend-design` only if the page starts feeling generic;
6. a deeper accessibility skill only if axe/browser inspection proves insufficient.

Agent skills are executable influence, not just documentation. Review the exact upstream tree at a pinned commit before adoption, and make every external skill explicitly subordinate to `AGENTS.md`, lane rules, `UI_GUIDELINES.md`, `docs/LANDING.md`, and plan ownership boundaries.

## Bottom line

Keep the raccoon machine. It has real brand value.

Do not mistake it for a landing page.

The next iteration should not be “make the machine cooler.” It should be “build the missing argument around the machine”: concrete promise, mechanism, proof, control, honest status, accessible content, mobile legibility, and a form that actually works.
