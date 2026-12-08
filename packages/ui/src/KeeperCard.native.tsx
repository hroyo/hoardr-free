import { radiusTokens, spacingTokens } from "@hoardr/brand";
import { View } from "react-native";
import type { KeeperCardProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentColors, surfaceColors } from "./tone";

export function KeeperCard({ tone = "surface", accent, padding = 4, children }: KeeperCardProps) {
  const colors = useColorTokens();
  const accents = accentColors(colors);
  const surfaces = surfaceColors(colors);
  return (
    <View
      style={{
        backgroundColor: surfaces[tone],
        borderRadius: radiusTokens.card,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        ...(accent ? { borderLeftWidth: 3, borderLeftColor: accents[accent] } : {}),
        padding: spacingTokens[padding]
      }}
    >
      {children}
    </View>
  );
}
