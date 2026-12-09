import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Image, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { observe } from "@legendapp/state";
import { Show, useValue } from "@legendapp/state/react";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { Link, Stack, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens, shadowInkToken } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { claimListing, photoUrl, type ListingWithPhotos } from "@/lib/api";
import { readApproximateArea } from "@/lib/device-location";
import { useAuthSession } from "@/lib/auth-session";
import { externalListingMetadata, externalSourceLabel } from "@/lib/listing-source";
import { findsFeed$, refreshFinds, applyPendingFinds } from "@/lib/finds-feed";
import { shareListing } from "@/lib/share-listing";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";
import { ShareListingButton } from "@/components/share-listing-button";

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

/** Pinned feed chrome — the lens tabs and filter chips sit under the nav bar
 * like X's For you / Following rail instead of scrolling away. useValue per
 * atom keeps chip taps re-rendering this block alone, never the screen. */
function FeedChrome() {
  const colorTokens = useColorTokens();
  const lens = useValue(findsFeed$.lens);
  const categoryGroup = useValue(findsFeed$.categoryGroup);
  const fitsCar = useValue(findsFeed$.fitsCar);
  const maxDistanceKm = useValue(findsFeed$.maxDistanceKm);
  const isLoading = useValue(findsFeed$.loading);
  const error = useValue(findsFeed$.error);
  const count = useValue(findsFeed$.listings).length;
  return (
    <View style={{ gap: 14, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, maxWidth: 760, width: "100%", alignSelf: "center" }}>
      <View style={{ flexDirection: "row", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, padding: 3 }}>
        {(["fresh", "for_you"] as const).map((key) => {
          const active = lens === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={key === "fresh" ? "Fresh lens" : "For you lens"}
              onPress={() => findsFeed$.lens.set(key)}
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
        <FilterChip label="All" active={!categoryGroup} onPress={() => findsFeed$.categoryGroup.set(undefined)} />
        {categoryChips.map((chip) => (
          <FilterChip key={chip.key} label={chip.label} active={categoryGroup === chip.key} onPress={() => findsFeed$.categoryGroup.set(categoryGroup === chip.key ? undefined : chip.key)} />
        ))}
        <FilterChip label="Fits my car" active={fitsCar} onPress={() => findsFeed$.fitsCar.set(!fitsCar)} />
        {distanceChips.map((chip) => (
          <FilterChip
            key={chip.km}
            label={chip.label}
            active={maxDistanceKm === chip.km}
            onPress={() => findsFeed$.maxDistanceKm.set(maxDistanceKm === chip.km ? undefined : chip.km)}
          />
        ))}
      </ScrollView>

      <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontVariant: ["tabular-nums"] }}>
        {isLoading ? "scanning the pile…" : `${count} verified keeper${count === 1 ? "" : "s"} · junk already filtered`}
      </Text>

      {error ? <ErrorText>{error}</ErrorText> : null}
      {isLoading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
    </View>
  );
}

/** X-style "new posts" pill: keepers staged by a background refresh surface as
 * a chip with photo previews instead of silently swapping the list under the
 * user's thumb. Tap applies the staged set + scrolls to top. */
function PendingKeepersPill({ onApply }: { onApply: () => void }) {
  const colorTokens = useColorTokens();
  const pending = useValue(findsFeed$.pending);
  const listings = useValue(findsFeed$.listings);
  const known = new Set(listings.map((listing) => listing.id));
  const fresh = pending.filter((listing) => !known.has(listing.id));
  if (fresh.length === 0) return null;
  const thumbs = fresh
    .map((listing) => photoUrl(listing.photos?.[0], "thumb"))
    .filter((url): url is string => Boolean(url))
    .slice(0, 3);
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      style={{ position: "absolute", top: 8, alignSelf: "center", zIndex: 5 }}
    >
      <Pressable
        onPress={onApply}
        accessibilityRole="button"
        accessibilityLabel={`${fresh.length} new keeper${fresh.length === 1 ? "" : "s"}, tap to show`}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 36,
          paddingLeft: 12,
          paddingRight: 14,
          borderRadius: radiusTokens.chip,
          backgroundColor: colorTokens.surfaceRaised,
          borderWidth: 1,
          borderColor: colorTokens.borderStrong,
          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.25)",
          opacity: pressed ? 0.85 : 1
        })}
      >
        <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.body.size, fontWeight: "800" }}>↑</Text>
        {thumbs.length > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            {thumbs.map((url, index) => (
              <Image
                key={url}
                source={{ uri: url }}
                accessibilityElementsHidden
                style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colorTokens.surfaceRaised, marginLeft: index === 0 ? 0 : -7 }}
              />
            ))}
          </View>
        ) : null}
        <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontVariant: ["tabular-nums"] }}>
          {fresh.length} new keeper{fresh.length === 1 ? "" : "s"}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** Tab 1 — Finds. Human-led browsing over judge-verified keepers: lens toggle,
 * catalog-spine filter chips, distance filters against the device area, and
 * the docked Scout bar for agent search + snap-to-give. The feed only ever
 * shows keepers — the sift happens server-side in browseLocalInventory. */
