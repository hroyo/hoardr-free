import { Pressable, Text } from "react-native";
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
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colorTokens.surfaceRaised,
        opacity: pressed ? 0.7 : 1
      })}
    >
      <Text style={{ color: colorTokens.ink, fontSize: 30, lineHeight: 32, marginLeft: -2 }}>‹</Text>
    </Pressable>
  );
}
