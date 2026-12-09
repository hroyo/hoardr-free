import { Pressable, Text } from "react-native";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export type NativePlusButtonProps = {
  onPress: () => void;
  accessibilityLabel?: string;
};

export function NativePlusButton({ onPress, accessibilityLabel = "Add" }: NativePlusButtonProps) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      style={({ pressed }) => ({
        width: sizeTokens.touchTarget,
        height: sizeTokens.touchTarget,
        borderRadius: radiusTokens.chip,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colorTokens.surfaceRaised,
        opacity: pressed ? 0.7 : 1
      })}
    >
      <Text style={{ color: colorTokens.ink, fontSize: 26, lineHeight: 28, /* tokens:allow — plus glyph sizing, not type-scale text */ }}>+</Text>
    </Pressable>
  );
}
