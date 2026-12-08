import { Host } from "@expo/ui";
import { FilledTonalIconButton, Icon } from "@expo/ui/jetpack-compose";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import type { NativeBackButtonProps } from "./native-back-button";

export function NativeBackButton({ onPress }: NativeBackButtonProps) {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();

  return (
    <Host matchContents colorScheme={scheme} seedColor={colorTokens.brandOrange}>
      <FilledTonalIconButton
        onClick={onPress}
        colors={{ containerColor: colorTokens.surfaceRaised, contentColor: colorTokens.ink }}
      >
        <Icon source={require("../../assets/icons/arrow-back.xml")} size={24} contentDescription="Back" />
      </FilledTonalIconButton>
    </Host>
  );
}
