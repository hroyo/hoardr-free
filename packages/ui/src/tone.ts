import { colorTokens } from "@hoardr/brand";
import type { AccentTone, ChipTone, InkTone, SurfaceTone, TextTone } from "./props";

export const accentColors: Record<AccentTone, string> = {
  keeper: colorTokens.keeperPink,
  free: colorTokens.freeGreen,
  scan: colorTokens.scanCyan,
  danger: colorTokens.dangerRed,
  brand: colorTokens.brandBlue
};

export const surfaceColors: Record<SurfaceTone, string> = {
  surface: colorTokens.surface,
  raised: colorTokens.surfaceRaised
};

export const chipColors = (tone: ChipTone): { border: string; text: string } =>
  tone === "muted"
    ? { border: colorTokens.borderSubtle, text: colorTokens.inkMuted }
    : { border: accentColors[tone], text: accentColors[tone] };

export const inkColors: Record<InkTone, string> = {
  ink: colorTokens.ink,
  muted: colorTokens.inkMuted,
  placeholder: colorTokens.inkPlaceholder
};

export const textColors: Record<TextTone, string> = { ...inkColors, ...accentColors };

// Filled-accent buttons need the pre-verified contrast partner: bright accents
// take black text, the dark brand blue takes white.
export const accentFillText: Record<AccentTone, string> = {
  keeper: colorTokens.background,
  free: colorTokens.background,
  scan: colorTokens.background,
  danger: colorTokens.background,
  brand: colorTokens.ink
};
