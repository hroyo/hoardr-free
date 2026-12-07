import { spacingTokens, typeScaleTokens } from "@hoardr/brand";
import type { MetricProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentTextColors } from "./tone";

export function Metric({ label, value, accent }: MetricProps) {
  const colors = useColorTokens();
  const accents = accentTextColors(colors);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: spacingTokens[1] }}>
      <span
        style={{
          color: colors.inkMuted,
          fontFamily: '"Geist Mono", ui-monospace, monospace',
          fontSize: typeScaleTokens.caption.size,
          lineHeight: `${typeScaleTokens.caption.lineHeight}px`,
          letterSpacing: "0.08em",
          textTransform: "uppercase"
        }}
      >
        {label}
      </span>
      <span
        style={{
          color: accent ? accents[accent] : colors.ink,
          fontFamily: '"Geist Mono", ui-monospace, monospace',
          fontSize: typeScaleTokens.headline.size,
          lineHeight: `${typeScaleTokens.headline.lineHeight}px`,
          fontWeight: 600,
          fontVariantNumeric: "tabular-nums"
        }}
      >
        {value}
      </span>
    </div>
  );
}
