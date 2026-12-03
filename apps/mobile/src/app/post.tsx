import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { createListing, getSessionToken } from "../lib/api";

export default function PostListingScreen() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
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

  const submit = async () => {
    const token = getSessionToken();
    if (!token) {
      router.replace("/sign-in");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const listing = await createListing(token, {
        title: title.trim(),
        description: description.trim(),
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(neighborhood.trim() ? { neighborhood: neighborhood.trim() } : {})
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
        <Text style={{ color: colorTokens.inkMuted, lineHeight: 22 }}>Keep it factual. Photos and richer pickup details come next.</Text>
        <TextInput value={title} onChangeText={setTitle} placeholder="Title — e.g. Solid wood crib" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        <TextInput value={description} onChangeText={setDescription} placeholder="Description, condition, pickup notes" placeholderTextColor={colorTokens.inkPlaceholder} multiline numberOfLines={5} style={{ ...inputStyle, minHeight: 120, textAlignVertical: "top" }} />
        <TextInput value={category} onChangeText={setCategory} placeholder="Category — furniture, baby, tools…" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        <TextInput value={neighborhood} onChangeText={setNeighborhood} placeholder="Neighborhood" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        <Pressable disabled={busy || title.trim().length === 0} onPress={() => void submit()} style={{ backgroundColor: colorTokens.freeGreen, opacity: busy || title.trim().length === 0 ? 0.45 : 1, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
          {busy ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>Post listing</Text>}
        </Pressable>
      </ScrollView>
    </View>
  );
}
