import { Host } from "@expo/ui";
import { Button } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, labelStyle, tint } from "@expo/ui/swift-ui/modifiers";
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import type { NativeBackButtonProps } from "./native-back-button";

export function NativeBackButton({ onPress }: NativeBackButtonProps) {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const canUseGlass = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

  return (
    <Host matchContents colorScheme={scheme} seedColor={colorTokens.brandOrange}>
      <Button
        label="Back"
        systemImage="chevron.left"
        onPress={onPress}
        modifiers={[
          buttonStyle(canUseGlass ? "glass" : "bordered"),
          buttonBorderShape("circle"),
          controlSize("large"),
          labelStyle("iconOnly"),
          tint(colorTokens.ink),
          accessibilityLabel("Back")
        ]}
      />
    </Host>
  );
}
