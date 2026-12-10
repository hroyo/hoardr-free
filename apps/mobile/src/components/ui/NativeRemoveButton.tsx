import { StyleSheet } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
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
      style={[
        styles.button,
        { backgroundColor: colorTokens.surfaceRaised }
      ]}
    >
      <Text style={{ color: colorTokens.ink, fontSize: 24, lineHeight: 28, /* tokens:allow — x glyph sizing, not type-scale text */ }}>×</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: sizeTokens.touchTarget,
    height: sizeTokens.touchTarget,
    borderRadius: radiusTokens.chip,
    alignItems: "center",
    justifyContent: "center"
  }
});
