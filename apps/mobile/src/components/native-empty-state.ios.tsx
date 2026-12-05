import { Host } from "@expo/ui";
import { Button, ContentUnavailableView } from "@expo/ui/swift-ui";
import { buttonStyle, controlSize, tint } from "@expo/ui/swift-ui/modifiers";
import { colorTokens } from "@hoardr/brand";
import type { NativeEmptyStateProps } from "./native-empty-state";

type SwiftSymbol = NonNullable<Parameters<typeof ContentUnavailableView>[0]["systemImage"]>;

export function NativeEmptyState({ title, description, systemImage, actionLabel, onAction }: NativeEmptyStateProps) {
  return (
    <Host matchContents colorScheme="dark" seedColor={colorTokens.freeGreen} style={{ minHeight: 190 }}>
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
