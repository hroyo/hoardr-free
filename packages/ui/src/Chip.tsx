import { radiusTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import type { ChipProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { chipColors } from "./tone";

export function Chip({ label, tone = "muted" }: ChipProps) {
  const themeColors = useColorTokens();
  const colors = chipColors(themeColors, tone);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: `${spacingTokens[1]}px ${spacingTokens[3]}px`,
        borderRadius: radiusTokens.chip,
        border: `1px solid ${colors.border}`,
        backgroundColor: themeColors.surface,
        color: colors.text,
        fontFamily: "var(--font-hoardr-sans), Onest, system-ui, sans-serif",
        fontSize: typeScaleTokens.label.size,
        lineHeight: `${typeScaleTokens.label.lineHeight}px`,
        fontWeight: typeScaleTokens.label.weight
      }}
    >
      {label}
    </span>
  );
}
