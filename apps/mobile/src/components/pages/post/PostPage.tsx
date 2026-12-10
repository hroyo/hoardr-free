import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useColorTokens } from "@hoardr/ui";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { createListing, uploadListingPhoto } from "@/lib/api";
import { actionHaptics, errorHaptics } from "@/lib/haptics";
import { DeviceLocationError, openDeviceLocationSettings, readApproximateArea } from "@/lib/device-location";
import { PostForm, type PostPhoto } from "@/components/post/PostForm";

function parseCoordinate(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

async function toPostPhoto(uri: string): Promise<PostPhoto | undefined> {
  const manipulated = await manipulateAsync(uri, [{ resize: { width: 1280 } }], {
    compress: 0.72,
    format: SaveFormat.JPEG,
    base64: true
  });
  return manipulated.base64 ? { uri: manipulated.uri, base64: manipulated.base64 } : undefined;
}

export default function PostPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [photos, setPhotos] = useState<PostPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationBlocked, setLocationBlocked] = useState(false);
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
        const photo = await toPostPhoto(asset.uri);
        if (photo) prepared.push(photo);
      }
      setPhotos(prepared.slice(0, 4));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not prepare photos.");
    }
  };

  const takePhoto = async () => {
    setError(undefined);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError("Camera permission is required to photograph a find.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ quality: 0.8, base64: false });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const photo = await toPostPhoto(asset.uri);
      if (photo) setPhotos((current) => [...current, photo].slice(0, 4));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not capture the photo.");
    }
  };

  const useMyArea = async () => {
    setLocating(true);
    setError(undefined);
    setLocationBlocked(false);
    try {
      const area = await readApproximateArea();
      setLatitude(String(area.latitude));
      setLongitude(String(area.longitude));
      if (area.label && !neighborhood.trim()) setNeighborhood(area.label);
    } catch (cause) {
      if (cause instanceof DeviceLocationError) {
        setLocationBlocked(cause.code === "blocked");
        setError(cause.message);
      } else {
        setError(cause instanceof Error ? cause.message : "Couldn't read your area.");
      }
    } finally {
      setLocating(false);
    }
  };

  const submit = async () => {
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
      actionHaptics.success();
      router.replace({ pathname: "/listing/[id]", params: { id: listing.id } });
    } catch (cause) {
      errorHaptics.failed();
      setError(cause instanceof Error ? cause.message : "Could not post listing.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.flex}>
      <PostForm
        title={title}
        description={description}
        category={category}
        neighborhood={neighborhood}
        latitude={latitude}
        longitude={longitude}
        photos={photos}
        busy={busy}
        locating={locating}
        locationBlocked={locationBlocked}
        {...(error !== undefined ? { error } : {})}
        onTitleChange={setTitle}
        onDescriptionChange={setDescription}
        onCategoryChange={setCategory}
        onNeighborhoodChange={setNeighborhood}
        onLatitudeChange={setLatitude}
        onLongitudeChange={setLongitude}
        onPickPhotos={() => void pickPhotos()}
        onTakePhoto={() => void takePhoto()}
        onUseArea={() => void useMyArea()}
        onOpenSettings={() => void openDeviceLocationSettings()}
        onSubmit={() => void submit()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }
});
