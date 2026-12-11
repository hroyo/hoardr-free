import { useCallback, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchClaims, fetchNotifications, markNotificationRead, type NotificationView, type ParticipantClaimView } from "@/lib/api";
import { useCacheValues, writeCache } from "@/lib/app-cache";
import { ErrorText } from "@/components/ui/Controls";
import { NativeEmptyState } from "@/components/ui/NativeEmptyState";

function claimTone(status: string): "free" | "scan" | "danger" | "muted" {
  if (status === "FULFILLED") return "free";
  if (status === "DISPUTED" || status === "FAILED") return "danger";
  if (status === "RELEASED") return "muted";
  return "scan";
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

type NotificationTarget =
  | { pathname: "/listing/[id]"; params: { id: string } }
  | { pathname: "/exchange/[claimId]"; params: { claimId: string } }
  | { pathname: "/projects" }
  | { pathname: "/inbox" };

function targetFor(notification: NotificationView): NotificationTarget | undefined {
  const data = notification.dataJson ?? {};
  const claimId = typeof data.claimId === "string" ? data.claimId : undefined;
  const listingId = typeof data.listingId === "string" ? data.listingId : undefined;
  switch (notification.type) {
    case "demand.match_alerted":
      return listingId ? { pathname: "/listing/[id]", params: { id: listingId } } : { pathname: "/projects" };
    case "transactions.exchange_turn_posted":
    case "transactions.exchange_reported":
    case "transactions.pickup_details_updated":
      return claimId ? { pathname: "/exchange/[claimId]", params: { claimId } } : { pathname: "/inbox" };
    case "transactions.claim_reserved":
    case "transactions.claim_released":
    case "transactions.lease_expired":
      return { pathname: "/inbox" };
    default:
      return claimId ? { pathname: "/exchange/[claimId]", params: { claimId } } : undefined;
  }
}

function SegmentControl({ segment, onChange, unreadCount }: { segment: "pickups" | "alerts"; onChange: (next: "pickups" | "alerts") => void; unreadCount: number }) {
  const colorTokens = useColorTokens();
  const option = (key: "pickups" | "alerts", label: string) => {
    const active = segment === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${label} segment`}
        onPress={() => onChange(key)}
        style={[styles.segmentOption, { backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }]}
      >
        <Text style={[styles.segmentLabel, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>
          {label}
        </Text>
        {key === "alerts" && unreadCount > 0 ? (
          <View style={[styles.segmentBadge, { backgroundColor: colorTokens.scanCyan }]}>
            <Text style={[styles.segmentBadgeText, { color: colorTokens.onScanCyan }]}>{unreadCount}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  };
  return (
    <View style={[styles.segmentTrack, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
      {option("pickups", "Pickups")}
      {option("alerts", "Alerts")}
    </View>
  );
}

function ClaimCard({ item, onPress }: { item: ParticipantClaimView; onPress: () => void }) {
  const colorTokens = useColorTokens();
  const { claim, listing, role } = item;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${listing.title}, ${claim.status}. ${role === "giver" ? "You are giving this item" : "You claimed this item"}`}
      accessibilityHint="Opens pickup coordination"
      onPress={onPress}
      pressScale={motionTokens.pressedScaleCard}
    >
      <KeeperCard tone="surface" padding={4}>
        <View style={styles.claimBody}>
          <View style={styles.cardTitleRow}>
            <Text style={[styles.cardTitle, { color: colorTokens.ink }]}>{listing.title}</Text>
            <Chip label={claim.status.toLowerCase()} tone={claimTone(claim.status)} />
          </View>
          <Text style={[styles.cardRole, { color: colorTokens.scanCyan }]}>
            {role === "giver" ? "You are giving this item" : "You claimed this item"}{listing.neighborhood ? ` · ${listing.neighborhood}` : ""}
          </Text>
          <Text style={[styles.cardMeta, { color: colorTokens.inkMuted }]}>
            Reserved {formatTime(claim.createdAt)}
            {claim.leaseExpiresAt ? ` · lease ends ${formatTime(claim.leaseExpiresAt)}` : ""}
          </Text>
        </View>
      </KeeperCard>
    </Pressable>
  );
}

/** Tab 3 — Inbox. Pickups and alerts are one operational queue: things waiting
 * on you. The segmented control switches between active handoffs and the
 * receipt stream without splitting two sparse tabs. */
