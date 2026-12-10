import { StyleSheet } from "react-native";
import { Host } from "@expo/ui";
import { Button, ContentUnavailableView } from "@expo/ui/swift-ui";
import { buttonStyle, controlSize, tint } from "@expo/ui/swift-ui/modifiers";
import { useColorTokens } from "@hoardr/ui";
import type { NativeEmptyStateProps } from "./NativeEmptyState";

type SwiftSymbol = NonNullable<Parameters<typeof ContentUnavailableView>[0]["systemImage"]>;

export function NativeEmptyState({ title, description, systemImage, actionLabel, onAction }: NativeEmptyStateProps) {
  const colorTokens = useColorTokens();
  return (
    <Host matchContents colorScheme="dark" seedColor={colorTokens.freeGreen} style={styles.host}>
      <ContentUnavailableView
        title={title}
        description={description}
        systemImage={systemImage as SwiftSymbol}
        actions={actionLabel && onAction ? (
          <Button
            label={actionLabel}
            onPress={onAction}
            modifiers={[buttonStyle("bordered"), controlSize("large"), tint(colorTokens.scanCyan)]}
          />
        ) : undefined}
      />
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { minHeight: 190 }
});
