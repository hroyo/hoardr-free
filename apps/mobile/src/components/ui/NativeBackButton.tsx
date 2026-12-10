import { StyleSheet } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export type NativeBackButtonProps = {
  onPress: () => void;
};

export function NativeBackButton({ onPress }: NativeBackButtonProps) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={10}
      style={[
        styles.button,
        { backgroundColor: colorTokens.surfaceRaised }
      ]}
    >
      <Text style={{ color: colorTokens.ink, fontSize: 30, lineHeight: 32, /* tokens:allow — chevron glyph sizing, not type-scale text, marginLeft: -2 */ }}>‹</Text>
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
