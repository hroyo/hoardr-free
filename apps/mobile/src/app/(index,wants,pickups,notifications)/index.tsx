import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import type { Listing } from "@hoardr/contracts";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard } from "@hoardr/ui";
import { fetchListings, fetchNotifications, getSessionToken, getSessionUser, photoUrl, type ListingWithPhotos, type NotificationView } from "@/lib/api";
import { signOut as signOutAction } from "@/lib/auth-actions";
import { externalSourceLabel } from "@/lib/listing-source";
import { readCache, writeCache } from "@/lib/app-cache";
import { ActionButton, ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

export default function HomeFeed() {
  const router = useRouter();
  const [token, setToken] = useState<string>();
  const [listings, setListings] = useState<ListingWithPhotos[]>(() => readCache("listings") ?? []);
  const [notifications, setNotifications] = useState<NotificationView[]>(() => readCache("notifications") ?? []);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(() => !(readCache("listings")?.length));
  const [error, setError] = useState<string>();
  const user = getSessionUser();
  const unreadCount = notifications.filter((notification) => notification.status === "unread").length;

  const load = useCallback(async (search?: string) => {
    setError(undefined);
    try {
      const [nextListings, nextNotifications] = await Promise.all([fetchListings(search), fetchNotifications().catch(() => [] as NotificationView[])]);
      setListings(nextListings);
      setNotifications(nextNotifications);
      if (!search) {
        writeCache("listings", nextListings);
        writeCache("notifications", nextNotifications);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load listings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const stored = getSessionToken();
    setToken(stored);
    if (!stored) {
      setLoading(false);
      return;
    }
    void load();
  }, [load]);

  const refresh = () => {
    if (!token) return;
    setLoading(true);
    void load(query || undefined);
  };

  const signOut = () => {
    signOutAction().finally(() => {
      setToken(undefined);
      setListings([]);
      setNotifications([]);
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      {token ? (
        <>
          <Stack.SearchBar
            placement="automatic"
            placeholder="Search free finds"
            onChangeText={(event) => setQuery(event.nativeEvent.text)}
            onSearchButtonPress={refresh}
            onCancelButtonPress={() => {
              setQuery("");
              if (token) {
                setLoading(true);
                void load(token);
              }
            }}
          />
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button onPress={() => router.push("/post")}>Post</Stack.Toolbar.Button>
          </Stack.Toolbar>
        </>
      ) : null}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, gap: 16, maxWidth: 760, width: "100%", alignSelf: "center" }}
        refreshControl={<RefreshControl refreshing={loading && !!token} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
      >
        {!token ? (
          <KeeperCard tone="surface" accent="free" padding={5}>
            <View style={{ gap: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <Image source={require("../../../assets/images/raccoon-pawsup-520.webp")} style={{ width: 74, height: 74 }} resizeMode="contain" accessibilityIgnoresInvertColors />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.4 }}>
                    free stuff, filtered first.
                  </Text>
                  <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                    proof before action
                  </Text>
                </View>
              </View>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: 16, lineHeight: 24 }}>
                Sign in to post a find, save a want, or claim a verified keeper. Hoardr scans the pile so the feed stays quiet.
              </Text>
              <ActionButton label="Sign in or create account" onPress={() => router.push("/sign-in")} tone="free" />
            </View>
          </KeeperCard>
        ) : (
          <>
            <View style={{ backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.cardCompact, padding: 14, gap: 5 }}>
              <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontVariant: ["tabular-nums"] }}>
                {listings.length} active finds · {unreadCount} unread receipts
              </Text>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                Search is server-side; pull to rescan the current lane.
              </Text>
            </View>

            {notifications.filter((notification) => notification.status === "unread").slice(0, 2).map((notification) => (
              <Pressable
                key={notification.id}
                accessibilityRole="button"
                accessibilityLabel={`${notification.title}. ${notification.body}`}
                accessibilityHint="Opens the inbox receipt"
                onPress={() => router.push("/notifications")}
                style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.cardCompact, padding: 14, borderWidth: 1, borderColor: colorTokens.borderStrong, gap: 3 }}
              >
                <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" }}>{notification.title}</Text>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans }}>{notification.body}</Text>
              </Pressable>
            ))}
            {error ? <ErrorText>{error}</ErrorText> : null}
            {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
            {!loading && listings.length === 0 ? (
              <NativeEmptyState
                title={query ? "No finds match that search." : "No active finds yet."}
                description={query ? "Try a broader object, material, or neighborhood." : "Post the first honest photos and make the feed real."}
                systemImage={query ? "magnifyingglass" : "shippingbox"}
                actionLabel="Post a find"
                onAction={() => router.push("/post")}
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
                        <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 20, lineHeight: 25, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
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
            {user?.email ? (
              <View style={{ alignItems: "center", gap: 10, paddingTop: 4 }}>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: 12 }}>Signed in as {user.email}</Text>
                <ActionButton label="Sign out" onPress={signOut} tone="muted" variant="plain" fullWidth={false} />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
