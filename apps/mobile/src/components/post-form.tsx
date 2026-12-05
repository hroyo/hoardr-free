import { Image, ScrollView, Text, View } from "react-native";
import { colorTokens, fontFamilyTokens, radiusTokens } from "@hoardr/brand";
import { KeeperCard } from "@hoardr/ui";
import { ActionButton, ErrorText, FormField } from "./controls";

export type PostPhoto = { uri: string; base64: string };

export type PostFormProps = {
  title: string;
  description: string;
  category: string;
  neighborhood: string;
  latitude: string;
  longitude: string;
  photos: PostPhoto[];
  busy: boolean;
  error?: string;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onNeighborhoodChange: (value: string) => void;
  onLatitudeChange: (value: string) => void;
  onLongitudeChange: (value: string) => void;
  onPickPhotos: () => void;
  onSubmit: () => void;
};

export function PostPhotoStrip({ photos }: { photos: PostPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ height: 96 }}>
      {photos.map((photo, index) => (
        <Image key={`${photo.uri}-${index}`} source={{ uri: photo.uri }} accessibilityLabel={`Selected photo ${index + 1}`} style={{ width: 96, height: 96, borderRadius: radiusTokens.control, backgroundColor: colorTokens.surfaceRaised }} />
      ))}
    </ScrollView>
  );
}

export function PostForm({
  title,
  description,
  category,
  neighborhood,
  latitude,
  longitude,
  photos,
  busy,
  error,
  onTitleChange,
  onDescriptionChange,
  onCategoryChange,
  onNeighborhoodChange,
  onLatitudeChange,
  onLongitudeChange,
  onPickPhotos,
  onSubmit
}: PostFormProps) {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 680, width: "100%", alignSelf: "center" }}>
      <KeeperCard tone="surface" padding={5}>
        <View style={{ gap: 14 }}>
          <View style={{ gap: 4 }}>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: 15, lineHeight: 22 }}>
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
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: 13, lineHeight: 19 }}>
            Optional coordinates improve radius matching. Approximate is fine — never your exact address. Both are required together.
          </Text>
          <ActionButton label={photos.length > 0 ? `Replace photos (${photos.length}/4)` : "Add photos"} onPress={onPickPhotos} tone="scan" variant="outline" />
          <PostPhotoStrip photos={photos} />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <ActionButton label="Post listing" onPress={onSubmit} disabled={busy || title.trim().length === 0} busy={busy} tone="free" />
        </View>
      </KeeperCard>
    </ScrollView>
  );
}
