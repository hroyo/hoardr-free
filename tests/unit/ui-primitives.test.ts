import { describe, expect, it } from "vitest";
import { colorTokens } from "@hoardr/brand";
import { accentColors, accentFillText, chipColors, inkColors, surfaceColors, textColors } from "@hoardr/ui";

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

  it("maps ink tones to the three approved text colors", () => {
    expect(inkColors).toEqual({
      ink: colorTokens.ink,
      muted: colorTokens.inkMuted,
      placeholder: colorTokens.inkPlaceholder
    });
  });

  it("textColors covers both ink and accent tones", () => {
    expect(textColors.muted).toBe(colorTokens.inkMuted);
    expect(textColors.scan).toBe(colorTokens.scanCyan);
  });

  it("filled accents pair with the approved contrast ink", () => {
    expect(accentFillText.brand).toBe(colorTokens.ink);
    expect(accentFillText.free).toBe(colorTokens.background);
    expect(accentFillText.keeper).toBe(colorTokens.background);
  });
});
