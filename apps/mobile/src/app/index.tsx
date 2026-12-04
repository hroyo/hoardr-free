import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import type { Listing } from "@hoardr/contracts";
import { colorTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { endSession, fetchListings, fetchNotifications, getSessionToken, getSessionUser, photoUrl, type ListingWithPhotos, type NotificationView } from "../lib/api";
import { externalSourceLabel } from "../lib/listing-source";

export default function HomeFeed() {
  const router = useRouter();
  const [token, setToken] = useState<string>();
  const [listings, setListings] = useState<ListingWithPhotos[]>([]);
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const user = getSessionUser();

  const load = useCallback(async (sessionToken: string, search?: string) => {
    setError(undefined);
    try {
      const [nextListings, nextNotifications] = await Promise.all([fetchListings(sessionToken, search), fetchNotifications(sessionToken).catch(() => [] as NotificationView[])]);
      setListings(nextListings);
      setNotifications(nextNotifications);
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
    void load(stored);
  }, [load]);

  const refresh = () => {
    if (!token) return;
    setLoading(true);
    void load(token, query || undefined);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: 56, gap: 16, maxWidth: 760, width: "100%", alignSelf: "center" }}
        refreshControl={<RefreshControl refreshing={loading && !!token} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View>
            <Text style={{ color: colorTokens.freeGreen, fontSize: 34, fontWeight: "800", letterSpacing: -1 }}>hoardr</Text>
            <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size }}>Free stuff, filtered before it wastes your time.</Text>
          </View>
          {token ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable
                onPress={() => router.push("/notifications")}
                style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 14, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 6 }}
              >
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Inbox</Text>
                {notifications.filter((notification) => notification.status === "unread").length > 0 ? (
                  <View style={{ backgroundColor: colorTokens.keeperPink, borderRadius: radiusTokens.chip, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }}>
                    <Text style={{ color: colorTokens.background, fontSize: 11, fontWeight: "800" }}>{notifications.filter((notification) => notification.status === "unread").length}</Text>
                  </View>
                ) : null}
              </Pressable>
              <Pressable
                onPress={() => { endSession().finally(() => { setToken(undefined); setListings([]); }); }}
                style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 14, paddingVertical: 9 }}
              >
                <Text style={{ color: colorTokens.inkMuted, fontWeight: "600" }}>Sign out</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {!token ? (
          <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 24, gap: 16 }}>
            <Text style={{ color: colorTokens.ink, fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 }}>
              Sign in to post or claim free finds.
            </Text>
            <Text style={{ color: colorTokens.inkMuted, fontSize: 16, lineHeight: 24 }}>
              This first web skeleton proves the core loop: sign in, post a listing, browse it, and claim it.
            </Text>
            <Pressable
              onPress={() => router.push("/sign-in")}
              style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}
            >
              <Text style={{ color: colorTokens.background, fontSize: 16, fontWeight: "800" }}>Sign in</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TextInput
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={refresh}
                placeholder="Search free finds"
                placeholderTextColor={colorTokens.inkPlaceholder}
                style={{ flex: 1, color: colorTokens.ink, backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 14, paddingVertical: 12 }}
              />
              <Pressable onPress={() => router.push("/post")} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingHorizontal: 16, justifyContent: "center" }}>
                <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Post</Text>
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable onPress={() => router.push("/wants")} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 14, paddingVertical: 9 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Wants & matches</Text>
              </Pressable>
              <Pressable onPress={() => router.push("/pickups")} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 14, paddingVertical: 9 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Pickups</Text>
              </Pressable>
            </View>

            {notifications.filter((notification) => notification.status === "unread").slice(0, 2).map((notification) => (
              <Pressable key={notification.id} onPress={() => router.push("/notifications")} style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 3 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>{notification.title}</Text>
                <Text style={{ color: colorTokens.inkMuted }}>{notification.body}</Text>
              </Pressable>
            ))}
            {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
            {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
            {!loading && listings.length === 0 ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 22, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
                <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700" }}>No active finds yet.</Text>
                <Text style={{ color: colorTokens.inkMuted, marginTop: 6 }}>Post the first one and make the feed real.</Text>
              </View>
            ) : null}

            {listings.map((listing) => (
              <Pressable
                key={listing.id}
                onPress={() => router.push({ pathname: "/listing/[id]", params: { id: listing.id } })}
                style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 8 }}
              >
                {photoUrl(listing.photos?.[0], "card") ? (
                  <Image source={{ uri: photoUrl(listing.photos?.[0], "card") }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radiusTokens.control, backgroundColor: listing.photos?.[0]?.dominantHex ?? colorTokens.surfaceRaised }} resizeMode="cover" />
                ) : null}
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                  <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
                  <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>FREE</Text>
                </View>
                {listing.description ? <Text numberOfLines={2} style={{ color: colorTokens.inkMuted, lineHeight: 21 }}>{listing.description}</Text> : null}
                <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>
                  {[externalSourceLabel(listing), listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ")}
                </Text>
              </Pressable>
            ))}
            {user?.email ? <Text style={{ color: colorTokens.inkMuted, fontSize: 12 }}>Signed in as {user.email}</Text> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
