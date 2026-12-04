import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import type { Want } from "@hoardr/contracts";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { createWant, fetchMatches, fetchWants, getSessionToken, passMatch, updateWantStatus, type MatchWithContext } from "../lib/api";

function parseCoordinate(value: string, min: number, max: number): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return undefined;
  return parsed;
}

export default function WantsScreen() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radiusKm, setRadiusKm] = useState("");
  const [wants, setWants] = useState<Want[]>([]);
  const [matches, setMatches] = useState<MatchWithContext[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const token = getSessionToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setError(undefined);
    try {
      const [nextWants, nextMatches] = await Promise.all([fetchWants(token), fetchMatches(token)]);
      setWants(nextWants);
      setMatches(nextMatches);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load wants.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    const token = getSessionToken();
    if (!token) {
      router.replace("/sign-in");
      return;
    }
    const parsedLat = parseCoordinate(latitude, -90, 90);
    const parsedLng = parseCoordinate(longitude, -180, 180);
    const parsedRadius = radiusKm.trim() ? Number(radiusKm.trim()) : undefined;
    if ((latitude.trim() || longitude.trim()) && (parsedLat === undefined || parsedLng === undefined)) {
      setError("Location needs both a valid latitude (−90…90) and longitude (−180…180). Decimal degrees only — no device location in this wave.");
      return;
    }
    if (parsedRadius !== undefined && (!Number.isFinite(parsedRadius) || parsedRadius <= 0 || parsedRadius > 500)) {
      setError("Radius must be a positive number of kilometers (up to 500).");
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await createWant(token, {
        query: query.trim(),
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(parsedLat !== undefined && parsedLng !== undefined ? { latitude: parsedLat, longitude: parsedLng } : {}),
        ...(parsedRadius !== undefined ? { radiusKm: parsedRadius } : {})
      });
      setQuery("");
      setCategory("");
      setLatitude("");
      setLongitude("");
      setRadiusKm("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save want.");
    } finally {
      setSaving(false);
    }
  };


  const pass = async (matchId: string) => {
    const token = getSessionToken();
    if (!token) return;
    try {
      await passMatch(token, matchId);
      setMatches((current) => current.filter((entry) => entry.match.id !== matchId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not pass match.");
    }
  };

  const toggleWant = async (want: Want) => {
    const token = getSessionToken();
    if (!token) return;
    try {
      await updateWantStatus(token, want.id, want.status === "PAUSED" ? "ACTIVE" : "PAUSED");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update want.");
    }
  };

  const inputStyle = {
    color: colorTokens.ink,
    backgroundColor: colorTokens.surface,
    borderColor: colorTokens.borderSubtle,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    paddingVertical: 13
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: 16 }}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <View>
          <Text style={{ color: colorTokens.ink, fontSize: 28, fontWeight: "800" }}>Wants & matches</Text>
          <Text style={{ color: colorTokens.inkMuted, marginTop: 6, lineHeight: 22 }}>Tell your agent what to watch for. New and existing listings are matched into this inbox.</Text>
        </View>

        <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 18, gap: 12 }}>
          <Text style={{ color: colorTokens.ink, fontSize: 18, fontWeight: "700" }}>Add a want</Text>
          <TextInput value={query} onChangeText={setQuery} placeholder="e.g. bookshelf, crib, espresso machine" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
          <TextInput value={category} onChangeText={setCategory} placeholder="Category optional — furniture, baby, tools…" placeholderTextColor={colorTokens.inkPlaceholder} style={inputStyle} />
          <Text style={{ color: colorTokens.inkMuted, fontSize: 13, lineHeight: 19 }}>
            Optional location: enter coordinates manually (no device location in this wave). Both latitude and longitude are required together; radius limits how far matches can be.
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput value={latitude} onChangeText={setLatitude} placeholder="Latitude" placeholderTextColor={colorTokens.inkPlaceholder} keyboardType="numbers-and-punctuation" style={{ ...inputStyle, flex: 1 }} />
            <TextInput value={longitude} onChangeText={setLongitude} placeholder="Longitude" placeholderTextColor={colorTokens.inkPlaceholder} keyboardType="numbers-and-punctuation" style={{ ...inputStyle, flex: 1 }} />
            <TextInput value={radiusKm} onChangeText={setRadiusKm} placeholder="Radius km" placeholderTextColor={colorTokens.inkPlaceholder} keyboardType="numbers-and-punctuation" style={{ ...inputStyle, width: 100 }} />
          </View>
          <Pressable disabled={saving || query.trim().length < 2} onPress={() => void submit()} style={{ backgroundColor: colorTokens.freeGreen, opacity: saving || query.trim().length < 2 ? 0.45 : 1, borderRadius: radiusTokens.control, paddingVertical: 13, alignItems: "center" }}>
            {saving ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Save want</Text>}
          </Pressable>
        </View>

        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {!loading && wants.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: colorTokens.inkMuted, fontWeight: "700" }}>Watching for</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {wants.map((want) => (
                <View key={want.id} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Pressable onPress={() => void toggleWant(want)}><Text style={{ color: want.status === "PAUSED" ? colorTokens.inkMuted : colorTokens.scanCyan }}>{want.query}{want.category ? ` · ${want.category}` : ""} · {want.status === "PAUSED" ? "resume" : "pause"}</Text></Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={{ gap: 10 }}>
          <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "800" }}>Matches</Text>
          {!loading && matches.length === 0 ? (
            <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 20, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
              <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700" }}>No matches yet.</Text>
              <Text style={{ color: colorTokens.inkMuted, marginTop: 6 }}>Save a want, then post or wait for a listing that fits it.</Text>
            </View>
          ) : null}
          {matches.map(({ match, want, listing }) => (
            <View key={match.id} style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 8 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ color: colorTokens.ink, fontSize: 19, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
                <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>{Math.round(match.score * 100)}%</Text>
              </View>
              <Text style={{ color: colorTokens.ink, fontSize: 16, lineHeight: 23 }}>{match.worthExplanation}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: colorTokens.scanCyan, fontSize: 12, fontWeight: "700" }}>for “{want.query}”</Text>
                </View>
                <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: colorTokens.scanCyan, fontSize: 12, fontWeight: "700" }}>fit {Math.round(match.score * 100)}%</Text>
                </View>
                {typeof match.distanceMeters === "number" ? (
                  <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Text style={{ color: colorTokens.scanCyan, fontSize: 12, fontWeight: "700" }}>{(match.distanceMeters / 1000).toFixed(1)} km away</Text>
                  </View>
                ) : null}
                {listing.askPriceCents === 0 ? (
                  <View style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Text style={{ color: colorTokens.freeGreen, fontSize: 12, fontWeight: "700" }}>free</Text>
                  </View>
                ) : null}
              </View>
              <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>{[listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ")}</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => router.push({ pathname: "/listing/[id]", params: { id: listing.id } })} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingHorizontal: 16, paddingVertical: 10 }}>
                  <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Open</Text>
                </Pressable>
                <Pressable onPress={() => void pass(match.id)} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 16, paddingVertical: 10 }}>
                  <Text style={{ color: colorTokens.inkMuted, fontWeight: "700" }}>Pass</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
