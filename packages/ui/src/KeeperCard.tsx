import { colorTokens, radiusTokens, spacingTokens } from "@hoardr/brand";
import type { KeeperCardProps } from "./props";
import { accentColors, surfaceColors } from "./tone";

export function KeeperCard({ tone = "surface", accent, padding = 4, children }: KeeperCardProps) {
  return (
    <div
      style={{
        backgroundColor: surfaceColors[tone],
        borderRadius: radiusTokens.card,
        border: `1px solid ${colorTokens.borderSubtle}`,
        ...(accent ? { borderLeft: `3px solid ${accentColors[accent]}` } : {}),
        padding: spacingTokens[padding]
      }}
    >
      {children}
    </div>
  );
}
