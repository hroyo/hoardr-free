import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Listing } from "@hoardr/contracts";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { claimListing, fetchClaims, fetchListing, fetchPublicListing, getSessionToken, photoUrl, type ListingWithPhotos, type PublicListingView } from "../../lib/api";
import { externalListingMetadata } from "../../lib/listing-source";

export default function ListingDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const [listing, setListing] = useState<(ListingWithPhotos & { version?: number })>();
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [claimId, setClaimId] = useState<string>();
  const [error, setError] = useState<string>();
  const [publicView, setPublicView] = useState<PublicListingView>();

  const load = useCallback(async () => {
    const token = getSessionToken();
    if (!token) {
      try {
        setPublicView(await fetchPublicListing(id));
      } catch {
        setError("Listing not found or no longer available.");
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      setListing(await fetchListing(token, id));
      try {
        const claims = await fetchClaims(token);
        setClaimId(claims.find((entry) => entry.claim.listingId === id)?.claim.id);
      } catch {
        // Pickup lookup is additive; listing details should still render if it fails.
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load listing.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    const token = getSessionToken();
    if (!token || !listing) return;
    setClaiming(true);
    setError(undefined);
    try {
      const result = await claimListing(token, listing.id, listing.version);
      setClaimId(result.claim.id);
      setClaimed(true);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not claim listing.");
    } finally {
      setClaiming(false);
    }
  };

  const external = listing ? externalListingMetadata(listing) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 720, width: "100%", alignSelf: "center", gap: 16 }}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {listing ? (
          <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 22, gap: 14 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={{ color: colorTokens.ink, fontSize: 28, lineHeight: 34, fontWeight: "800", flex: 1 }}>{listing.title}</Text>
              <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>FREE</Text>
            </View>
            <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>
              {[listing.neighborhood, listing.category, `qty ${listing.quantityRemaining}`, listing.status].filter(Boolean).join(" · ")}
            </Text>
            {(listing.photos ?? []).length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {(listing.photos ?? []).map((photo) => (
                  <Image key={photo.id} source={{ uri: photoUrl(photo, "full") }} style={{ width: 280, height: 210, borderRadius: radiusTokens.control, backgroundColor: photo.dominantHex ?? colorTokens.surfaceRaised }} resizeMode="cover" />
                ))}
              </ScrollView>
            ) : null}
            {external ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 12, gap: 4 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>External · {external.sourceName} · unverified</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>Hoardr archived this public listing, but pickup and availability are controlled by the original source.</Text>
              </View>
            ) : null}
            {listing.description ? <Text style={{ color: colorTokens.inkMuted, fontSize: 16, lineHeight: 24 }}>{listing.description}</Text> : null}
            <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>Verified {new Date(listing.verifiedAt ?? listing.createdAt).toLocaleString()}</Text>
            {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
            {external ? (
              external.sourceUrl ? (
                <Pressable onPress={() => void Linking.openURL(external.sourceUrl!)} style={{ backgroundColor: colorTokens.scanCyan, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
                  <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>Open original listing</Text>
                </Pressable>
              ) : (
                <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 14 }}>
                  <Text style={{ color: colorTokens.inkMuted }}>The original source link is unavailable for this external listing.</Text>
                </View>
              )
            ) : claimed || listing.status === "CLAIMED" ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 14, gap: 10 }}>
                <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>Reserved</Text>
                <Text style={{ color: colorTokens.inkMuted }}>The claim is recorded. Coordinate the pickup window and confirm handoff in the pickup room.</Text>
                {claimId ? (
                  <Pressable onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId } })} style={{ backgroundColor: colorTokens.scanCyan, borderRadius: radiusTokens.control, paddingVertical: 12, alignItems: "center" }}>
                    <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Open pickup coordination</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <Pressable disabled={claiming} onPress={() => void claim()} style={{ backgroundColor: colorTokens.freeGreen, opacity: claiming ? 0.45 : 1, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
                {claiming ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>Claim this find</Text>}
              </Pressable>
            )}
          </View>
        ) : null}
        {!listing && publicView ? (
          <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, padding: 22, gap: 14 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={{ color: colorTokens.ink, fontSize: 28, lineHeight: 34, fontWeight: "800", flex: 1 }}>{publicView.title}</Text>
              <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>FREE</Text>
            </View>
            <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>
              {[publicView.neighborhood, publicView.category, `qty ${publicView.quantityRemaining}`].filter(Boolean).join(" · ")}
            </Text>
            {(publicView.photos ?? []).length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {(publicView.photos ?? []).map((photo) => (
                  <Image key={photo.id} source={{ uri: photoUrl(photo, "full") }} style={{ width: 280, height: 210, borderRadius: radiusTokens.control, backgroundColor: photo.dominantHex ?? colorTokens.surfaceRaised }} resizeMode="cover" />
                ))}
              </ScrollView>
            ) : null}
            {publicView.verdict?.verdict === "keeper" ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 12, gap: 4 }}>
                <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>Verified keeper</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>{publicView.verdict.worthExplanation}</Text>
                {publicView.verdict.fairValueHighCents > 0 ? (
                  <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>Estimated value ${Math.round(publicView.verdict.fairValueLowCents / 100)}–${Math.round(publicView.verdict.fairValueHighCents / 100)} — free.</Text>
                ) : null}
              </View>
            ) : null}
            {publicView.external ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 12, gap: 4 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>External · {publicView.external.sourceName} · unverified</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>Hoardr archived this public listing, but pickup and availability are controlled by the original source.</Text>
              </View>
            ) : null}
            {publicView.description ? <Text style={{ color: colorTokens.inkMuted, fontSize: 16, lineHeight: 24 }}>{publicView.description}</Text> : null}
            <Pressable onPress={() => router.push({ pathname: "/sign-in", params: { mode: "sign-up" } })} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingVertical: 14, alignItems: "center" }}>
              <Text style={{ color: colorTokens.background, fontWeight: "800", fontSize: 16 }}>Sign up to claim this find</Text>
            </Pressable>
            {publicView.external?.sourceUrl ? (
              <Pressable onPress={() => void Linking.openURL(publicView.external!.sourceUrl!)} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingVertical: 12, alignItems: "center" }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Open original listing</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {!loading && !listing && !publicView ? <Text style={{ color: colorTokens.dangerRed }}>{error ?? "Listing not found."}</Text> : null}
      </ScrollView>
    </View>
  );
}
