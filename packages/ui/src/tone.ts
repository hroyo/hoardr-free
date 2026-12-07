import type { ColorTokens } from "@hoardr/brand";
import type { AccentTone, ChipTone, InkTone, SurfaceTone, TextTone } from "./props";

export const accentColors = (colors: ColorTokens): Record<AccentTone, string> => ({
  keeper: colors.keeperPink,
  free: colors.freeGreen,
  scan: colors.scanCyan,
  danger: colors.dangerRed,
  brand: colors.brandOrange
});

export const accentTextColors = (colors: ColorTokens): Record<AccentTone, string> => ({
  keeper: colors.keeperPinkText,
  free: colors.freeGreenText,
  scan: colors.scanCyanText,
  danger: colors.dangerRedText,
  brand: colors.brandOrange
});

export const surfaceColors = (colors: ColorTokens): Record<SurfaceTone, string> => ({
  surface: colors.surface,
  raised: colors.surfaceRaised
});

export const chipColors = (colors: ColorTokens, tone: ChipTone): { border: string; text: string } =>
  tone === "muted"
    ? { border: colors.borderSubtle, text: colors.inkMuted }
    : { border: accentTextColors(colors)[tone], text: accentTextColors(colors)[tone] };

export const inkColors = (colors: ColorTokens): Record<InkTone, string> => ({
  ink: colors.ink,
  muted: colors.inkMuted,
  placeholder: colors.inkPlaceholder
});

export const textColors = (colors: ColorTokens): Record<TextTone, string> => ({
  ...inkColors(colors),
  ...accentTextColors(colors)
});

export const accentFillText = (colors: ColorTokens): Record<AccentTone, string> => ({
  keeper: colors.inkInverse,
  free: colors.inkInverse,
  scan: colors.inkInverse,
  danger: colors.inkInverse,
  brand: colors.inkInverse
});
