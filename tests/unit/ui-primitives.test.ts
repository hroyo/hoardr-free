import { describe, expect, it } from "vitest";
import { colorTokens, lightColorTokens } from "@hoardr/brand";
import { accentColors, accentFillText, chipColors, genuiComponents, inkColors, surfaceColors, textColors } from "@hoardr/ui";

describe("ui primitives tone mapping", () => {
  it("maps every accent tone to a brand token value", () => {
    expect(accentColors(colorTokens)).toEqual({
      keeper: colorTokens.keeperPink,
      free: colorTokens.freeGreen,
      scan: colorTokens.scanCyan,
      danger: colorTokens.dangerRed,
      brand: colorTokens.brandOrange
    });
  });

  it("maps surface tones to the two approved surfaces", () => {
    expect(surfaceColors(colorTokens)).toEqual({
      surface: colorTokens.surface,
      raised: colorTokens.surfaceRaised
    });
  });

  it("resolves muted chips to the inkMuted + borderSubtle pair", () => {
    expect(chipColors(colorTokens, "muted")).toEqual({
      border: colorTokens.borderSubtle,
      text: colorTokens.inkMuted
    });
  });

  it("resolves accent chips to accent-colored border and text", () => {
    expect(chipColors(colorTokens, "keeper")).toEqual({
      border: colorTokens.keeperPink,
      text: colorTokens.keeperPink
    });
  });

  it("maps ink tones to the three approved text colors", () => {
    expect(inkColors(colorTokens)).toEqual({
      ink: colorTokens.ink,
      muted: colorTokens.inkMuted,
      placeholder: colorTokens.inkPlaceholder
    });
  });

  it("textColors covers both ink and accent tones", () => {
    expect(textColors(colorTokens).muted).toBe(colorTokens.inkMuted);
    expect(textColors(colorTokens).scan).toBe(colorTokens.scanCyan);
  });

  it("uses light-safe accent text tokens without changing fixed accent fills", () => {
    expect(textColors(lightColorTokens).free).toBe(lightColorTokens.freeGreenText);
    expect(chipColors(lightColorTokens, "scan").text).toBe(lightColorTokens.scanCyanText);
    expect(accentColors(lightColorTokens).free).toBe(lightColorTokens.freeGreen);
    expect(accentColors(lightColorTokens).brand).toBe(lightColorTokens.brandOrange);
  });

  it("filled accents pair with the approved contrast ink", () => {
    expect(accentFillText(colorTokens).brand).toBe(colorTokens.inkInverse);
    expect(accentFillText(colorTokens).free).toBe(colorTokens.inkInverse);
    expect(accentFillText(colorTokens).keeper).toBe(colorTokens.inkInverse);
  });
});

describe("genui component library (OpenUI spec vocabulary)", () => {
  const byName = (name: string) => genuiComponents.find((c) => c.name === name);

  it("maps every spec name to a primitive component", () => {
    expect(genuiComponents.map((c) => c.componentName)).toEqual([
      "Stack",
      "Text",
      "Metric",
      "Chip",
      "ReceiptRow",
      "KeeperCard",
      "KeeperListing",
      "Button",
      "Sheet"
    ]);
    expect(genuiComponents.length).toBeLessThanOrEqual(30);
  });

  it("describes every prop for the model", () => {
    for (const component of genuiComponents) {
      for (const [key, field] of Object.entries(component.props.shape)) {
        expect((field as { description?: string }).description, `${component.name}.${key}`).toBeTruthy();
      }
    }
  });

  it("accepts a valid KeeperListing payload", () => {
    const props = byName("KeeperListing")!.props;
    const parsed = props.safeParse({
      title: "IKEA crib, solid wood",
      distance: "1.2 mi · Mission",
      worth: "Disassembled but complete; retails $180.",
      freshnessLabel: "Verified 6 min ago",
      actionLabel: "Review approval",
      valueLabel: "~$120",
      accent: "keeper"
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects off-vocabulary tones", () => {
    const props = byName("Chip")!.props;
    expect(props.safeParse({ label: "hi", tone: "purple" }).success).toBe(false);
    expect(props.safeParse({ label: "hi", tone: "keeper" }).success).toBe(true);
  });

  it("rejects spacing values outside the 4px grid", () => {
    const props = byName("Stack")!.props;
    expect(props.safeParse({ gap: 7 }).success).toBe(false);
    expect(props.safeParse({ gap: 8 }).success).toBe(true);
  });
});
