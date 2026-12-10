import { Image, ScrollView, StyleSheet } from "react-native";
import { radiusTokens, rhythmTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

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
  locating: boolean;
  locationBlocked: boolean;
  error?: string;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onNeighborhoodChange: (value: string) => void;
  onLatitudeChange: (value: string) => void;
  onLongitudeChange: (value: string) => void;
  onPickPhotos: () => void;
  onTakePhoto: () => void;
  onUseArea: () => void;
  onOpenSettings: () => void;
  onSubmit: () => void;
};

export function PostPhotoStrip({ photos }: { photos: PostPhoto[] }) {
  const colorTokens = useColorTokens();
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} style={styles.stripView}>
      {photos.map((photo, index) => (
        <Image key={`${photo.uri}-${index}`} source={{ uri: photo.uri }} accessibilityLabel={`Selected photo ${index + 1}`} style={[styles.photo, { backgroundColor: colorTokens.surfaceRaised }]} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { gap: rhythmTokens.rowGap },
  stripView: { height: 96 },
  photo: { width: 96, height: 96, borderRadius: radiusTokens.control }
});
