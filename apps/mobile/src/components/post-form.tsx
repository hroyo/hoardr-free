import { ScrollView, Text, View } from "react-native";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "./controls";
import { PostPhotoStrip, type PostFormProps } from "./post-form-shared";

export type { PostPhoto, PostFormProps } from "./post-form-shared";
export { PostPhotoStrip } from "./post-form-shared";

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
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 680, width: "100%", alignSelf: "center" }}>
      <KeeperCard tone="surface" padding={5}>
        <View style={{ gap: 14 }}>
          <View style={{ gap: 4 }}>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
              Keep it factual. Add up to four honest photos; metadata is stripped and lightweight variants are generated automatically.
            </Text>
          </View>
          <FormField label="Title" value={title} onChangeText={onTitleChange} placeholder="Solid wood crib" />
          <FormField label="Description" value={description} onChangeText={onDescriptionChange} placeholder="Condition, flaws, pickup notes" multiline numberOfLines={5} style={{ minHeight: 120, textAlignVertical: "top" }} />
          <FormField label="Category" value={category} onChangeText={onCategoryChange} placeholder="furniture, baby, tools…" />
          <FormField label="Neighborhood" value={neighborhood} onChangeText={onNeighborhoodChange} placeholder="Hayes Valley" />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}><FormField label="Latitude" value={latitude} onChangeText={onLatitudeChange} placeholder="37.77" keyboardType="numbers-and-punctuation" /></View>
            <View style={{ flex: 1 }}><FormField label="Longitude" value={longitude} onChangeText={onLongitudeChange} placeholder="-122.41" keyboardType="numbers-and-punctuation" /></View>
          </View>
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
            Optional coordinates improve radius matching. Approximate is fine — never your exact address. Both are required together.
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <ActionButton label="Use my area" onPress={onUseArea} disabled={busy} busy={locating} tone="scan" variant="outline" fullWidth={false} accessibilityHint="Fills approximate coordinates from your device — never your exact address" />
            {locationBlocked ? <ActionButton label="Open settings" onPress={onOpenSettings} disabled={busy} tone="muted" variant="plain" fullWidth={false} /> : null}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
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
