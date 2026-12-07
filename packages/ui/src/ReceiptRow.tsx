import { spacingTokens, typeScaleTokens } from "@hoardr/brand";
import type { ReceiptRowProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentTextColors } from "./tone";

export function ReceiptRow({ label, value, accent, divider = false }: ReceiptRowProps) {
  const colors = useColorTokens();
  const accents = accentTextColors(colors);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: spacingTokens[4],
        padding: `${spacingTokens[2]}px 0`,
        ...(divider ? { borderBottom: `1px solid ${colors.borderSubtle}` } : {})
      }}
    >
      <span
        style={{
          color: colors.inkMuted,
          fontFamily: '"Geist Mono", ui-monospace, monospace',
          fontSize: typeScaleTokens.caption.size,
          lineHeight: `${typeScaleTokens.caption.lineHeight}px`
        }}
      >
        {label}
      </span>
      <span
        style={{
          color: accent ? accents[accent] : colors.ink,
          fontFamily: '"Geist Mono", ui-monospace, monospace',
          fontSize: typeScaleTokens.body.size,
          lineHeight: `${typeScaleTokens.body.lineHeight}px`,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        {value}
      </span>
    </div>
  );
}
