import { radiusTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import type { ButtonProps } from "./props";
import { accentColors, accentFillText } from "./tone";

export function Button({ label, tone = "brand", onAction }: ButtonProps) {
  return (
    <button
      type="button"
      onClick={onAction}
      style={{
        alignSelf: "flex-start",
        minHeight: 44,
        padding: `${spacingTokens[3]}px ${spacingTokens[5]}px`,
        borderRadius: radiusTokens.control,
        border: "none",
        cursor: "pointer",
        backgroundColor: accentColors[tone],
        color: accentFillText[tone],
        fontFamily: "var(--font-hoardr-sans), Onest, system-ui, sans-serif",
        fontSize: typeScaleTokens.label.size,
        lineHeight: `${typeScaleTokens.label.lineHeight}px`,
        fontWeight: 700
      }}
    >
      {label}
    </button>
  );
}
