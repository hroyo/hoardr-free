import { fontFamilyTokens, typeScaleTokens } from "@hoardr/brand";
import { Text as RNText } from "react-native";
import type { TextProps, TypeFamily } from "./props";
import { useColorTokens } from "./color-scheme";
import { textColors } from "./tone";

const familyMap: Record<TypeFamily, string> = {
  sans: fontFamilyTokens.brandSans,
  mono: fontFamilyTokens.functionalMono,
  pixel: fontFamilyTokens.displayPixel
};

export function Text({ level = "body", tone = "ink", family = "sans", children }: TextProps) {
  const colors = useColorTokens();
  const step = typeScaleTokens[level];
  return (
    <RNText
      style={{
        color: textColors(colors)[tone],
        fontFamily: familyMap[family],
        fontSize: level === "display" ? typeScaleTokens.display.mobileSize : step.size,
        lineHeight: level === "display" ? typeScaleTokens.display.mobileLineHeight : step.lineHeight,
        fontWeight: String(step.weight) as "400" | "600" | "800",
        letterSpacing: parseFloat(step.tracking) * step.size,
        ...(family === "mono" ? { fontVariant: ["tabular-nums" as const] } : {})
      }}
    >
      {children}
    </RNText>
  );
}
