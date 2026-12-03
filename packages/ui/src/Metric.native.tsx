import { colorTokens, fontFamilyTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import { Text, View } from "react-native";
import type { MetricProps } from "./props";
import { accentColors } from "./tone";

export function Metric({ label, value, accent }: MetricProps) {
  return (
    <View style={{ gap: spacingTokens[1] }}>
      <Text
        style={{
          color: colorTokens.inkMuted,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.caption.size,
          lineHeight: typeScaleTokens.caption.lineHeight,
          letterSpacing: typeScaleTokens.caption.size * 0.08,
          textTransform: "uppercase"
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          color: accent ? accentColors[accent] : colorTokens.ink,
          fontFamily: fontFamilyTokens.functionalMono,
          fontSize: typeScaleTokens.headline.size,
          lineHeight: typeScaleTokens.headline.lineHeight,
          fontWeight: "600",
          fontVariant: ["tabular-nums"]
        }}
      >
        {value}
      </Text>
    </View>
  );
}
