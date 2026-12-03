import { colorTokens } from "@hoardr/brand";
import type { AccentTone, ChipTone, SurfaceTone } from "./props";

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
