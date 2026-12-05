import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { Want } from "@hoardr/contracts";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard } from "@hoardr/ui";
import { createWant, fetchMatches, fetchWants, getSessionToken, passMatch, updateWantStatus, type MatchWithContext } from "@/lib/api";
import { ActionButton, ErrorText, FormField } from "@/components/controls";
import { readCache, writeCache } from "@/lib/app-cache";
import { NativeEmptyState } from "@/components/native-empty-state";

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
  const [wants, setWants] = useState<Want[]>(() => readCache("wants") ?? []);
  const [matches, setMatches] = useState<MatchWithContext[]>(() => readCache("matches") ?? []);
  const [loading, setLoading] = useState(() => readCache("wants") === undefined);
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
      const [nextWants, nextMatches] = await Promise.all([fetchWants(), fetchMatches()]);
      setWants(nextWants);
      setMatches(nextMatches);
      writeCache("wants", nextWants);
      writeCache("matches", nextMatches);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load wants.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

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
      await createWant({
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
      await passMatch(matchId);
      setMatches((current) => current.filter((entry) => entry.match.id !== matchId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not pass match.");
    }
  };

  const toggleWant = async (want: Want) => {
    const token = getSessionToken();
    if (!token) return;
    try {
      await updateWantStatus(want.id, want.status === "PAUSED" ? "ACTIVE" : "PAUSED");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update want.");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: 16 }}>
        <KeeperCard tone="surface" accent="scan" padding={4}>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, fontWeight: "700" }}>Add a want</Text>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                Tell your agent what to watch for. Specific objects beat broad categories.
              </Text>
            </View>
            <FormField label="Want" value={query} onChangeText={setQuery} placeholder="bookshelf, crib, espresso machine" />
            <FormField label="Category optional" value={category} onChangeText={setCategory} placeholder="furniture, baby, tools…" />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><FormField label="Latitude" value={latitude} onChangeText={setLatitude} placeholder="37.77" keyboardType="numbers-and-punctuation" /></View>
              <View style={{ flex: 1 }}><FormField label="Longitude" value={longitude} onChangeText={setLongitude} placeholder="-122.41" keyboardType="numbers-and-punctuation" /></View>
              <View style={{ width: 104 }}><FormField label="Radius km" value={radiusKm} onChangeText={setRadiusKm} placeholder="10" keyboardType="numbers-and-punctuation" /></View>
            </View>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
              Coordinates are manual and approximate is fine. Both are required together; never use your exact address.
            </Text>
            <ActionButton label="Save want" onPress={() => void submit()} disabled={saving || query.trim().length < 2} busy={saving} tone="free" />
          </View>
        </KeeperCard>

        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {!loading && wants.length > 0 ? (
          <View style={{ gap: 9 }}>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, textTransform: "uppercase", letterSpacing: 1 }}>Watching for</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {wants.map((want) => (
                <Pressable
                  key={want.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${want.query}, ${want.status}. Activate to ${want.status === "PAUSED" ? "resume" : "pause"}.`}
                  onPress={() => void toggleWant(want)}
                  style={{ borderColor: want.status === "PAUSED" ? colorTokens.borderSubtle : colorTokens.scanCyan, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 8 }}
                >
                  <Text style={{ color: want.status === "PAUSED" ? colorTokens.inkMuted : colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700" }}>
                    {want.query}{want.category ? ` · ${want.category}` : ""} · {want.status === "PAUSED" ? "resume" : "pause"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        <View style={{ gap: 10 }}>
          <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, fontWeight: "700" }}>Matches</Text>
          {!loading && matches.length === 0 ? (
            <NativeEmptyState
              title="No matches yet."
              description="Save a want, then Hoardr only surfaces listings with a reason they are worth your time."
              systemImage="target"
            />
          ) : null}
          {matches.map(({ match, want, listing }) => (
            <KeeperCard key={match.id} tone="surface" accent="free" padding={4}>
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 20, lineHeight: 25, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
                  <Chip label={`${Math.round(match.score * 100)}% fit`} tone="free" />
                </View>
                <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 16, lineHeight: 23 }}>{match.worthExplanation}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <Chip label={`for “${want.query}”`} tone="scan" />
                  {typeof match.distanceMeters === "number" ? <Chip label={`${(match.distanceMeters / 1000).toFixed(1)} km away`} tone="scan" /> : null}
                  {listing.askPriceCents === 0 ? <Chip label="free" tone="free" /> : null}
                </View>
                <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                  {[listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ")}
                </Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <ActionButton label="Open" onPress={() => router.push({ pathname: "/listing/[id]", params: { id: listing.id } })} tone="free" fullWidth={false} />
                  <ActionButton label="Pass" onPress={() => void pass(match.id)} tone="muted" variant="outline" fullWidth={false} accessibilityHint="Teaches the judge not to surface similar matches" />
                </View>
              </View>
            </KeeperCard>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
