import { useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { createListing, getSessionToken, uploadListingPhoto } from "../lib/api";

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
  const [photos, setPhotos] = useState<Array<{ uri: string; base64: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const inputStyle = {
    color: colorTokens.ink,
    backgroundColor: colorTokens.surface,
    borderColor: colorTokens.borderSubtle,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    paddingVertical: 13
  } as const;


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
      const prepared: Array<{ uri: string; base64: string }> = [];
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
        const uploaded = await uploadListingPhoto(token, { base64: photo.base64, contentType: "image/jpeg", position });
        photoIds.push(uploaded.id);
      }
      const listing = await createListing(token, {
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
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 680, width: "100%", alignSelf: "center", gap: 14 }}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <Text style={{ color: colorTokens.ink, fontSize: 28, fontWeight: "800" }}>Post a free find</Text>
        <Text style={{ color: colorTokens.inkMuted, lineHeight: 22 }}>Keep it factual. Add up to four honest photos; metadata is stripped and lightweight variants are generated automatically.</Text>
        <TextInput value={title} onChangeText={setTitle} placeholder="Title — e.g. Solid wood crib" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        <TextInput value={description} onChangeText={setDescription} placeholder="Description, condition, pickup notes" placeholderTextColor={colorTokens.inkPlaceholder} multiline numberOfLines={5} style={{ ...inputStyle, minHeight: 120, textAlignVertical: "top" }} />
        <TextInput value={category} onChangeText={setCategory} placeholder="Category — furniture, baby, tools…" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        <TextInput value={neighborhood} onChangeText={setNeighborhood} placeholder="Neighborhood" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        <Text style={{ color: colorTokens.inkMuted, fontSize: 13, lineHeight: 19 }}>
          Optional coordinates improve radius matching — approximate is fine, never your exact address. Both are required together.
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <TextInput value={latitude} onChangeText={setLatitude} placeholder="Latitude" placeholderTextColor={colorTokens.inkPlaceholder} keyboardType="numbers-and-punctuation" style={{ ...inputStyle, flex: 1 }} />
          <TextInput value={longitude} onChangeText={setLongitude} placeholder="Longitude" placeholderTextColor={colorTokens.inkPlaceholder} keyboardType="numbers-and-punctuation" style={{ ...inputStyle, flex: 1 }} />
        </View>
        <Pressable onPress={() => void pickPhotos()} style={{ borderColor: colorTokens.scanCyan, borderWidth: 1, borderRadius: radiusTokens.control, paddingVertical: 13, alignItems: "center" }}>
          <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>{photos.length > 0 ? `Replace photos (${photos.length}/4)` : "Add photos"}</Text>
        </Pressable>
        {photos.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {photos.map((photo, index) => (
              <Image key={`${photo.uri}-${index}`} source={{ uri: photo.uri }} style={{ width: 96, height: 96, borderRadius: radiusTokens.control, backgroundColor: colorTokens.surfaceRaised }} />
            ))}
          </ScrollView>
        ) : null}
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        <Pressable disabled={busy || title.trim().length === 0} onPress={() => void submit()} style={{ backgroundColor: colorTokens.freeGreen, opacity: busy || title.trim().length === 0 ? 0.45 : 1, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
          {busy ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>Post listing</Text>}
        </Pressable>
      </ScrollView>
    </View>
  );
}
