import { colorTokens, radiusTokens, spacingTokens } from "@hoardr/brand";
import { View } from "react-native";
import type { SheetProps } from "./props";
import { surfaceColors } from "./tone";

export function Sheet({ tone = "surface", handle = true, padding = 4, children }: SheetProps) {
  return (
    <View
      style={{
        backgroundColor: surfaceColors[tone],
        borderTopLeftRadius: radiusTokens.sheet,
        borderTopRightRadius: radiusTokens.sheet,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: colorTokens.borderSubtle,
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
            backgroundColor: colorTokens.borderStrong,
            marginBottom: spacingTokens[3]
          }}
        />
      ) : null}
      {children}
    </View>
  );
}
