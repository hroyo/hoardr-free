import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Host } from "@expo/ui";
import { Button } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, labelStyle, tint } from "@expo/ui/swift-ui/modifiers";
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import type { NativeLocateButtonProps } from "./NativeLocateButton";

export function NativeLocateButton({ onPress, busy = false, blocked = false, accessibilityLabel: label = "Use my location" }: NativeLocateButtonProps) {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const canUseGlass = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

  // SwiftUI's iconOnly Button can't carry a spinner — swap in a matching
  // raised circle while the fix runs.
  if (busy) {
    return (
      <View
        style={[styles.busyCircle, { backgroundColor: colorTokens.surfaceRaised }]}
      >
        <ActivityIndicator color={colorTokens.scanCyan} />
      </View>
    );
  }

  return (
    <Host matchContents colorScheme={scheme} seedColor={colorTokens.brandOrange}>
      <Button
        label={label}
        systemImage={blocked ? "gearshape" : "location.fill"}
        onPress={onPress}
        modifiers={[
          buttonStyle(canUseGlass ? "glass" : "bordered"),
          buttonBorderShape("circle"),
          controlSize("large"),
          labelStyle("iconOnly"),
          tint(colorTokens.scanCyan),
          accessibilityLabel(label)
        ]}
      />
    </Host>
  );
}

const styles = StyleSheet.create({
  busyCircle: {
    width: sizeTokens.touchTarget,
    height: sizeTokens.touchTarget,
    borderRadius: radiusTokens.chip,
    alignItems: "center",
    justifyContent: "center"
  }
});
