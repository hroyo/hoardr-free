import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard } from "@hoardr/ui";
import { fetchClaims, getSessionToken, type ParticipantClaimView } from "@/lib/api";
import { readCache, writeCache } from "@/lib/app-cache";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

function claimTone(status: string): "free" | "scan" | "danger" | "muted" {
  if (status === "FULFILLED") return "free";
  if (status === "DISPUTED" || status === "FAILED") return "danger";
  if (status === "RELEASED") return "muted";
  return "scan";
}

export default function PickupsScreen() {
  const router = useRouter();
  const [claims, setClaims] = useState<ParticipantClaimView[]>(() => readCache("claims") ?? []);
  const [loading, setLoading] = useState(() => readCache("claims") === undefined);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const token = getSessionToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setError(undefined);
    try {
      const next = await fetchClaims();
      setClaims(next);
      writeCache("claims", next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load pickups.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {!loading && claims.length === 0 ? (
          <NativeEmptyState
            title="No pickups yet."
            description="Claim a listing, or wait for someone to claim one you posted. Pickup windows and handoff receipts land here."
            systemImage="shippingbox"
          />
        ) : null}
        {claims.map(({ claim, listing, role }) => (
          <Pressable
            key={claim.id}
            accessibilityRole="button"
            accessibilityLabel={`${listing.title}, ${claim.status}. ${role === "giver" ? "You are giving this item" : "You claimed this item"}`}
            accessibilityHint="Opens pickup coordination"
            onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId: claim.id } })}
            style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
          >
            <KeeperCard tone="surface" padding={4}>
              <View style={{ gap: 9 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: 20, lineHeight: 25, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
                  <Chip label={claim.status.toLowerCase()} tone={claimTone(claim.status)} />
                </View>
                <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size }}>
                  {role === "giver" ? "You are giving this item" : "You claimed this item"}{listing.neighborhood ? ` · ${listing.neighborhood}` : ""}
                </Text>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                  Reserved {new Date(claim.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                  {claim.leaseExpiresAt ? ` · lease ends ${new Date(claim.leaseExpiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
                </Text>
              </View>
            </KeeperCard>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
