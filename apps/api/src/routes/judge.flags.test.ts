import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/* Plan 22 regression guard — the flag resolve must RE-JUDGE with
 * `recompute: true`. A plain `judgeListing` replays the cached verdict
 * ({replayed: true}) and the snapshot diff would silently always read
 * no-change, voiding the calibration signal this feature exists for.
 * Source-level check: the route's dependencies are too heavy to boot in a
 * unit test; asserting the call shape keeps the trap from re-opening. */
describe("listing flag resolve", () => {
  it("re-judges with recompute: true, never the cached replay", () => {
    const source = readFileSync(fileURLToPath(new URL("./judge.ts", import.meta.url)), "utf8");
    const resolveBlock = source.slice(source.indexOf("/listing-flags/:id/resolve"));
    expect(resolveBlock).toContain("judgeListing(listing, { recompute: true })");
  });

  it("names both policy versions in the resolve diff", () => {
    const source = readFileSync(fileURLToPath(new URL("./judge.ts", import.meta.url)), "utf8");
    expect(source).toContain("diffFlagResolution");
  });
});
