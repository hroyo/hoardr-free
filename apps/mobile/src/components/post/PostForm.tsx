import { ScrollView, StyleSheet, View } from "react-native";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { fontFamilyTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard, useColorTokens } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "../ui/Controls";
import { PostPhotoStrip, type PostFormProps } from "./PostFormShared";

export type { PostPhoto, PostFormProps } from "./PostFormShared";
export { PostPhotoStrip } from "./PostFormShared";

export function PostForm({
  title,
  description,
  category,
  neighborhood,
  latitude,
  longitude,
  photos,
  busy,
  locating,
  locationBlocked,
  error,
  onTitleChange,
  onDescriptionChange,
  onCategoryChange,
  onNeighborhoodChange,
  onLatitudeChange,
  onLongitudeChange,
  onPickPhotos,
  onTakePhoto,
  onUseArea,
  onOpenSettings,
  onSubmit
}: PostFormProps) {
  const colorTokens = useColorTokens();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scrollContent}>
      <KeeperCard tone="surface" padding={5}>
        <View style={styles.formStack}>
          <View style={styles.blurbStack}>
            <Text style={[styles.helper, { color: colorTokens.inkMuted }]}>
              Keep it factual. Add up to four honest photos; metadata is stripped and lightweight variants are generated automatically.
            </Text>
          </View>
          <FormField label="Title" value={title} onChangeText={onTitleChange} placeholder="Solid wood crib" />
          <FormField label="Description" value={description} onChangeText={onDescriptionChange} placeholder="Condition, flaws, pickup notes" multiline numberOfLines={5} style={{ minHeight: 120, textAlignVertical: "top" }} />
          <FormField label="Category" value={category} onChangeText={onCategoryChange} placeholder="furniture, baby, tools…" />
          <FormField label="Neighborhood" value={neighborhood} onChangeText={onNeighborhoodChange} placeholder="Hayes Valley" />
          <View style={styles.coordsRow}>
            <View style={styles.flex}><FormField label="Latitude" value={latitude} onChangeText={onLatitudeChange} placeholder="37.77" keyboardType="numbers-and-punctuation" /></View>
            <View style={styles.flex}><FormField label="Longitude" value={longitude} onChangeText={onLongitudeChange} placeholder="-122.41" keyboardType="numbers-and-punctuation" /></View>
          </View>
          <Text style={[styles.helper, { color: colorTokens.inkMuted }]}>
            Optional coordinates improve radius matching. Approximate is fine — never your exact address. Both are required together.
          </Text>
          <View style={styles.buttonRow}>
            <ActionButton label="Use my area" onPress={onUseArea} disabled={busy} busy={locating} tone="scan" variant="outline" fullWidth={false} accessibilityHint="Fills approximate coordinates from your device — never your exact address" />
            {locationBlocked ? <ActionButton label="Open settings" onPress={onOpenSettings} disabled={busy} tone="muted" variant="plain" fullWidth={false} /> : null}
          </View>
          <View style={styles.buttonRow}>
            <ActionButton label={photos.length > 0 ? `Photos (${photos.length}/4)` : "Add photos"} onPress={onPickPhotos} disabled={busy || photos.length >= 4} tone="scan" variant="outline" />
            <ActionButton label="Take photo" onPress={onTakePhoto} disabled={busy || photos.length >= 4} tone="scan" variant="outline" accessibilityHint="Opens the camera to photograph the find" />
          </View>
          <PostPhotoStrip photos={photos} />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <ActionButton label="Post listing" onPress={onSubmit} disabled={busy || title.trim().length === 0} busy={busy} tone="free" />
        </View>
      </KeeperCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: { padding: 20, paddingTop: 12, maxWidth: 680, width: "100%", alignSelf: "center" },
  formStack: { gap: rhythmTokens.itemGap },
  blurbStack: { gap: rhythmTokens.titleToBody },
  helper: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  coordsRow: { flexDirection: "row", gap: rhythmTokens.rowGap },
  flex: { flex: 1 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap }
});
