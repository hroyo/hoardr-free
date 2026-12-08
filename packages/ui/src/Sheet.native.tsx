import { radiusTokens, spacingTokens } from "@hoardr/brand";
import { View } from "react-native";
import type { SheetProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { surfaceColors } from "./tone";

export function Sheet({ tone = "surface", handle = true, padding = 4, children }: SheetProps) {
  const colors = useColorTokens();
  const surfaces = surfaceColors(colors);
  return (
    <View
      style={{
        backgroundColor: surfaces[tone],
        borderTopLeftRadius: radiusTokens.sheet,
        borderTopRightRadius: radiusTokens.sheet,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: colors.borderSubtle,
        padding: spacingTokens[padding]
      }}
    >
      {handle ? (
        <View
          style={{
            alignSelf: "center",
            width: 40,
            height: 4,
            borderRadius: radiusTokens.chip,
            backgroundColor: colors.borderStrong,
            marginBottom: spacingTokens[3]
          }}
        />
      ) : null}
      {children}
    </View>
  );
}
