import { StyleSheet, View } from "react-native";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { fontFamilyTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { ActionButton } from "./Controls";

export type NativeEmptyStateProps = {
  title: string;
  description?: string;
  systemImage: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function NativeEmptyState({ title, description, actionLabel, onAction }: NativeEmptyStateProps) {
  const colorTokens = useColorTokens();
  return (
    <View style={styles.container}>
      <Text style={[styles.title, { color: colorTokens.ink }]}>
        {title}
      </Text>
      {description ? (
        <Text style={[styles.description, { color: colorTokens.inkMuted }]}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? <ActionButton label={actionLabel} onPress={onAction} tone="scan" variant="outline" fullWidth={false} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", gap: rhythmTokens.cardGap, paddingVertical: 34, paddingHorizontal: 20 },
  title: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    lineHeight: typeScaleTokens.headline.lineHeight,
    fontWeight: "700",
    textAlign: "center"
  },
  description: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight,
    textAlign: "center"
  }
});
