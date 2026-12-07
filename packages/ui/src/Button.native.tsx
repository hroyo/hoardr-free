import { fontFamilyTokens, radiusTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";
import { Pressable, Text } from "react-native";
import type { ButtonProps } from "./props";
import { useColorTokens } from "./color-scheme";
import { accentColors, accentFillText } from "./tone";

export function Button({ label, tone = "brand", onAction }: ButtonProps) {
  const colors = useColorTokens();
  const accents = accentColors(colors);
  const fillText = accentFillText(colors);
  return (
    <Pressable
      onPress={onAction}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: spacingTokens[5],
        borderRadius: radiusTokens.control,
        backgroundColor: accents[tone],
        opacity: pressed ? 0.8 : 1
      })}
    >
      <Text
        style={{
          color: fillText[tone],
          fontFamily: fontFamilyTokens.brandSans,
          fontSize: typeScaleTokens.label.size,
          lineHeight: typeScaleTokens.label.lineHeight,
          fontWeight: "700"
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
