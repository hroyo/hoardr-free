import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens } from "@hoardr/brand";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { createListing, getSessionToken, uploadListingPhoto } from "@/lib/api";
import { PostForm, type PostPhoto } from "@/components/post-form";

function parseCoordinate(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

export default function PostListingScreen() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [photos, setPhotos] = useState<PostPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const pickPhotos = async () => {
    setError(undefined);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Photo library permission is required to attach photos.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 4,
        quality: 0.8,
        base64: false
      });
      if (result.canceled) return;
      const prepared: PostPhoto[] = [];
      for (const asset of result.assets.slice(0, 4)) {
        const manipulated = await manipulateAsync(asset.uri, [{ resize: { width: 1280 } }], {
          compress: 0.72,
          format: SaveFormat.JPEG,
          base64: true
        });
        if (manipulated.base64) prepared.push({ uri: manipulated.uri, base64: manipulated.base64 });
      }
      setPhotos(prepared.slice(0, 4));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not prepare photos.");
    }
  };

  const submit = async () => {
    const token = getSessionToken();
    if (!token) {
      router.replace("/sign-in");
      return;
    }
    const parsedLat = parseCoordinate(latitude, -90, 90);
    const parsedLng = parseCoordinate(longitude, -180, 180);
    if ((latitude.trim() || longitude.trim()) && (parsedLat === undefined || parsedLng === undefined)) {
      setError("Location needs both a valid latitude (−90…90) and longitude (−180…180). Decimal degrees only — approximate is fine, never your exact address.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const photoIds: string[] = [];
      for (const [position, photo] of photos.entries()) {
        const uploaded = await uploadListingPhoto({ base64: photo.base64, contentType: "image/jpeg", position });
        photoIds.push(uploaded.id);
      }
      const listing = await createListing({
        title: title.trim(),
        description: description.trim(),
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(neighborhood.trim() ? { neighborhood: neighborhood.trim() } : {}),
        ...(parsedLat !== undefined && parsedLng !== undefined ? { latitude: parsedLat, longitude: parsedLng } : {}),
        ...(photoIds.length > 0 ? { photoIds } : {})
      });
      router.replace({ pathname: "/listing/[id]", params: { id: listing.id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not post listing.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <PostForm
        title={title}
        description={description}
        category={category}
        neighborhood={neighborhood}
        latitude={latitude}
        longitude={longitude}
        photos={photos}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
        onTitleChange={setTitle}
        onDescriptionChange={setDescription}
        onCategoryChange={setCategory}
        onNeighborhoodChange={setNeighborhood}
        onLatitudeChange={setLatitude}
        onLongitudeChange={setLongitude}
        onPickPhotos={() => void pickPhotos()}
        onSubmit={() => void submit()}
      />
    </View>
  );
}
