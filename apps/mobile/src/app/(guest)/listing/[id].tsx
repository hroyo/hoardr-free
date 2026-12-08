import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuthSession } from "@/lib/auth-session";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, ReceiptRow } from "@hoardr/ui";
import { claimListing, fetchClaims, fetchListing, fetchPublicListing, photoUrl, type ListingWithPhotos, type PublicListingView } from "@/lib/api";
import { externalListingMetadata } from "@/lib/listing-source";
import { ActionButton, ErrorText } from "@/components/controls";

function formatDate(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function PhotoStrip({ photos, title }: { photos: NonNullable<ListingWithPhotos["photos"]>; title: string }) {
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
      {photos.map((photo) => (
        <View key={photo.id} style={{ width: 280, height: 210, borderRadius: radiusTokens.control, overflow: "hidden", backgroundColor: photo.dominantHex ?? colorTokens.surfaceRaised }}>
          <Image source={{ uri: photoUrl(photo, "full") }} accessibilityLabel={`Photo of ${title}`} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          <View style={{ position: "absolute", left: 10, top: 10 }}>
            <Chip label="free" tone="free" />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function ExternalNotice({ sourceName }: { sourceName: string }) {
  return (
    <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 12, gap: 4 }}>
      <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" }}>External · {sourceName} · unverified</Text>
      <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
        Hoardr archived this public listing, but pickup and availability are controlled by the original source.
      </Text>
    </View>
  );
}

export default function ListingDetailScreen() {
  const { status } = useAuthSession();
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
    if (status === "pending") return;
    if (status !== "signed-in") {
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
      setListing(await fetchListing(id));
      try {
        const claims = await fetchClaims();
        setClaimId(claims.find((entry) => entry.claim.listingId === id)?.claim.id);
      } catch {
        // Pickup lookup is additive; listing details should still render if it fails.
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load listing.");
    } finally {
      setLoading(false);
    }
  }, [id, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    if (status !== "signed-in" || !listing) return;
    setClaiming(true);
    setError(undefined);
    try {
      const result = await claimListing(listing.id, listing.version);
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
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 720, width: "100%", alignSelf: "center", gap: 16 }}>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {listing ? (
          <KeeperCard tone="surface" padding={5}>
            <View style={{ gap: 14 }}>
              <View style={{ gap: 7 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <Chip label="free" tone="free" />
                  {external ? <Chip label={external.sourceName} tone="scan" /> : null}
                  <Chip label={listing.status.toLowerCase()} tone={listing.status === "ACTIVE" ? "scan" : "muted"} />
                </View>
                <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.4 }}>
                  {listing.title}
                </Text>
              </View>
              <PhotoStrip photos={listing.photos ?? []} title={listing.title} />
              {external ? <ExternalNotice sourceName={external.sourceName} /> : null}
              {listing.description ? (
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>{listing.description}</Text>
              ) : null}
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, paddingHorizontal: 12, paddingVertical: 4 }}>
                <ReceiptRow label="neighborhood" value={listing.neighborhood ?? "not listed"} divider />
                <ReceiptRow label="category" value={listing.category ?? "uncategorized"} divider />
                <ReceiptRow label="quantity" value={String(listing.quantityRemaining)} divider />
                <ReceiptRow label="verified" value={formatDate(listing.verifiedAt ?? listing.createdAt)} accent="free" />
              </View>
              {error ? <ErrorText>{error}</ErrorText> : null}
              {external ? (
                external.sourceUrl ? (
                  <ActionButton label="Open original listing" onPress={() => void Linking.openURL(external.sourceUrl!)} tone="scan" />
                ) : (
                  <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 14 }}>
                    <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans }}>The original source link is unavailable for this external listing.</Text>
                  </View>
                )
              ) : claimed || listing.status === "CLAIMED" ? (
                <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 14, gap: 10 }}>
                  <Text style={{ color: colorTokens.freeGreen, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" }}>Reserved</Text>
                  <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, lineHeight: 21 }}>The claim is recorded. Coordinate the pickup window and confirm handoff in the pickup room.</Text>
                  {claimId ? <ActionButton label="Open pickup coordination" onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId } })} tone="scan" /> : null}
                </View>
              ) : (
                <ActionButton label={claiming ? "Reserving…" : "Claim this find"} onPress={() => void claim()} disabled={claiming} busy={claiming} tone="free" accessibilityHint="Reserves the item and opens pickup coordination" />
              )}
            </View>
          </KeeperCard>
        ) : null}
        {!listing && publicView ? (
          <KeeperCard tone="surface" accent="free" padding={5}>
            <View style={{ gap: 14 }}>
              <View style={{ gap: 7 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <Chip label="free" tone="free" />
                  {publicView.verdict?.verdict === "keeper" ? <Chip label="keeper" tone="keeper" /> : null}
                  {publicView.external ? <Chip label={publicView.external.sourceName} tone="scan" /> : null}
                </View>
                <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.title.size, lineHeight: typeScaleTokens.title.lineHeight, fontWeight: "800", letterSpacing: -0.4 }}>
                  {publicView.title}
                </Text>
              </View>
              <PhotoStrip photos={publicView.photos ?? []} title={publicView.title} />
              {publicView.verdict?.verdict === "keeper" ? (
                <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.control, padding: 12, gap: 4 }}>
                  <Text style={{ color: colorTokens.freeGreen, fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" }}>Verified keeper</Text>
                  <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: 19 }}>{publicView.verdict.worthExplanation}</Text>
                  {publicView.verdict.fairValueHighCents > 0 ? (
                    <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                      Estimated value ${Math.round(publicView.verdict.fairValueLowCents / 100)}–${Math.round(publicView.verdict.fairValueHighCents / 100)} · free
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {publicView.external ? <ExternalNotice sourceName={publicView.external.sourceName} /> : null}
              {publicView.description ? <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>{publicView.description}</Text> : null}
              <ActionButton label="Sign up to claim this find" onPress={() => router.push({ pathname: "/sign-in", params: { mode: "sign-up" } })} tone="free" />
              {publicView.external?.sourceUrl ? <ActionButton label="Open original listing" onPress={() => void Linking.openURL(publicView.external!.sourceUrl!)} tone="scan" variant="outline" /> : null}
            </View>
          </KeeperCard>
        ) : null}
        {!loading && !listing && !publicView ? <ErrorText>{error ?? "Listing not found."}</ErrorText> : null}
      </ScrollView>
    </View>
  );
}

