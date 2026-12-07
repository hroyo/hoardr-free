import { radiusTokens, spacingTokens } from "@hoardr/brand";
import type { SheetProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { surfaceColors } from "./tone";

export function Sheet({ tone = "surface", handle = true, padding = 4, children }: SheetProps) {
  const colors = useColorTokens();
  const surfaces = surfaceColors(colors);
  return (
    <div
      style={{
        backgroundColor: surfaces[tone],
        borderRadius: `${radiusTokens.sheet}px ${radiusTokens.sheet}px 0 0`,
        border: `1px solid ${colors.borderSubtle}`,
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
            backgroundColor: colors.borderStrong,
            margin: `0 auto ${spacingTokens[3]}px`
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
