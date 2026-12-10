import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { SymbolView } from "expo-symbols";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

export type NativeLocateButtonProps = {
  onPress: () => void;
  busy?: boolean;
  /** Permission denied — the button swaps to a gear that opens settings. */
  blocked?: boolean;
  accessibilityLabel?: string;
};

export function NativeLocateButton({ onPress, busy = false, blocked = false, accessibilityLabel = "Use my location" }: NativeLocateButtonProps) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy }}
      hitSlop={8}
      style={[
        styles.button,
        { backgroundColor: colorTokens.surfaceRaised }
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colorTokens.scanCyan} />
      ) : (
        <SymbolView
          name={{ ios: blocked ? "gearshape" : "location.fill", android: blocked ? "settings" : "my_location" }}
          size={22}
          tintColor={colorTokens.scanCyan as string}
          fallback={<View style={styles.fallback} />}
        />
      )}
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
  },
  fallback: { width: 22, height: 22 }
});
