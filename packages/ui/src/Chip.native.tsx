import { colorTokens, fontFamilyTokens, radiusTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import { Text, View } from "react-native";
import type { ChipProps } from "./props";
import { chipColors } from "./tone";

export function Chip({ label, tone = "muted" }: ChipProps) {
  const colors = chipColors(tone);
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingVertical: spacingTokens[1],
        paddingHorizontal: spacingTokens[3],
        borderRadius: radiusTokens.chip,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colorTokens.surface
      }}
    >
      <Text
        style={{
          color: colors.text,
          fontFamily: fontFamilyTokens.brandSans,
          fontSize: typeScaleTokens.label.size,
          lineHeight: typeScaleTokens.label.lineHeight,
          fontWeight: "600"
        }}
      >
        {label}
      </Text>
    </View>
  );
}
