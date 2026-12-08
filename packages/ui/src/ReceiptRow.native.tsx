import { fontFamilyTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import { Text, View } from "react-native";
import type { ReceiptRowProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentTextColors } from "./tone";

export function ReceiptRow({ label, value, accent, divider = false }: ReceiptRowProps) {
  const colors = useColorTokens();
  const accents = accentTextColors(colors);
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: spacingTokens[4],
        paddingVertical: spacingTokens[2],
        ...(divider ? { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle } : {})
      }}
    >
      <Text
        style={{
          color: colors.inkMuted,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.caption.size,
          lineHeight: typeScaleTokens.caption.lineHeight
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          color: accent ? accents[accent] : colors.ink,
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
