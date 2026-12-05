import { Text, View } from "react-native";
import { colorTokens, fontFamilyTokens, typeScaleTokens } from "@hoardr/brand";
import { ActionButton } from "./controls";

export type NativeEmptyStateProps = {
  title: string;
  description?: string;
  systemImage: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function NativeEmptyState({ title, description, actionLabel, onAction }: NativeEmptyStateProps) {
  return (
    <View style={{ alignItems: "center", gap: 12, paddingVertical: 34, paddingHorizontal: 20 }}>
      <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", textAlign: "center" }}>
        {title}
      </Text>
      {description ? (
        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight, textAlign: "center" }}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? <ActionButton label={actionLabel} onPress={onAction} tone="scan" variant="outline" fullWidth={false} /> : null}
    </View>
  );
}