export default function InboxPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ segment?: string }>();
  const [segment, setSegment] = useState<"pickups" | "alerts">(params.segment === "alerts" ? "alerts" : "pickups");
  const claims = useCacheValues("claims") ?? [];
  const notifications = useCacheValues("notifications") ?? [];
  const [settled, setSettled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const unreadCount = notifications.filter((notification) => notification.status === "unread").length;

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const [nextClaims, nextNotifications] = await Promise.all([
        fetchClaims().catch(() => [] as ParticipantClaimView[]),
        fetchNotifications().catch(() => [] as NotificationView[])
      ]);
      writeCache("claims", nextClaims);
      writeCache("notifications", nextNotifications);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load inbox.");
    } finally {
      setSettled(true);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const refresh = () => {
    setRefreshing(true);
    void load();
  };

  const openNotification = async (notification: NotificationView) => {
    if (notification.status === "unread") {
      writeCache("notifications", notifications.map((entry) => entry.id === notification.id ? { ...entry, status: "read" as const } : entry));
      markNotificationRead(notification.id).catch(() => {
        // Read state is additive; the next refresh reconciles if the call fails.
      });
    }
    const target = targetFor(notification);
    if (target) router.push(target as never);
  };

  const activeClaims = claims.filter(({ claim }) => claim.status !== "RELEASED" && claim.status !== "FULFILLED" && claim.status !== "FAILED");
  const loading = !settled && claims.length === 0 && notifications.length === 0;
  const emptyPickups = settled && activeClaims.length === 0;
  const emptyAlerts = settled && notifications.length === 0;

  return (
    <View style={styles.flex}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
      >
        <SegmentControl segment={segment} onChange={setSegment} unreadCount={unreadCount} />
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {segment === "pickups" ? (
          <>
            {emptyPickups ? (
              <NativeEmptyState
                title="No pickups yet."
                description="Claim a listing, or wait for someone to claim one you posted. Pickup windows and handoff receipts land here."
                systemImage="shippingbox"
              />
            ) : null}
            {activeClaims.map((item) => (
              <ClaimCard key={item.claim.id} item={item} onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId: item.claim.id } })} />
            ))}
            {claims.length > activeClaims.length ? (
              <Text style={[styles.archiveNote, { color: colorTokens.inkMuted }]}>
                {claims.length - activeClaims.length} completed handoff{claims.length - activeClaims.length === 1 ? "" : "s"} archived
              </Text>
            ) : null}
          </>
        ) : (
          <>
            {emptyAlerts ? (
              <NativeEmptyState
                title="All quiet."
                description="When your agent finds a match or a pickup moves, the receipt lands here. Nothing else does."
                systemImage="bell"
              />
            ) : null}
            {notifications.map((notification) => {
              const unread = notification.status === "unread";
              return (
                <Pressable
                  key={notification.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${unread ? "Unread receipt. " : ""}${notification.title}. ${notification.body}`}
                  accessibilityHint="Opens the related find or pickup"
                  onPress={() => void openNotification(notification)}
                  pressScale={motionTokens.pressedScaleCard}
                >
                  <KeeperCard tone={unread ? "raised" : "surface"} accent={unread ? "scan" : undefined} padding={4}>
                    <View style={styles.notifBody}>
                      <View style={styles.notifRow}>
                        {unread ? <View style={[styles.unreadDot, { backgroundColor: colorTokens.scanCyan }]} /> : null}
                        <Text style={[styles.notifTitle, { color: colorTokens.ink, fontWeight: unread ? "800" : "600" }]}>{notification.title}</Text>
                        <Text style={[styles.notifTime, { color: colorTokens.inkMuted }]}>{formatTime(notification.createdAt)}</Text>
                      </View>
                      <Text style={[styles.notifBodyText, { color: colorTokens.inkMuted }]}>{notification.body}</Text>
                    </View>
                  </KeeperCard>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.cardGap },
  segmentTrack: { flexDirection: "row", borderWidth: 1, borderRadius: radiusTokens.control, padding: 3 },
  segmentOption: {
    flex: 1,
    minHeight: 36,
    borderRadius: radiusTokens.control,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: rhythmTokens.chipGap
  },
  segmentLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.label.size
  },
  segmentBadge: {
    borderRadius: radiusTokens.chip,
    minWidth: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5
  },
  segmentBadgeText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "800"
  },
  claimBody: { gap: 9 },
  cardTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: rhythmTokens.cardGap },
  cardTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    lineHeight: typeScaleTokens.headline.lineHeight,
    fontWeight: "700",
    flex: 1
  },
  cardRole: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  cardMeta: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  archiveNote: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    textAlign: "center"
  },
  notifBody: { gap: 5 },
  notifRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.markerGap },
  unreadDot: { width: 8, height: 8, borderRadius: radiusTokens.chip },
  notifTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    flex: 1,
    fontSize: typeScaleTokens.body.size
  },
  notifTime: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  notifBodyText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight
  }
});
