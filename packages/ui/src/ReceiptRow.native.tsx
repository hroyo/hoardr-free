import { colorTokens, fontFamilyTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import { Text, View } from "react-native";
import type { ReceiptRowProps } from "./props";
import { accentColors } from "./tone";

export function ReceiptRow({ label, value, accent, divider = false }: ReceiptRowProps) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: spacingTokens[4],
        paddingVertical: spacingTokens[2],
        ...(divider ? { borderBottomWidth: 1, borderBottomColor: colorTokens.borderSubtle } : {})
      }}
    >
      <Text
        style={{
          color: colorTokens.inkMuted,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.caption.size,
          lineHeight: typeScaleTokens.caption.lineHeight
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          color: accent ? accentColors[accent] : colorTokens.ink,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.body.size,
          lineHeight: typeScaleTokens.body.lineHeight,
          fontVariant: ["tabular-nums"]
        }}
      >
        {value}
      </Text>
    </View>
  );
}
