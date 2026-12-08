import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard } from "@hoardr/ui";
import { fetchNotifications, markNotificationRead, type NotificationView } from "@/lib/api";
import { useCacheValues, writeCache } from "@/lib/app-cache";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

function formatTime(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

type NotificationTarget =
  | { pathname: "/listing/[id]"; params: { id: string } }
  | { pathname: "/exchange/[claimId]"; params: { claimId: string } }
  | { pathname: "/wants" }
  | { pathname: "/pickups" };

function targetFor(notification: NotificationView): NotificationTarget | undefined {
  const data = notification.dataJson ?? {};
  const claimId = typeof data.claimId === "string" ? data.claimId : undefined;
  const listingId = typeof data.listingId === "string" ? data.listingId : undefined;
  switch (notification.type) {
    case "demand.match_alerted":
      return listingId ? { pathname: "/listing/[id]", params: { id: listingId } } : { pathname: "/wants" };
    case "transactions.exchange_turn_posted":
    case "transactions.exchange_reported":
    case "transactions.pickup_details_updated":
      return claimId ? { pathname: "/exchange/[claimId]", params: { claimId } } : { pathname: "/pickups" };
    case "transactions.claim_reserved":
    case "transactions.claim_released":
    case "transactions.lease_expired":
      return { pathname: "/pickups" };
    default:
      return claimId ? { pathname: "/exchange/[claimId]", params: { claimId } } : undefined;
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const notifications = useCacheValues("notifications") ?? [];
  const [loading, setLoading] = useState(() => notifications.length === 0);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const next = await fetchNotifications();
      writeCache("notifications", next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const open = async (notification: NotificationView) => {
    if (notification.status === "unread") {
      writeCache("notifications", notifications.map((entry) => entry.id === notification.id ? { ...entry, status: "read" as const } : entry));
      markNotificationRead(notification.id).catch(() => {
        // Read state is additive; the next refresh reconciles if the call fails.
      });
    }
    const target = targetFor(notification);
    if (target) router.push(target as never);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {!loading && notifications.length === 0 && !error ? (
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
              onPress={() => void open(notification)}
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
      </ScrollView>
    </View>
  );
}
