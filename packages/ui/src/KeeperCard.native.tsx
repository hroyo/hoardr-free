import { colorTokens, radiusTokens, spacingTokens } from "@hoardr/brand";
import { View } from "react-native";
import type { KeeperCardProps } from "./props";
import { accentColors, surfaceColors } from "./tone";

export function KeeperCard({ tone = "surface", accent, padding = 4, children }: KeeperCardProps) {
  return (
    <View
      style={{
        backgroundColor: surfaceColors[tone],
        borderRadius: radiusTokens.card,
        borderWidth: 1,
        borderColor: colorTokens.borderSubtle,
        ...(accent ? { borderLeftWidth: 3, borderLeftColor: accentColors[accent] } : {}),
        padding: spacingTokens[padding]
      }}
    >
      {children}
    </View>
  );
}
