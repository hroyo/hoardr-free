import { ActivityIndicator, Pressable, View } from "react-native";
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
      {busy ? (
        <ActivityIndicator color={colorTokens.scanCyan} />
      ) : (
        <SymbolView
          name={{ ios: blocked ? "gearshape" : "location.fill", android: blocked ? "settings" : "my_location" }}
          size={22}
          tintColor={colorTokens.scanCyan as string}
          fallback={<View style={{ width: 22, height: 22 }} />}
        />
      )}
    </Pressable>
  );
}
