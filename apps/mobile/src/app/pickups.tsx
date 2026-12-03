import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { fetchClaims, getSessionToken, type ParticipantClaimView } from "../lib/api";

export default function PickupsScreen() {
  const router = useRouter();
  const [claims, setClaims] = useState<ParticipantClaimView[]>([]);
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
      setClaims(await fetchClaims(token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load pickups.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <View>
          <Text style={{ color: colorTokens.ink, fontSize: 28, fontWeight: "800" }}>Pickups</Text>
          <Text style={{ color: colorTokens.inkMuted, marginTop: 6, lineHeight: 22 }}>Coordinate reserved items and confirm handoffs here.</Text>
        </View>
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {!loading && claims.length === 0 ? (
          <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 22, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
            <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700" }}>No pickups yet.</Text>
            <Text style={{ color: colorTokens.inkMuted, marginTop: 6 }}>Claim a listing, or wait for someone to claim one you posted.</Text>
          </View>
        ) : null}
        {claims.map(({ claim, listing, role }) => (
          <Pressable
            key={claim.id}
            onPress={() => router.push({ pathname: "/exchange/[claimId]", params: { claimId: claim.id } })}
            style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 8 }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={{ color: colorTokens.ink, fontSize: 20, fontWeight: "700", flex: 1 }}>{listing.title}</Text>
              <Text style={{ color: claim.status === "FULFILLED" ? colorTokens.freeGreen : colorTokens.scanCyan, fontWeight: "800" }}>{claim.status}</Text>
            </View>
            <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>
              {role === "giver" ? "You are giving this item" : "You claimed this item"}{listing.neighborhood ? ` · ${listing.neighborhood}` : ""}
            </Text>
            <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>
              Reserved {new Date(claim.createdAt).toLocaleString()}{claim.leaseExpiresAt ? ` · lease ends ${new Date(claim.leaseExpiresAt).toLocaleString()}` : ""}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
