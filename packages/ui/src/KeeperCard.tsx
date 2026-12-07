import { radiusTokens, spacingTokens } from "@hoardr/brand";
import type { KeeperCardProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentColors, surfaceColors } from "./tone";

export function KeeperCard({ tone = "surface", accent, padding = 4, children }: KeeperCardProps) {
  const colors = useColorTokens();
  const accents = accentColors(colors);
  const surfaces = surfaceColors(colors);
  return (
    <div
      style={{
        backgroundColor: surfaces[tone],
        borderRadius: radiusTokens.card,
        border: `1px solid ${colors.borderSubtle}`,
        ...(accent ? { borderLeft: `3px solid ${accents[accent]}` } : {}),
        padding: spacingTokens[padding]
      }}
    >
      {children}
    </div>
  );
}
