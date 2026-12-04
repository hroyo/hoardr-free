import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { fetchNotifications, getSessionToken, markNotificationRead, type NotificationView } from "../lib/api";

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
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const token = getSessionToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setError(undefined);
    try {
      setNotifications(await fetchNotifications(token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const open = async (notification: NotificationView) => {
    const token = getSessionToken();
    if (token && notification.status === "unread") {
      setNotifications((current) => current.map((entry) => entry.id === notification.id ? { ...entry, status: "read" } : entry));
      markNotificationRead(token, notification.id).catch(() => {
        // Read state is additive; the next refresh reconciles if the call fails.
      });
    }
    const target = targetFor(notification);
    if (target) router.push(target as never);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <View>
          <Text style={{ color: colorTokens.ink, fontSize: 28, fontWeight: "800" }}>Notifications</Text>
          <Text style={{ color: colorTokens.inkMuted, marginTop: 6, lineHeight: 22 }}>Match alerts, pickup coordination, and reservation events — nothing else.</Text>
        </View>
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {!loading && notifications.length === 0 && !error ? (
          <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 22, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
            <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700" }}>All quiet.</Text>
            <Text style={{ color: colorTokens.inkMuted, marginTop: 6 }}>When your agent finds a match or a pickup moves, the receipt lands here.</Text>
          </View>
        ) : null}
        {notifications.map((notification) => {
          const unread = notification.status === "unread";
          return (
            <Pressable
              key={notification.id}
              onPress={() => void open(notification)}
              style={{ backgroundColor: unread ? colorTokens.surfaceRaised : colorTokens.surface, borderRadius: radiusTokens.card, padding: 16, borderWidth: 1, borderColor: unread ? colorTokens.borderStrong : colorTokens.borderSubtle, gap: 4 }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {unread ? <View style={{ width: 8, height: 8, borderRadius: radiusTokens.chip, backgroundColor: colorTokens.scanCyan }} /> : null}
                <Text style={{ color: colorTokens.ink, fontWeight: unread ? "800" : "600", flex: 1 }}>{notification.title}</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: 12 }}>{formatTime(notification.createdAt)}</Text>
              </View>
              <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>{notification.body}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
