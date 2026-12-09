import { Host } from "@expo/ui";
import { Button } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, labelStyle, tint } from "@expo/ui/swift-ui/modifiers";
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import type { NativeRemoveButtonProps } from "./native-remove-button";

export function NativeRemoveButton({ onPress, accessibilityLabel: label = "Remove" }: NativeRemoveButtonProps) {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const canUseGlass = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

  return (
    <Host matchContents colorScheme={scheme} seedColor={colorTokens.brandOrange}>
      <Button
        label={label}
        systemImage="xmark"
        onPress={onPress}
        modifiers={[
          buttonStyle(canUseGlass ? "glass" : "bordered"),
          buttonBorderShape("circle"),
          controlSize("large"),
          labelStyle("iconOnly"),
          tint(colorTokens.ink),
          accessibilityLabel(label)
        ]}
      />
    </Host>
  );
}
