import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, ScrollView, StyleSheet, View } from "react-native";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuthSession } from "@/lib/auth-session";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, ReceiptRow, useColorTokens } from "@hoardr/ui";
import { claimListing, digDeeperListing, fetchClaims, fetchListing, fetchPublicListing, photoUrl, sendFeedInteraction, type DigDeeperResult, type ListingAttrs, type ListingDebugView, type ListingWithPhotos, type PublicListingView } from "@/lib/api";
import { ListingInspector } from "@/components/pages/listing/ListingInspector";
import { actionHaptics, errorHaptics } from "@/lib/haptics";
import { externalListingMetadata } from "@/lib/listing-source";
import { readPrimedListing } from "@/lib/listing-handoff";
import { ActionButton, ErrorText } from "@/components/ui/Controls";

function formatDate(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function PhotoStrip({ photos, title }: { photos: NonNullable<ListingWithPhotos["photos"]>; title: string }) {
  const colorTokens = useColorTokens();
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoStrip}>
      {photos.map((photo) => {
        // The card variant is already warm from whichever feed rowed us in —
        // paint it underneath so the full variant upgrades in place instead
        // of flashing a placeholder while it downloads.
        const card = photoUrl(photo, "card");
        const full = photoUrl(photo, "full");
        return (
          <View key={photo.id} style={[styles.photoFrame, { backgroundColor: photo.dominantHex ?? colorTokens.surfaceRaised }]}>
            {card && card !== full ? (
              <Image source={{ uri: card }} accessibilityElementsHidden importantForAccessibility="no" style={styles.photoUnderlay} resizeMode="cover" />
            ) : null}
            <Image source={{ uri: full }} accessibilityLabel={`Photo of ${title}`} style={styles.photoImage} resizeMode="cover" />
            <View style={styles.photoBadge}>
              <Chip label="free" tone="free" />
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const INFO_GAP_LABELS: Record<string, string> = {
  function_unstated: "the ad doesn't say if it works",
  lot_contents_unstated: "the ad doesn't say what's included",
  condition_undersold: "photos look rougher than described",
  image_text_conflict: "photos and description disagree",
  evidence_thin: "thin listing — little to verify"
};

/** JEV §6 flagship: the battery's named blind spots (attrs.infoGaps) become
 * "the ad doesn't say" lines; the tap spends one reasoner call whose product
 * is the questions to send the giver — never a re-measurement. */
function DigDeeperCard({ listingId, attrs }: { listingId: string; attrs?: ListingAttrs }) {
  const colorTokens = useColorTokens();
  // Rows whose attrs predate the infoGaps projection still carry the raw
  // signals — derive the flagship gap from them so the affordance isn't
  // invisible until the next re-judge.
  const gaps = attrs?.curbAlert === true
    ? [] // no giver to ask on a free-for-all pile
    : attrs?.infoGaps?.length
      ? attrs.infoGaps
      : attrs?.functionalStatus === "not_specified" && attrs?.mechanicalOrPowered === true
        ? ["function_unstated"]
        : [];
  const [digging, setDigging] = useState(false);
  const [result, setResult] = useState<DigDeeperResult>();
  const [digError, setDigError] = useState<string>();
  const [copied, setCopied] = useState(false);
  if (gaps.length === 0) return null;

  const dig = async () => {
    setDigging(true);
    setDigError(undefined);
    try {
      setResult(await digDeeperListing(listingId));
    } catch (cause) {
      setDigError(cause instanceof Error ? cause.message : "Dig deeper is unavailable right now.");
    } finally {
      setDigging(false);
    }
  };

  const copyQuestions = async () => {
    if (!result?.unknownsToAskGiver.length) return;
    await Clipboard.setStringAsync(result.unknownsToAskGiver.map((question) => `- ${question}`).join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <View style={[styles.digCard, { backgroundColor: colorTokens.surfaceRaised }]}>
      <Text style={[styles.digTitle, { color: colorTokens.scanCyan }]}>
        the ad doesn't say
      </Text>
      <View style={styles.titleBodyStack}>
        {gaps.map((gap) => (
          <Text key={gap} style={[styles.digGapText, { color: colorTokens.inkMuted }]}>
            · {INFO_GAP_LABELS[gap] ?? gap.replace(/_/g, " ")}
          </Text>
        ))}
      </View>
      {result ? (
        <View style={styles.markerStack}>
          {result.notes ? (
            <Text style={[styles.digNotes, { color: colorTokens.inkMuted }]}>{result.notes}</Text>
          ) : null}
          {result.unknownsToAskGiver.map((question, index) => (
            <Text key={index} style={[styles.digGapText, { color: colorTokens.ink }]}>
              {index + 1}. {question}
            </Text>
          ))}
          {result.unknownsToAskGiver.length > 0 ? (
            <ActionButton label={copied ? "Copied" : "Copy questions for the giver"} onPress={() => void copyQuestions()} tone="scan" variant="outline" />
          ) : null}
        </View>
      ) : (
        <ActionButton
          label={digging ? "Asking…" : "What should I ask the giver?"}
          onPress={() => void dig()}
          disabled={digging}
          busy={digging}
          tone="scan"
          accessibilityHint="Spends one model call to draft pickup questions for the giver"
        />
      )}
      {digError ? <ErrorText>{digError}</ErrorText> : null}
    </View>
  );
}

/** Curb-alert mode (JEV postingMode): a free-for-all pile is an
 * announcement, not a claimable listing — no counterparty exists. The CTA
 * is "go", not "claim". */
function CurbAlertNotice() {
  const colorTokens = useColorTokens();
  return (
    <View style={[styles.notice, { backgroundColor: colorTokens.surfaceRaised }]}>
      <Text style={[styles.noticeTitle, { color: colorTokens.freeGreen }]}>Curb alert</Text>
      <Text style={[styles.noticeBody, { color: colorTokens.inkMuted }]}>
        First come, first served — no coordination. It's on the curb now; just go.
      </Text>
    </View>
  );
}

function ExternalNotice({ sourceName }: { sourceName: string }) {
  const colorTokens = useColorTokens();
  return (
    <View style={[styles.notice, { backgroundColor: colorTokens.surfaceRaised }]}>
      <Text style={[styles.noticeTitle, { color: colorTokens.scanCyan }]}>External · {sourceName} · unverified</Text>
      <Text style={[styles.noticeCaption, { color: colorTokens.inkMuted }]}>
        Hoardr archived this public listing, but pickup and availability are controlled by the original source.
      </Text>
    </View>
  );
}

/** Listing detail body shared by the authed tab stacks and the guest funnel.
 * Signed-in users get the full claim flow; anonymous viewers get the public
 * read model with a sign-up CTA. Route files stay thin — platform-specific
 * chrome can fork as `listing-detail-screen.ios.tsx` next to this file. */
export default function ListingDetailPage() {
  const colorTokens = useColorTokens();
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const { status } = useAuthSession();
  const router = useRouter();
  // Warm start: list surfaces prime the rows they already fetched, so the
  // first paint carries the real listing (photos included) while fetchListing
  // lands the authoritative record with version + live claim state.
  const [listing, setListing] = useState<(ListingWithPhotos & { version?: number; attrs?: ListingAttrs; debug?: ListingDebugView }) | undefined>(
    () => (status === "signed-in" ? readPrimedListing(id) : undefined)
  );
  const [loading, setLoading] = useState(() => !(status === "signed-in" && readPrimedListing(id)));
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
      // __DEV__ pulls the ?debug=1 classification record — the founder
      // inspector card renders below the listing when it arrives.
      setListing(await fetchListing(id, { debug: __DEV__ }));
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
      // Feed vocabulary's claim fold (+6, sat, owns inference) — claims from
      // the detail page carry the same signal as the card's quick-claim.
      void sendFeedInteraction({ listingId: listing.id, kind: "claim" }).catch(() => undefined);
      setClaimId(result.claim.id);
      setClaimed(true);
      actionHaptics.success();
      await load();
    } catch (cause) {
      errorHaptics.failed();
      setError(cause instanceof Error ? cause.message : "Could not claim listing.");
    } finally {
      setClaiming(false);
    }
  };

  const external = listing ? externalListingMetadata(listing) : undefined;

  return (
    <View style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.listContent}>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {listing ? (
          <KeeperCard tone="surface" padding={5}>
            <View style={styles.cardStack}>
              <View style={styles.headerStack}>
                <View style={styles.chipRow}>
                  <Chip label="free" tone="free" />
                  {external ? <Chip label={external.sourceName} tone="scan" /> : null}
                  <Chip label={listing.status.toLowerCase()} tone={listing.status === "ACTIVE" ? "scan" : "muted"} />
                </View>
                <Text style={[styles.title, { color: colorTokens.ink }]}>
                  {listing.title}
                </Text>
              </View>
              <PhotoStrip photos={listing.photos ?? []} title={listing.title} />
              {listing.attrs?.curbAlert === true ? <CurbAlertNotice /> : null}
              {external ? <ExternalNotice sourceName={external.sourceName} /> : null}
              {listing.description ? (
                <Text style={[styles.bodyText, { color: colorTokens.inkMuted }]}>{listing.description}</Text>
              ) : null}
              <View style={[styles.receipt, { backgroundColor: colorTokens.surfaceRaised }]}>
                <ReceiptRow label="neighborhood" value={listing.neighborhood ?? "not listed"} divider />
                <ReceiptRow label="category" value={listing.category ?? "uncategorized"} divider />
                <ReceiptRow label="quantity" value={String(listing.quantityRemaining)} divider />
                <ReceiptRow label="verified" value={formatDate(listing.verifiedAt ?? listing.createdAt)} accent="free" />
              </View>
              <DigDeeperCard listingId={listing.id} attrs={listing.attrs} />
              {error ? <ErrorText>{error}</ErrorText> : null}
              {external ? (
                external.sourceUrl ? (
                  <ActionButton label="Open original listing" onPress={() => void Linking.openURL(external.sourceUrl!)} tone="scan" />
                ) : (
                  <View style={[styles.noticePad, { backgroundColor: colorTokens.surfaceRaised }]}>
                    <Text style={[styles.brandText, { color: colorTokens.inkMuted }]}>The original source link is unavailable for this external listing.</Text>
                  </View>
                )
              ) : claimed || listing.status === "CLAIMED" ? (
                <View style={[styles.claimedCard, { backgroundColor: colorTokens.surfaceRaised }]}>
                  <Text style={[styles.noticeTitle, { color: colorTokens.freeGreen }]}>Reserved</Text>
                  <Text style={[styles.claimedBody, { color: colorTokens.inkMuted }]}>The claim is recorded. Coordinate the pickup window and confirm handoff in the pickup room.</Text>
                  {claimId ? <ActionButton label="Open pickup coordination" onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId } })} tone="scan" /> : null}
                </View>
              ) : (
                <ActionButton label={claiming ? "Reserving…" : "Claim this find"} onPress={() => void claim()} disabled={claiming} busy={claiming} tone="free" accessibilityHint="Reserves the item and opens pickup coordination" />
              )}
            </View>
          </KeeperCard>
        ) : null}
        {listing?.debug ? <ListingInspector debug={listing.debug} listingId={listing.id} /> : null}
        {!listing && publicView ? (
          <KeeperCard tone="surface" accent="free" padding={5}>
            <View style={styles.cardStack}>
              <View style={styles.headerStack}>
                <View style={styles.chipRow}>
                  <Chip label="free" tone="free" />
                  {publicView.verdict?.verdict === "keeper" ? <Chip label="keeper" tone="keeper" /> : null}
                  {publicView.external ? <Chip label={publicView.external.sourceName} tone="scan" /> : null}
                </View>
                <Text style={[styles.title, { color: colorTokens.ink }]}>
                  {publicView.title}
                </Text>
              </View>
              <PhotoStrip photos={publicView.photos ?? []} title={publicView.title} />
              {publicView.verdict?.verdict === "keeper" ? (
                <View style={[styles.notice, { backgroundColor: colorTokens.surfaceRaised }]}>
                  <Text style={[styles.noticeTitle, { color: colorTokens.freeGreen }]}>Verified keeper</Text>
                  <Text style={[styles.noticeBody, { color: colorTokens.inkMuted }]}>{publicView.verdict.worthExplanation}</Text>
                </View>
              ) : null}
              {publicView.external ? <ExternalNotice sourceName={publicView.external.sourceName} /> : null}
              {publicView.description ? <Text style={[styles.bodyText, { color: colorTokens.inkMuted }]}>{publicView.description}</Text> : null}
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 720, width: "100%", alignSelf: "center", gap: 16 },
  photoStrip: { gap: rhythmTokens.rowGap },
  photoFrame: { width: 280, height: 210, borderRadius: radiusTokens.control, overflow: "hidden" },
  photoUnderlay: { position: "absolute", width: "100%", height: "100%" },
  photoImage: { width: "100%", height: "100%" },
  photoBadge: { position: "absolute", left: 10, top: 10 },
  digCard: {
    borderRadius: radiusTokens.control,
    padding: 14,
    gap: rhythmTokens.rowGap
  },
  digTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "800",
    fontSize: typeScaleTokens.label.size,
    letterSpacing: 0.3
  },
  titleBodyStack: { gap: rhythmTokens.titleToBody },
  markerStack: { gap: rhythmTokens.markerGap },
  digGapText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: 21
  },
  digNotes: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: 19
  },
  notice: {
    borderRadius: radiusTokens.control,
    padding: 12,
    gap: rhythmTokens.titleToBody
  },
  noticePad: { borderRadius: radiusTokens.control, padding: 14 },
  noticeTitle: { fontFamily: fontFamilyTokens.brandSans, fontWeight: "800" },
  noticeBody: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: 19
  },
  noticeCaption: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  cardStack: { gap: rhythmTokens.itemGap },
  headerStack: { gap: 7 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.chipGap },
  title: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.title.size,
    lineHeight: typeScaleTokens.title.lineHeight,
    fontWeight: "800",
    letterSpacing: -0.4
  },
  bodyText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight
  },
  brandText: { fontFamily: fontFamilyTokens.brandSans },
  receipt: {
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 4
  },
  claimedCard: {
    borderRadius: radiusTokens.control,
    padding: 14,
    gap: rhythmTokens.rowGap
  },
  claimedBody: { fontFamily: fontFamilyTokens.brandSans, lineHeight: 21 }
});
