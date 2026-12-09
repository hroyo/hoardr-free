import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchClaims, fetchNotifications, markNotificationRead, type NotificationView, type ParticipantClaimView } from "@/lib/api";
import { useCacheValues, writeCache } from "@/lib/app-cache";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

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
        style={{
          flex: 1,
          minHeight: 36,
          borderRadius: radiusTokens.control,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 6,
          backgroundColor: active ? colorTokens.surfaceRaised : "transparent"
        }}
      >
        <Text style={{ color: active ? colorTokens.ink : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: active ? "800" : "600", fontSize: typeScaleTokens.label.size }}>
          {label}
        </Text>
        {key === "alerts" && unreadCount > 0 ? (
          <View style={{ backgroundColor: colorTokens.scanCyan, borderRadius: radiusTokens.chip, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }}>
            <Text style={{ color: colorTokens.background, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontWeight: "800" }}>{unreadCount}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: "row", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, padding: 3 }}>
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
      style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
    >
      <KeeperCard tone="surface" padding={4}>
        <View style={{ gap: 9 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
            <Chip label={claim.status.toLowerCase()} tone={claimTone(claim.status)} />
          </View>
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size }}>
            {role === "giver" ? "You are giving this item" : "You claimed this item"}{listing.neighborhood ? ` · ${listing.neighborhood}` : ""}
          </Text>
          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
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
export default function InboxScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ segment?: string }>();
  const [segment, setSegment] = useState<"pickups" | "alerts">(params.segment === "alerts" ? "alerts" : "pickups");
  const claims = useCacheValues("claims") ?? [];
  const notifications = useCacheValues("notifications") ?? [];
  const [loading, setLoading] = useState(false);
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
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const refresh = () => {
  const colorTokens = useColorTokens();
    setLoading(true);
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
  const emptyPickups = !loading && activeClaims.length === 0;
  const emptyAlerts = !loading && notifications.length === 0;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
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
            {!loading && claims.length > activeClaims.length ? (
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, textAlign: "center" }}>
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
                  style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
                >
                  <KeeperCard tone={unread ? "raised" : "surface"} accent={unread ? "scan" : undefined} padding={4}>
                    <View style={{ gap: 5 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        {unread ? <View style={{ width: 8, height: 8, borderRadius: radiusTokens.chip, backgroundColor: colorTokens.scanCyan }} /> : null}
                        <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: unread ? "800" : "600", flex: 1, fontSize: typeScaleTokens.body.size }}>{notification.title}</Text>
                        <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>{formatTime(notification.createdAt)}</Text>
                      </View>
                      <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>{notification.body}</Text>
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