export default function FindsScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  // The only subscriptions this component needs: rows for the list, and the
  // loading flag for pull-to-refresh. Filter atoms are subscribed inside
  // FeedChrome so chip taps re-render that block, not this screen.
  const listings = useValue(findsFeed$.listings);
  const loading = useValue(findsFeed$.loading);
  const [query, setQuery] = useState("");
  const listRef = useRef<LegendListRef | null>(null);
  const { user } = useAuthSession();
  const accountInitial = (user?.name ?? user?.email ?? "?").trim().charAt(0).toUpperCase();

  // Device area powers the distance chips; denied access silently degrades
  // the chips to no-ops rather than blocking the feed.
  useEffect(() => {
    readApproximateArea()
      .then((deviceArea) => {
        if (typeof deviceArea.latitude === "number" && typeof deviceArea.longitude === "number") {
          findsFeed$.area.set({ latitude: deviceArea.latitude, longitude: deviceArea.longitude });
        }
      })
      .catch(() => undefined);
  }, []);

  // One observe() owns the refetch: it tracks every filter atom, so a chip
  // tap, lens switch, or late-arriving device area re-fires the feed with no
  // useMemo → useCallback → useEffect dependency chain to keep honest.
  useEffect(() => observe(() => {
    findsFeed$.lens.get();
    findsFeed$.categoryGroup.get();
    findsFeed$.fitsCar.get();
    findsFeed$.maxDistanceKm.get();
    findsFeed$.area.get();
    void refreshFinds();
  }), []);

  const refresh = () => {
    findsFeed$.loading.set(true);
    void refreshFinds(query || undefined);
  };

  // Returning to the app is a "new keepers may have landed" moment. Stage the
  // result behind the pill instead of replacing the list under the user's
  // thumb — the same reason X's feed chips new posts rather than injecting.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshFinds(undefined, { stage: true });
    });
    return () => subscription.remove();
  }, []);

  const applyNewKeepers = () => {
    applyPendingFinds();
    void listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const openScout = () => router.push({ pathname: "/scout", params: { kind: "general" } });
  const openGive = () => router.push("/give");

  // Context-menu quick claim: reserves straight from the feed and drops into
  // pickup coordination; any failure falls back to the detail screen, which
  // surfaces claim errors inline.
  const claimFromCard = async (listing: ListingWithPhotos) => {
    try {
      const result = await claimListing(listing.id);
      router.push({ pathname: "/exchange/[claimId]", params: { claimId: result.claim.id } });
    } catch {
      router.push({ pathname: "/listing/[id]", params: { id: listing.id } });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <Stack.SearchBar
        placement="automatic"
        placeholder="Search free finds"
        onChangeText={(event) => setQuery(event.nativeEvent.text)}
        onSearchButtonPress={refresh}
        onCancelButtonPress={() => {
          setQuery("");
          findsFeed$.loading.set(true);
          void refreshFinds();
        }}
      />
      {/* Monogram avatar top-left, X-style: one tap to the account surface
          without burying profile in the Settings tab. */}
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <Pressable
            onPress={() => router.navigate("/settings")}
            accessibilityRole="button"
            accessibilityLabel="Your account"
            style={({ pressed }) => ({
              width: 32,
              height: 32,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: colorTokens.surfaceRaised,
              borderWidth: 1,
              borderColor: colorTokens.borderSubtle,
              opacity: pressed ? 0.7 : 1
            })}
          >
            <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800", fontSize: typeScaleTokens.label.size }}>
              {accountInitial}
            </Text>
          </Pressable>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={openGive}>+ Give</Stack.Toolbar.Button>
      </Stack.Toolbar>

      <FeedChrome />

      <View style={{ flex: 1 }}>
        <LegendList
          ref={listRef}
          data={listings}
          keyExtractor={(listing) => listing.id}
          recycleItems
          estimatedItemSize={420}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 96, maxWidth: 760, width: "100%", alignSelf: "center" }}
          ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
          ListEmptyComponent={
            <Show if={() => !findsFeed$.loading.get()}>
              {() => (
                <NativeEmptyState
                  title="No keepers under these filters."
                  description="Loosen a chip, widen the distance, or ask Scout to watch for it instead."
                  systemImage="magnifyingglass"
                  actionLabel="Ask Scout"
                  onAction={openScout}
                />
              )}
            </Show>
          }
          renderItem={({ item: listing }) => {
            const meta = [externalSourceLabel(listing), listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ");
            const firstPhoto = photoUrl(listing.photos?.[0], "card");
            const external = externalListingMetadata(listing);
            return (
              <Link href={{ pathname: "/listing/[id]", params: { id: listing.id } }} asChild>
                <Link.Trigger>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${listing.title}, free. ${meta}`}
                    accessibilityHint="Opens the listing details"
                    onPressIn={() => {
                      // Warm the detail variant while the push animates — the
                      // detail screen shows the card variant underneath until
                      // this lands, so press-in gives the fetch a head start.
                      const full = photoUrl(listing.photos?.[0], "full");
                      if (full) void Image.prefetch(full).catch(() => undefined);
                    }}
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
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <Chip label="free" tone="free" />
                            <ShareListingButton id={listing.id} title={listing.title} />
                          </View>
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
                </Link.Trigger>
                <Link.Preview />
                <Link.Menu>
                  {external ? (
                    external.sourceUrl ? (
                      <Link.MenuAction
                        title="Open original listing"
                        icon="arrow.up.right.square"
                        onPress={() => void Linking.openURL(external.sourceUrl!)}
                      />
                    ) : null
                  ) : (
                    <Link.MenuAction
                      title="Claim this find"
                      icon="hand.raised"
                      onPress={() => void claimFromCard(listing)}
                    />
                  )}
                  <Link.MenuAction
                    title="Share this find"
                    icon="square.and.arrow.up"
                    onPress={() => void shareListing({ id: listing.id, title: listing.title })}
                  />
                </Link.Menu>
              </Link>
            );
          }}
        />

        <PendingKeepersPill onApply={applyNewKeepers} />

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
    </View>
  );
}
