import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens, shadowInkToken } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { browseListings, photoUrl, type BrowseFilters, type ListingWithPhotos } from "@/lib/api";
import { readApproximateArea } from "@/lib/device-location";
import { externalSourceLabel } from "@/lib/listing-source";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

const categoryChips = [
  { key: "furniture", label: "Furniture" },
  { key: "home_goods", label: "Home" },
  { key: "baby_kids", label: "Baby" },
  { key: "electronics", label: "Electronics" },
  { key: "outdoor", label: "Outdoor" },
  { key: "appliance", label: "Appliances" },
  { key: "materials", label: "Materials" }
] as const;

const distanceChips = [
  { km: 5, label: "< 5 km" },
  { km: 15, label: "< 15 km" }
] as const;

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label} filter`}
      onPress={onPress}
      style={{
        borderRadius: radiusTokens.chip,
        paddingHorizontal: 12,
        minHeight: 34,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: active ? colorTokens.brandOrange : colorTokens.borderSubtle,
        backgroundColor: active ? colorTokens.surfaceRaised : "transparent"
      }}
    >
      <Text style={{ color: active ? colorTokens.ink : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: active ? "800" : "600", fontSize: typeScaleTokens.caption.size }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Tab 1 — Finds. Human-led browsing over judge-verified keepers: lens toggle,
 * catalog-spine filter chips, distance filters against the device area, and
 * the docked Scout bar for agent search + snap-to-give. The feed only ever
 * shows keepers — the sift happens server-side in browseLocalInventory. */
export default function FindsScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const [listings, setListings] = useState<ListingWithPhotos[]>([]);
  const [lens, setLens] = useState<"for_you" | "fresh">("fresh");
  const [categoryGroup, setCategoryGroup] = useState<string>();
  const [fitsCar, setFitsCar] = useState(false);
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>();
  const [area, setArea] = useState<{ latitude: number; longitude: number }>();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  // Device area powers the distance chips; denied access silently degrades
  // the chips to no-ops rather than blocking the feed.
  useEffect(() => {
    readApproximateArea()
      .then((deviceArea) => {
        if (typeof deviceArea.latitude === "number" && typeof deviceArea.longitude === "number") {
          setArea({ latitude: deviceArea.latitude, longitude: deviceArea.longitude });
        }
      })
      .catch(() => undefined);
  }, []);

  const filters = useMemo<BrowseFilters>(() => ({
    lens,
    ...(categoryGroup ? { categoryGroup } : {}),
    ...(fitsCar ? { maxSizeClass: "car_fit" } : {}),
    ...(maxDistanceKm !== undefined && area ? { maxDistanceKm, ...area } : {})
  }), [lens, categoryGroup, fitsCar, maxDistanceKm, area]);

  const load = useCallback(async (search?: string) => {
    setError(undefined);
    try {
      // Free-text search stays on the raw endpoint; the faceted browse path is
      // the keeper-only read model. Chips + lens always win over the text box.
      const next = search
        ? await browseListings({ lens })
        : await browseListings(filters);
      setListings(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load finds.");
    } finally {
      setLoading(false);
    }
  }, [filters, lens]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const refresh = () => {
    setLoading(true);
    void load(query || undefined);
  };

  const openScout = () => router.push({ pathname: "/scout", params: { kind: "general" } });
  const openGive = () => router.push("/give");

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <Stack.SearchBar
        placement="automatic"
        placeholder="Search free finds"
        onChangeText={(event) => setQuery(event.nativeEvent.text)}
        onSearchButtonPress={refresh}
        onCancelButtonPress={() => {
          setQuery("");
          setLoading(true);
          void load();
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={openGive}>+ Give</Stack.Toolbar.Button>
      </Stack.Toolbar>

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 96, gap: 14, maxWidth: 760, width: "100%", alignSelf: "center" }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
      >
        <View style={{ flexDirection: "row", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, padding: 3 }}>
          {(["fresh", "for_you"] as const).map((key) => {
            const active = lens === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={key === "fresh" ? "Fresh lens" : "For you lens"}
                onPress={() => setLens(key)}
                style={{ flex: 1, minHeight: 34, borderRadius: radiusTokens.control, alignItems: "center", justifyContent: "center", backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }}
              >
                <Text style={{ color: active ? colorTokens.ink : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: active ? "800" : "600", fontSize: typeScaleTokens.label.size }}>
                  {key === "fresh" ? "Fresh" : "For you"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 20 }}>
          <FilterChip label="All" active={!categoryGroup} onPress={() => setCategoryGroup(undefined)} />
          {categoryChips.map((chip) => (
            <FilterChip key={chip.key} label={chip.label} active={categoryGroup === chip.key} onPress={() => setCategoryGroup(categoryGroup === chip.key ? undefined : chip.key)} />
          ))}
          <FilterChip label="Fits my car" active={fitsCar} onPress={() => setFitsCar(!fitsCar)} />
          {distanceChips.map((chip) => (
            <FilterChip
              key={chip.km}
              label={chip.label}
              active={maxDistanceKm === chip.km}
              onPress={() => setMaxDistanceKm(maxDistanceKm === chip.km ? undefined : chip.km)}
            />
          ))}
        </ScrollView>

        <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontVariant: ["tabular-nums"] }}>
          {loading ? "scanning the pile…" : `${listings.length} verified keeper${listings.length === 1 ? "" : "s"} · junk already filtered`}
        </Text>

        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {!loading && listings.length === 0 ? (
          <NativeEmptyState
            title="No keepers under these filters."
            description="Loosen a chip, widen the distance, or ask Scout to watch for it instead."
            systemImage="magnifyingglass"
            actionLabel="Ask Scout"
            onAction={openScout}
          />
        ) : null}

        {listings.map((listing) => {
          const meta = [externalSourceLabel(listing), listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ");
          const firstPhoto = photoUrl(listing.photos?.[0], "card");
          return (
            <Pressable
              key={listing.id}
              accessibilityRole="button"
              accessibilityLabel={`${listing.title}, free. ${meta}`}
              accessibilityHint="Opens the listing details"
              onPress={() => router.push({ pathname: "/listing/[id]", params: { id: listing.id } })}
              style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
            >
              <KeeperCard tone="surface" padding={4}>
                <View style={{ gap: 10 }}>
                  {firstPhoto ? (
                    <Image
                      source={{ uri: firstPhoto }}
                      accessibilityLabel={`Photo of ${listing.title}`}
                      style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radiusTokens.control, backgroundColor: listing.photos?.[0]?.dominantHex ?? colorTokens.surfaceRaised }}
                      resizeMode="cover"
                    />
                  ) : null}
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                    <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
                    <Chip label="free" tone="free" />
                  </View>
                  {listing.description ? (
                    <Text numberOfLines={2} style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
                      {listing.description}
                    </Text>
                  ) : null}
                  <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                    {meta}
                  </Text>
                </View>
              </KeeperCard>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Docked Scout bar — agent search and snap-to-give live one tap away
          from browsing, without turning the feed into a chat window. */}
      <View style={{ position: "absolute", left: 16, right: 16, bottom: 24, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderStrong, borderWidth: 1, borderRadius: radiusTokens.chip, paddingLeft: 8, paddingRight: 16, minHeight: 52, shadowColor: shadowInkToken, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
        <Pressable
          onPress={openGive}
          accessibilityRole="button"
          accessibilityLabel="Snap photos to give something away"
          style={{ width: 44, height: 44, borderRadius: radiusTokens.chip, alignItems: "center", justifyContent: "center", backgroundColor: colorTokens.surface }}
        >
          <Text style={{ fontSize: typeScaleTokens.headline.size }}>📷</Text>
        </Pressable>
        <Pressable onPress={openScout} accessibilityRole="button" accessibilityLabel="Ask Scout" style={{ flex: 1, minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size }}>
            Ask Hoardr or snap to give…
          </Text>
        </Pressable>
        <Pressable onPress={openScout} accessibilityRole="button" accessibilityLabel="Open Scout">
          <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.headline.size, fontWeight: "800" }}>↑</Text>
        </Pressable>
      </View>
    </View>
  );
}
