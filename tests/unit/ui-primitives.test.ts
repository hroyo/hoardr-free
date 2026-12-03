import { describe, expect, it } from "vitest";
import { colorTokens } from "@hoardr/brand";
import { accentColors, chipColors, surfaceColors } from "@hoardr/ui";

describe("ui primitives tone mapping", () => {
  it("maps every accent tone to a brand token value", () => {
    expect(accentColors).toEqual({
      keeper: colorTokens.keeperPink,
      free: colorTokens.freeGreen,
      scan: colorTokens.scanCyan,
      danger: colorTokens.dangerRed,
      brand: colorTokens.brandBlue
    });
  });

  it("maps surface tones to the two approved surfaces", () => {
    expect(surfaceColors).toEqual({
      surface: colorTokens.surface,
      raised: colorTokens.surfaceRaised
    });
  });

  it("resolves muted chips to the inkMuted + borderSubtle pair", () => {
    expect(chipColors("muted")).toEqual({
      border: colorTokens.borderSubtle,
      text: colorTokens.inkMuted
    });
  });

  it("resolves accent chips to accent-colored border and text", () => {
    expect(chipColors("keeper")).toEqual({
      border: colorTokens.keeperPink,
      text: colorTokens.keeperPink
    });
  });
});
