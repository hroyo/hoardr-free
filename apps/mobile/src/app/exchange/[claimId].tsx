import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { ExchangeTurnPayload } from "@hoardr/contracts";
import { colorTokens, radiusTokens } from "@hoardr/brand";
import { cancelClaim, fetchExchange, getSessionToken, getSessionUser, postExchangeTurn, type ExchangeView } from "../../lib/api";

function formatTime(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function windowPayload(dayOffset: number, startHour: number, endHour: number): ExchangeTurnPayload {
  const startsAt = new Date();
  startsAt.setDate(startsAt.getDate() + dayOffset);
  startsAt.setHours(startHour, 0, 0, 0);
  const endsAt = new Date(startsAt);
  endsAt.setHours(endHour, 0, 0, 0);
  return {
    type: "proposal",
    priceCents: 0,
    quantity: 1,
    pickupWindow: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
    note: "Proposed from the Hoardr pickup room."
  };
}

function turnText(turn: ExchangeView["turns"][number]): string {
  const payload = turn.payload;
  if (payload.type === "text") return payload.text;
  if (payload.type === "proposal" || payload.type === "counter") {
    const window = payload.pickupWindow;
    return `${payload.type === "proposal" ? "Pickup proposed" : "Counter-proposal"}${window ? `: ${formatTime(window.startsAt)} – ${formatTime(window.endsAt)}` : ""}${payload.note ? `\n${payload.note}` : ""}`;
  }
  if (payload.type === "accept") return "Pickup window accepted.";
  if (payload.type === "handoff_confirm") return "Handoff confirmed.";
  return payload.question;
}

export default function ExchangeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ claimId: string }>();
  const claimId = typeof params.claimId === "string" ? params.claimId : "";
  const user = getSessionUser();
  const [exchange, setExchange] = useState<ExchangeView>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const token = getSessionToken();
    if (!token || !claimId) {
      setLoading(false);
      return;
    }
    try {
      setExchange(await fetchExchange(token, claimId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load pickup room.");
    } finally {
      setLoading(false);
    }
  }, [claimId]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (payload: ExchangeTurnPayload) => {
    const token = getSessionToken();
    if (!token || !claimId) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await postExchangeTurn(token, claimId, payload);
      setExchange(result.exchange);
      setMessage("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not post update.");
    } finally {
      setBusy(false);
    }
  };

  const latestOfferIndex = useMemo(() => {
    if (!exchange) return -1;
    for (let index = exchange.turns.length - 1; index >= 0; index -= 1) {
      const type = exchange.turns[index]?.payload.type;
      if (type === "proposal" || type === "counter") return index;
    }
    return -1;
  }, [exchange]);
  const latestOffer = latestOfferIndex >= 0 ? exchange?.turns[latestOfferIndex] : undefined;
  const offerAlreadyAccepted = latestOfferIndex >= 0 && exchange?.turns.slice(latestOfferIndex + 1).some((turn) => turn.payload.type === "accept");
  const canAccept = !!latestOffer && latestOffer.actorId !== user?.id && !offerAlreadyAccepted && !exchange?.handoffComplete;
  const alreadyConfirmed = !!user?.id && !!exchange?.turns.some((turn) => turn.payload.type === "handoff_confirm" && turn.actorId === user.id);

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {exchange ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colorTokens.ink, fontSize: 28, fontWeight: "800" }}>{exchange.listing.title}</Text>
              <Text style={{ color: colorTokens.scanCyan, fontSize: 13 }}>
                {exchange.role === "giver" ? "You are giving this item" : "You claimed this item"} · {exchange.claim.status}
              </Text>
              <Text style={{ color: colorTokens.inkMuted, fontSize: 13 }}>
                Exact pickup contact details stay outside this thin MVP slice; coordinate the public window here first.
              </Text>
            </View>

            {exchange.handoffComplete ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 16 }}>
                <Text style={{ color: colorTokens.freeGreen, fontSize: 18, fontWeight: "800" }}>Pickup complete</Text>
                <Text style={{ color: colorTokens.inkMuted, marginTop: 4 }}>Both participants confirmed the handoff.</Text>
              </View>
            ) : exchange.waitingForOtherHandoffConfirmation ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 16 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>Waiting for the other participant</Text>
                <Text style={{ color: colorTokens.inkMuted, marginTop: 4 }}>You confirmed the handoff. The item is fulfilled after both sides confirm.</Text>
              </View>
            ) : null}

            <View style={{ gap: 10 }}>
              {exchange.turns.length === 0 ? (
                <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
                  <Text style={{ color: colorTokens.inkMuted }}>No messages yet. Propose a pickup window or send a note.</Text>
                </View>
              ) : null}
              {exchange.turns.map((turn) => {
                const mine = turn.actorId === user?.id;
                return (
                  <View key={turn.id} style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "88%", backgroundColor: mine ? colorTokens.freeGreen : colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: mine ? 0 : 1, borderRadius: radiusTokens.card, padding: 13, gap: 5 }}>
                    <Text style={{ color: mine ? colorTokens.background : colorTokens.ink, lineHeight: 20 }}>{turnText(turn)}</Text>
                    <Text style={{ color: mine ? colorTokens.background : colorTokens.inkMuted, fontSize: 11, opacity: 0.75 }}>{mine ? "You" : exchange.role === "claimant" ? "Giver" : "Claimant"} · {formatTime(turn.createdAt)}</Text>
                  </View>
                );
              })}
            </View>

            {!exchange.handoffComplete ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 10 }}>
                <Text style={{ color: colorTokens.ink, fontWeight: "800" }}>Pickup actions</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 10, 12))} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 9, opacity: busy ? 0.45 : 1 }}>
                    <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Propose tomorrow 10–12</Text>
                  </Pressable>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 17, 19))} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 9, opacity: busy ? 0.45 : 1 }}>
                    <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Propose tomorrow 5–7pm</Text>
                  </Pressable>
                  {canAccept ? (
                    <Pressable disabled={busy} onPress={() => void send({ type: "accept", acceptedPriceCents: 0, quantity: 1 })} style={{ backgroundColor: colorTokens.scanCyan, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 9, opacity: busy ? 0.45 : 1 }}>
                      <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Accept pickup window</Text>
                    </Pressable>
                  ) : null}
                  {!alreadyConfirmed ? (
                    <Pressable disabled={busy} onPress={() => void send({ type: "handoff_confirm", confirmedAt: new Date().toISOString() })} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 9, opacity: busy ? 0.45 : 1 }}>
                      <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Confirm handoff</Text>
                    </Pressable>
                  ) : null}
                  {exchange.role === "claimant" && ["RESERVED", "CONTACTING"].includes(exchange.claim.status) ? (
                    <Pressable disabled={busy} onPress={() => void (async () => {
                      const token = getSessionToken();
                      if (!token) return;
                      setBusy(true);
                      try {
                        await cancelClaim(token, exchange.claim.id);
                        router.replace("/pickups");
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : "Could not cancel reservation.");
                      } finally {
                        setBusy(false);
                      }
                    })()} style={{ borderColor: colorTokens.dangerRed, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 12, paddingVertical: 9, opacity: busy ? 0.45 : 1 }}>
                      <Text style={{ color: colorTokens.dangerRed, fontWeight: "800" }}>Cancel reservation</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    value={message}
                    onChangeText={setMessage}
                    placeholder="Write a pickup note"
                    placeholderTextColor={colorTokens.inkPlaceholder}
                    style={{ flex: 1, color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 12, paddingVertical: 11 }}
                  />
                  <Pressable disabled={busy || message.trim().length === 0} onPress={() => void send({ type: "text", text: message.trim() })} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingHorizontal: 16, justifyContent: "center", opacity: busy || message.trim().length === 0 ? 0.45 : 1 }}>
                    {busy ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Send</Text>}
                  </Pressable>
                </View>
              </View>
            ) : null}
          </>
        ) : null}
        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}
        {!loading && !exchange && !error ? <Text style={{ color: colorTokens.dangerRed }}>Pickup room not found.</Text> : null}
      </ScrollView>
    </View>
  );
}
