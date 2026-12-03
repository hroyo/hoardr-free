import { colorTokens, radiusTokens, spacingTokens } from "@hoardr/brand";
import type { SheetProps } from "./props";
import { surfaceColors } from "./tone";

export function Sheet({ tone = "surface", handle = true, padding = 4, children }: SheetProps) {
  return (
    <div
      style={{
        backgroundColor: surfaceColors[tone],
        borderRadius: `${radiusTokens.sheet}px ${radiusTokens.sheet}px 0 0`,
        border: `1px solid ${colorTokens.borderSubtle}`,
        borderBottom: "none",
        padding: spacingTokens[padding]
      }}
    >
      {handle ? (
        <div
          style={{
            width: 40,
            height: 4,
            borderRadius: radiusTokens.chip,
            backgroundColor: colorTokens.borderStrong,
            margin: `0 auto ${spacingTokens[3]}px`
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
