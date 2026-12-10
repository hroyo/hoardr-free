/** Raccoon strictness tiers — the brand's locked paw-rated vocabulary
 * (UI_GUIDELINES §4). Predicates live in `passesStrictness`
 * (src/lib/finds-feed.ts); design rationale in docs/SLIDER_FILTER.md §8.
 * Platform-neutral on purpose: StrictnessDial.ios.tsx shadows
 * StrictnessDial.tsx on-device, so anything shared across both must live
 * outside the forked pair. */
export const STRICTNESS_TIERS: ReadonlyArray<{ name: string; blurb: string }> = [
  { name: "Chill", blurb: "every verified keeper" },
  { name: "Picky", blurb: "skips broken, heavy-work, hard-to-clean finds" },
  { name: "Full Raccoon", blurb: "only finds the judge could fully verify" }
];
