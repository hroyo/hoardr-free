import { Pressable, Text } from "react-native";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export type NativeRemoveButtonProps = {
  onPress: () => void;
  accessibilityLabel?: string;
};

export function NativeRemoveButton({ onPress, accessibilityLabel = "Remove" }: NativeRemoveButtonProps) {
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
      <Text style={{ color: colorTokens.ink, fontSize: 24, lineHeight: 28, /* tokens:allow — x glyph sizing, not type-scale text */ }}>×</Text>
    </Pressable>
  );
}
