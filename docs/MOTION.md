# Hoardr Motion Reference

This document explains how Hoardr should move. It is the narrative and implementation companion to the binding rules in [`UI_GUIDELINES.md`](../UI_GUIDELINES.md#8-motion-and-feedback). If this document and `UI_GUIDELINES.md` disagree, `UI_GUIDELINES.md` wins; fix this document rather than treating both as canonical.

The short version:

> Product motion is quiet and evidentiary. Brand motion may be tactile and scrappy. Never make the interface feel like a casino.

Motion exists to explain change. It can show where something came from, what caused it, whether work is happening, and whether a consequential action completed. It is not a layer of decoration applied after the interface is designed.

## 1. Motion personality

Hoardr's motion personality comes from the product metaphor: a precise machine sorting chaotic curb-side abundance.

| Quality | Expression |
|---|---|
| Precise scanner | Counts, verification progress, deterministic state transitions, quick settling |
| Physical found objects | Cards, paper scraps, and mascot props may rotate, fall, or settle with weight |
| Deliberate receipts | Verdicts and confirmations feel recorded and stable, not celebratory noise |
| Restrained evidence | Photos, prices, receipts, verification copy, and trust states stay visually sober |
| Playful raccoon | Personality appears in scoped mascot/collage moments, not throughout dense workflows |

The product should feel fast because it respects the user's time. Expressive motion is concentrated in first impressions and rare moments: marketing, first-run onboarding, empty states, and occasional completion moments. Repeating that theater inside feed browsing or forms would make the product feel slower and less trustworthy.

## 2. The core rule

Do not ask “should this fade or slide?” first. Ask:

1. What changed?
2. What relationship should the user understand?
3. Does position itself carry meaning?
4. How often will the user experience this motion?
5. What feedback remains when motion is reduced or skipped?

The central rule is:

> Movement means location.

If an element did not meaningfully move through the interface, do not translate it. A fade is often the honest transition. Sliding everything creates false spatial meaning, draws too much attention, and makes dense product surfaces feel unstable.

## 3. Choosing the transition pattern

### Platform-native navigation

Use the platform's push/back transition for hierarchical navigation. On iOS this normally means horizontal slide/parallax; on Android it may combine movement with fade. Do not replace it with a custom transition unless the navigation object itself has a persistent visual continuity.

Use it when:

- moving from a list to a detail
- drilling deeper into a hierarchy
- returning back up that hierarchy

The reverse navigation must reverse the spatial direction. Forward is not interchangeable with backward.

### Shared-axis movement

Use shared-axis movement when order or peer relationships matter.

Examples:

- onboarding step 1 → step 2 → step 3
- horizontally swiped cards or galleries
- forward/backward movement through a constrained flow

The direction must encode order. If forward enters from the right, backward enters from the left. Do not use the same direction in both cases.

### Sheets, drawers, and overlays

Use vertical movement for surfaces with a physical origin outside the visible canvas.

Examples:

- bottom sheets
- filters or compose surfaces
- modal pickers
- drawers

A bottom sheet should enter from the bottom and leave toward the bottom. The scrim may fade because the scrim is not traveling through space.

### Persistent containers

When the same object changes state, keep the container stable.

Examples:

- a card expanding into detail
- a row opening an inline inspection state
- a button becoming a progress/confirmation state

Prefer container transforms or in-place state transitions. Do not slide a control out and slide a replacement in when the user perceives it as the same object.

### Fade-through

Use fade-through when the outgoing and incoming content are unrelated.

Examples:

- switching between root tabs with no spatial order
- replacing one empty/error/loading state with another unrelated state
- moving between unrelated top-level destinations

A fade-through avoids the messy middle of two partially transparent screens sliding over each other.

### Fade or crossfade

Use fade when content changes inside a stable frame.

Examples:

- swapping listing photos in a fixed media frame
- replacing a placeholder image with the loaded image
- changing an icon or illustration in place
- revealing a scrim/backdrop
- alternating copy in a fixed onboarding layout

Fades are not a failure of imagination. They are often the correct choice precisely because they do not invent motion through space.

### Small insertion feedback

Use a small rise plus fade, or a layout transition, when the user needs help noticing insertion or removal.

Examples:

- a newly added want row
- an inline validation message
- a newly arrived notification
- a toast or compact status notice

Keep component translation small — usually about 2–8 px. The purpose is orientation, not travel.

### Keep easing simple

The working rule is: ease motion in and out. Ordinary UI should accelerate and settle naturally rather than moving at one constant robotic speed or stopping abruptly. Do not make implementers choose among a large taxonomy of curves for normal product work.

Constant velocity is the narrow exception for continuous mechanical or physical systems: conveyor belts, tickers, spins, and authored object physics such as horizontal projectile travel or rotation. Even there, the object entering or leaving the scene as a whole should still feel physically motivated rather than mechanically linear.

### Direct manipulation

Use spring-like or finger-following motion only when the user is physically manipulating something.

Examples:

- dragging a sheet
- swiping a card
- pulling or repositioning a mascot prop in a brand set-piece
- dismissing a surface by gesture

The animation should preserve the gesture's velocity. A motionless programmatic transition should not pretend to be a physical gesture.

## 4. Component-level rules

Repeated product components should usually be still. They earn attention through hierarchy and state, not choreography.

### Default component posture

- No entrance animation for repeated rows, cards, fields, chips, and buttons.
- Use immediate state feedback for press, selection, disabled, and loading.
- If a component appears as a direct consequence of an action, use small rise + fade or a layout transition.
- Never animate a small control across a large portion of the screen.
- Never use bouncy motion for destructive, financial, verification, or trust-critical states.

### Component pattern table

| Component moment | Preferred treatment |
|---|---|
| Button press | Immediate opacity/scale/color feedback |
| Button loading | Stable container; spinner or progress replaces label without layout jump |
| Button success | Short state confirmation; no confetti by default |
| Chip selection | Immediate state change, optional subtle scale/opacity |
| Badge/count update | Instant or very short opacity/scale tick |
| Validation message | Small rise + fade near the field |
| New list row | Layout transition or small rise + fade |
| Removed list row | Collapse/fade toward its existing location |
| Card opening detail | Platform navigation or persistent-container transform |
| Image load | Fade inside stable aspect-ratio frame |
| Toast/notice | Small rise + fade, then calm exit |
| Sheet | Vertical movement plus scrim fade |

## 5. Frequency is a design constraint

Motion cost compounds with frequency. A delightful 250 ms animation once per session can become friction when repeated on every row.

Treat frequency as part of the design:

| Frequency | Motion budget |
|---|---|
| Once ever / first-run | Scoped brand theater is acceptable |
| Rare consequential action | Clear confirmation beat |
| Occasional workflow transition | Normal product transition |
| Frequent browsing/filtering | Minimal or none |
| Every keypress/scroll/row | No decorative animation |

High-frequency interactions include feed scrolling, filtering, typing, switching tabs, opening ordinary rows, and scanning dense lists. These should feel immediate. The system can still use layout animation when it clarifies insertion or reordering, but it should not perform.

## 6. Feedback and confirmation

Motion is only one feedback channel. Important state must remain understandable through text, color, layout, accessibility announcements, and sometimes haptics.

### Critical actions

For infrequent high-stakes actions — claim approval, pickup confirmation, verification completion — the user should see a labeled intermediate state before resolution. The sequence is more important than raw speed:

1. User acts.
2. UI acknowledges the work (`Approving claim…`).
3. UI resolves into a stable final state (`Claim approved`).

A silent instant flip can feel like nothing happened. A short confirmation beat creates perceived reliability.

### Ordinary actions

Do not apply the same ceremony to high-frequency actions. A filter chip, tab, or feed refresh should not pause for a confirmation animation.

### Haptics

Haptics can reinforce a small number of meaningful moments:

- claim approved
- want saved
- verification complete
- pickup confirmed

Haptics supplement visible state. They never replace it.

## 7. Reduced motion

Reduced motion is an accessibility contract, not merely a performance mode.

When reduced motion is enabled:

- remove large travel, rotation, parallax, oscillation, zooming, and repeated animation
- avoid sustained motion in the user's peripheral vision
- preserve ordering, labels, completion state, and causal feedback
- use instant state changes or simple opacity transitions where appropriate
- ensure marketing and onboarding content is complete without animation

Do not treat reduced motion as “delete the feedback.” If a claim approval normally animates into a confirmed receipt state, the reduced-motion user still needs the acknowledgment and final state. The motion may disappear; the information may not.

Reanimated animations are configured for system reduced-motion behavior by default, but product code still has to design the reduced experience. Verify both paths rather than assuming the library solved the design problem.

## 8. Implementation rules

These implementation rules support the design rules; they do not replace them.

### Token use

Reusable durations and easings come from `@hoardr/brand`:

- `motionTokens.fastMs` — micro-interactions
- `motionTokens.baseMs` — ordinary product transitions
- `motionTokens.slowMs` — sheets and larger product state changes
- `motionTokens.marketingMinMs` / `marketingMaxMs` — marketing and first-run brand-theater reveals

Do not hardcode raw durations or one-off cubic-bezier values in screens or shared primitives. If the existing tokens cannot express a repeated need, extend the token system deliberately.

Bespoke authored set-pieces — such as a deliberately choreographed onboarding mascot sequence — may use an authored timeline when the motion is part of the content itself. Such a set-piece must be nonblocking, documented, reduced-motion aware, and must not become a reusable timing system by accident.

### Native/Reanimated rules

- Animate `transform` and `opacity`; avoid animating layout properties such as width, height, top, and left.
- Keep transient motion in shared values; keep product truth in React state or the application store.
- Do not call React state setters per animation frame.
- Prefer reusable entering/exiting/layout builders for repeated component behavior.
- Cancel or cleanly abandon transient motion on unmount and route change.
- Do not pass unresolved platform dynamic-color objects into Reanimated worklets; resolve static colors where the renderer requires them.
- Make sure interrupting an animation does not corrupt product state.

### Web rules

- Use generated CSS variables for canonical durations/easings.
- Respect `prefers-reduced-motion` in CSS and in JavaScript-driven animation.
- Marketing pages must remain complete and legible with animation disabled.
- Avoid animating layout-causing properties when transform/opacity can express the same change.

## 9. Brand set-pieces

A brand set-piece is motion as content, not motion as interface chrome. Examples include the onboarding raccoon sequence, a marketing collage reveal, or a scanning/verification moment designed as part of the brand story.

A set-piece is acceptable when all of these are true:

- it is scoped to a rare or first-run moment
- it does not block the user's next action
- it does not obscure evidence or listing photography
- it has a reduced-motion representation
- it uses the established personality: precise scanning, physical found objects, deliberate receipts
- it does not introduce a second motion token system

A set-piece is not a license to animate everything else on the screen. The interface around it should remain stable.

### Currently recognized set-pieces

- **First-run onboarding giveaway-object burst.** Physically tossed giveaway objects may rotate and travel around the mascot because the sequence is the brand story, not interface chrome. It remains scoped to onboarding, nonblocking, and reduced motion must replace the flight with a stable complete composition.
- **Marketing collage/machine reveals.** Ordinary paper, blueprint, scanner, and mechanical reveals stay within the marketing token range. The machine boot may use an authored set-piece timeline, but one timeline source must drive the CSS fallback, hydration handoff, and live machine rather than independent copies. Product utility pages do not inherit this treatment.
- **Rare scan/verdict culmination.** A scan counter or verdict receipt may use a short deliberate settlement when it marks a meaningful completion. It must not become confetti or a reward-loop animation.

Any new bespoke set-piece should be added here before it becomes a reusable pattern.

## 10. Common mistakes

### “Never fade, always slide”

Incorrect. Sliding every element implies everything moved through space. Use fades for replacement inside persistent frames, unrelated destinations, imagery, scrims, and state swaps.

### “Everything enters”

Incorrect. Repeated rows and controls should usually already be there. Entrance choreography on every item makes the app slower and less legible.

### “Bounce means delight”

Usually incorrect in Hoardr. Bounce can work for mascot/collage objects, but not for trust-critical product state. Hoardr's delight should feel scrappy and precise, not like a game reward loop.

### “Reduced motion means no state change”

Incorrect. Reduced motion changes how feedback is delivered, not whether feedback exists.

### “Motion is a screen-level implementation detail”

Incorrect. Motion is part of the component contract. A component that animates differently in every screen is design-system drift even if all durations are technically valid.

## 11. Review checklist

Before approving an animation, answer:

- [ ] What information or orientation does this motion provide?
- [ ] Would removing it make the interface harder to understand?
- [ ] Does translation correspond to a real spatial relationship?
- [ ] Is fade being used because no meaningful movement exists?
- [ ] Is the motion small enough for a component-level change?
- [ ] Does the exit reverse the entrance coherently?
- [ ] Does it use canonical duration/easing tokens?
- [ ] Is it appropriate for the frequency of the interaction?
- [ ] Can the user interact before it finishes?
- [ ] What exactly happens with reduced motion enabled?
- [ ] Is important state still visible without animation?
- [ ] Does it avoid decorating listing photos, receipts, prices, or verification evidence?
- [ ] If it is a bespoke brand set-piece, is it scoped, documented, nonblocking, and reduced-motion aware?

The most useful final test:

> If this animation were removed, would the user lose information or orientation?

- Yes: the animation may be justified.
- No: remove it or reduce it to subtle feedback.
- Important state disappears in reduced motion: the reduced-motion design is wrong.

## 12. Patterns proven in the current implementation

These patterns are already present in the onboarding and marketing machine work and are worth preserving as the system evolves.

### Server-rendered first frame and hydration handoff

The marketing machine treats the server-rendered poster as the zero-latency first frame. Copy and structure remain in the DOM; animation is a visual reveal, never a preload gate. Reduced-motion, no-JS, and narrow-viewport users receive a complete composed scene instead of a blank stage.

The live machine then continues from the poster animation's document timeline. If hydration is slow, the boot skips forward rather than restarting with a visible jump. The CSS poster, hydration logic, and live machine must agree on one timeline source; copied duration literals and stale comments are design-system drift. This is the correct web rule:

> A hydrated animation may continue or skip a cinematic; it must never restart it.

Only one representation should own the scene after handoff. Static posters, live machines, and decorative duplicates must not compete visually or in the accessibility tree.

### Spatial causality

The machine boot works because objects enter from meaningful physical origins:

- crane and raccoon descend from above
- conveyor machinery slides in from stage directions
- the belts start empty
- listing cards stream in only after the conveyor exists
- the first keeper is produced by the system rather than materializing in the phone

This is stronger than a generic “slide everything” rule. The important principle is causality: the audience can tell what produced each object. Do not let items pop into existence when their source can be shown or implied.

### Composited entrance motion

The marketing CSS animates the independent CSS `translate` property for entrances so entrance motion composes with each element's placement transform. The equivalent native pattern is a wrapper node: one layer owns static placement, another owns animated translation/rotation/scale. Do not overwrite a positioning transform with an animation transform and then reconstruct every placement offset inside the animation.

### Coherent depth

The onboarding object burst uses depth as a system rather than as randomness:

- near objects are larger, more opaque, higher in z-order, and travel more strongly
- mid-depth objects sit between those extremes
- far objects are smaller, dimmer, lower in z-order, and travel with reduced amplitude

That is the correct model. Depth changes should be coherent across scale, opacity, speed/amplitude, and layering. Randomizing each property independently breaks the physical illusion.

### Projectile decomposition

The tossed-object animation does not apply one easing curve to every property. Horizontal travel and rotation use constant velocity while vertical motion separates rise and fall. That is physically legible: gravity affects the vertical axis, not the horizontal axis.

This is the narrow exception to the ease-in-and-out rule. Constant velocity is acceptable inside continuous mechanical or authored physical motion — horizontal projectile travel, rotation, conveyors, tickers, counters, and spins. It remains wrong for ordinary UI movement.

### Interaction hints without interaction gates

The onboarding tap prompt appears after a delay, but the tap action becomes available as soon as the line is ready. That is correct: the hint is progressive disclosure, not a gate. A user who already understands the interface never waits for the hint animation.

### Re-trigger guards and deterministic lifetime

The onboarding burst guards against repeated taps while a burst is active. That prevents duplicate object instances and stacked timelines. The lifetime rule should be equally explicit:

> A set-piece remains mounted for the computed end of its authored timeline: maximum delay + duration + intentional trailing tail.

Do not maintain an unrelated timeout that can cut off late objects or leave finished objects mounted. If the next step begins while the burst settles, the overlap must be intentional and must not swallow user input.

### Constrained randomness

Both implementations avoid mechanical repetition in different ways: marketing uses a no-repeat window for drawn listing cards; onboarding samples distinct giveaway items for a burst. Randomness is acceptable in brand theater when it remains inside the designed grammar. Avoid immediate repetition when the user can perceive the sequence as a generated loop.

### Viewport-dependent simplification

The marketing machine treats narrow viewports as a constrained-motion case rather than shrinking the full theater into illegibility. That is a useful general rule: complexity is part of the motion budget. Small viewports may need a simpler composition, fewer simultaneous objects, or a static frame even when the user has not requested reduced motion.

### Performance discipline already proven

The marketing machine uses several implementation practices that should be copied into future motion systems:

- cache document geometry instead of forcing layout in every animation frame
- remeasure through `ResizeObserver` and font readiness rather than continuous layout reads
- use passive scroll listeners
- treat scroll-driven response as direct manipulation with linear coupling
- clamp large frame-time deltas so tab visibility changes do not cause physics jumps
- use `IntersectionObserver` to skip physics, spawning, and style writes while offscreen
- cancel animation frames, disconnect observers, remove listeners, clear timers, and remove generated DOM during teardown

These are not optional optimizations for a large set-piece. They are part of the motion design because they keep the sequence smooth, interruptible, and non-leaking.

## 13. References

- Apple Human Interface Guidelines — Motion: <https://developer.apple.com/design/human-interface-guidelines/motion>
- Material Design motion patterns: <https://m2.material.io/design/motion/the-motion-system.html>
- Material motion choreography: <https://m2.material.io/design/motion/choreography.html>
- React Native Reanimated accessibility/reduced motion: <https://docs.swmansion.com/react-native-reanimated/docs/guides/accessibility/>
- React Native Reanimated entering/exiting animations: <https://docs.swmansion.com/react-native-reanimated/docs/layout-animations/entering-exiting-animations/>
