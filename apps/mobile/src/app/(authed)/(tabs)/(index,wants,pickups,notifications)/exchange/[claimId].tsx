import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { colorTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import * as Network from "expo-network";
import { enqueueExchangeMessage, listExchangeOutbox } from "@/lib/exchange-outbox";
import { useAuthSession } from "@/lib/auth-session";
import {
  cancelClaim,
  fetchExchange,
  postExchangeTurn,
  updatePickupDetails,
  type ClientExchangeTurnPayload,
  type ExchangeReportReason,
  type ExchangeView
} from "@/lib/api";

function formatTime(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function leaseCountdown(leaseExpiresAt: string): { label: string; expired: boolean } {
  const ms = new Date(leaseExpiresAt).getTime() - Date.now();
  if (ms <= 0) return { label: "reservation expired", expired: true };
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return { label: `reservation expires in ${Math.max(1, minutes)} min`, expired: false };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { label: `reservation expires in ${hours}h`, expired: false };
  const days = Math.floor(hours / 24);
  return { label: `reservation expires in ${days}d`, expired: false };
}

function windowPayload(dayOffset: number, startHour: number, endHour: number): ClientExchangeTurnPayload {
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

const reportReasonLabels: Record<ExchangeReportReason, string> = {
  no_show: "No show",
  item_gone: "Item gone",
  item_not_as_described: "Not as described",
  other: "Other"
};

function turnText(turn: ExchangeView["turns"][number]): string {
  const payload = turn.payload;
  if (payload.type === "text") return payload.text;
  if (payload.type === "proposal" || payload.type === "counter") {
    const window = payload.pickupWindow;
    return `${payload.type === "proposal" ? "Pickup proposed" : "Counter-proposal"}${window ? `: ${formatTime(window.startsAt)} – ${formatTime(window.endsAt)}` : ""}${payload.note ? `\n${payload.note}` : ""}`;
  }
  if (payload.type === "accept") return "Pickup window accepted.";
  if (payload.type === "handoff_confirm") return "Handoff confirmed.";
  if (payload.type === "pickup_details") {
    // Redacted payloads omit the exact text before acceptance — never render it.
    return typeof payload.pickupDetails === "string"
      ? `Pickup details:\n${payload.pickupDetails}`
      : "Pickup details were updated.";
  }
  if (payload.type === "report") {
    return `Problem reported: ${reportReasonLabels[payload.reason] ?? payload.reason}${payload.text ? `\n${payload.text}` : ""}`;
  }
  return payload.question;
}

function chipStyle(active?: boolean) {
  return {
    borderColor: active ? colorTokens.scanCyan : colorTokens.borderSubtle,
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 12,
    paddingVertical: 9
  } as const;
}

export default function ExchangeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ claimId: string }>();
  const claimId = typeof params.claimId === "string" ? params.claimId : "";
  const { user } = useAuthSession();
  const [exchange, setExchange] = useState<ExchangeView>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [detailsDraft, setDetailsDraft] = useState("");
  const [detailsEditing, setDetailsEditing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ExchangeReportReason>();
  const [reportText, setReportText] = useState("");
  const [reportConfirming, setReportConfirming] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  const load = useCallback(async () => {
    if (!claimId) {
      setLoading(false);
      return;
    }
    try {
      setExchange(await fetchExchange(claimId));
      if (user?.id) setPendingOutboxCount((await listExchangeOutbox(user.id, claimId)).length);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load pickup room.");
    } finally {
      setLoading(false);
    }
  }, [claimId, user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (payload: ClientExchangeTurnPayload) => {
    if (!claimId) return;
    if (payload.type === "text" && user?.id) {
      const network = await Network.getNetworkStateAsync().catch(() => undefined);
      if (network && network.isConnected === false) {
        const idempotencyKey = `mobile-exchange-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        await enqueueExchangeMessage({ id: idempotencyKey, accountId: user.id, claimId, payload, idempotencyKey });
        setPendingOutboxCount((count) => count + 1);
        setMessage("");
        setError("Offline — this note is pending and will send once, in order, when connection returns.");
        return;
      }
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await postExchangeTurn(claimId, payload);
      setExchange(result.exchange);
      setMessage("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not post update.");
    } finally {
      setBusy(false);
    }
  };

  const savePickupDetails = async () => {
    if (!claimId) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await updatePickupDetails(claimId, detailsDraft.trim());
      setExchange(result.exchange);
      setDetailsEditing(false);
      setDetailsDraft("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save pickup details.");
    } finally {
      setBusy(false);
    }
  };

  const submitReport = async () => {
    if (!reportReason) return;
    if (!reportConfirming) {
      setReportConfirming(true);
      return;
    }
    await send({
      type: "report",
      reason: reportReason,
      ...(reportText.trim() ? { text: reportText.trim().slice(0, 500) } : {})
    });
    setReportOpen(false);
    setReportReason(undefined);
    setReportText("");
    setReportConfirming(false);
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

  const claimStatus = exchange?.claim.status;
  const disputed = claimStatus === "DISPUTED";
  const terminal = !!claimStatus && ["FULFILLED", "RELEASED", "FAILED", "DISPUTED"].includes(claimStatus);
  const lease = exchange?.leaseExpiresAt ? leaseCountdown(exchange.leaseExpiresAt) : undefined;
  const leaseActive = !!lease && !lease.expired && !!claimStatus && ["RESERVED", "CONTACTING"].includes(claimStatus);
  const leaseExpired = (!!lease?.expired || claimStatus === "RELEASED") && !exchange?.handoffComplete && !disputed;

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {exchange ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.title.size, fontWeight: "800" }}>{exchange.listing.title}</Text>
              <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.caption.size }}>
                {exchange.role === "giver" ? "You are giving this item" : "You claimed this item"} · {exchange.claim.status}
              </Text>
            </View>

            {leaseActive && lease ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>Reserved · {lease.label}</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, marginTop: 3 }}>Agree on a pickup window before the reservation lapses.</Text>
              </View>
            ) : null}
            {leaseExpired ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
                <Text style={{ color: colorTokens.dangerRed, fontWeight: "800" }}>Reservation released</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, marginTop: 3 }}>This reservation expired or was canceled, and the item is available again.</Text>
              </View>
            ) : null}

            {disputed ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 16, borderWidth: 1, borderColor: colorTokens.dangerRed, gap: 4 }}>
                <Text style={{ color: colorTokens.dangerRed, fontSize: typeScaleTokens.headline.size, fontWeight: "800" }}>Exchange disputed</Text>
                <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>A problem was reported in this exchange. The thread is closed and the reservation is released while the report is reviewed.</Text>
              </View>
            ) : null}

            {exchange.handoffComplete ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 16 }}>
                <Text style={{ color: colorTokens.freeGreen, fontSize: typeScaleTokens.headline.size, fontWeight: "800" }}>Pickup complete</Text>
                <Text style={{ color: colorTokens.inkMuted, marginTop: 4 }}>Both participants confirmed the handoff.</Text>
              </View>
            ) : exchange.waitingForOtherHandoffConfirmation ? (
              <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 16 }}>
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "800" }}>Waiting for the other person to confirm</Text>
                <Text style={{ color: colorTokens.inkMuted, marginTop: 4 }}>You confirmed the handoff. The item is fulfilled after both sides confirm.</Text>
              </View>
            ) : null}

            {exchange.pickupDetailsRevealed && exchange.pickupDetails ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 16, borderWidth: 1, borderColor: colorTokens.freeGreen, gap: 4 }}>
                <Text style={{ color: colorTokens.freeGreen, fontWeight: "800" }}>Pickup details</Text>
                <Text style={{ color: colorTokens.ink, lineHeight: 21 }}>{exchange.pickupDetails}</Text>
              </View>
            ) : !exchange.handoffComplete && !disputed ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 16, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 4 }}>
                <Text style={{ color: colorTokens.inkMuted, fontWeight: "700" }}>Pickup details locked</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, lineHeight: 19 }}>Exact pickup details unlock after a pickup window is accepted.</Text>
              </View>
            ) : null}

            {exchange.role === "giver" && !terminal ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 16, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 10 }}>
                <Text style={{ color: colorTokens.ink, fontWeight: "800" }}>Exact pickup details</Text>
                <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, lineHeight: 19 }}>
                  You control these as the giver. They stay hidden from the claimant until a pickup window is accepted.
                </Text>
                {detailsEditing ? (
                  <>
                    <TextInput
                      value={detailsDraft}
                      onChangeText={(value) => setDetailsDraft(value.slice(0, 1000))}
                      placeholder="e.g. 123 Pine St, porch box, ring the bell"
                      placeholderTextColor={colorTokens.inkPlaceholder}
                      multiline
                      style={{ color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 12, paddingVertical: 11, minHeight: 76, textAlignVertical: "top" }}
                    />
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable disabled={busy || detailsDraft.trim().length === 0} onPress={() => void savePickupDetails()} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingHorizontal: 16, paddingVertical: 10, opacity: busy || detailsDraft.trim().length === 0 ? 0.45 : 1 }}>
                        <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Save details</Text>
                      </Pressable>
                      <Pressable onPress={() => { setDetailsEditing(false); setDetailsDraft(""); }} style={{ ...chipStyle(), justifyContent: "center" }}>
                        <Text style={{ color: colorTokens.inkMuted, fontWeight: "700" }}>Cancel</Text>
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <Pressable onPress={() => { setDetailsDraft(exchange.pickupDetails ?? ""); setDetailsEditing(true); }} style={{ alignSelf: "flex-start", ...chipStyle(true) }}>
                    <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>{exchange.pickupDetails ? "Update pickup details" : "Set pickup details"}</Text>
                  </Pressable>
                )}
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
                    <Text style={{ color: mine ? colorTokens.background : colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, opacity: 0.75 }}>{mine ? "You" : exchange.role === "claimant" ? "Giver" : "Claimant"} · {formatTime(turn.createdAt)}</Text>
                  </View>
                );
              })}
            </View>

            {!terminal ? (
              <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 10 }}>
                <Text style={{ color: colorTokens.ink, fontWeight: "800" }}>Pickup actions</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 10, 12))} style={{ ...chipStyle(), opacity: busy ? 0.45 : 1 }}>
                    <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>Propose tomorrow 10–12</Text>
                  </Pressable>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 17, 19))} style={{ ...chipStyle(), opacity: busy ? 0.45 : 1 }}>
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
                      setBusy(true);
                      try {
                        await cancelClaim(exchange.claim.id);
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

                {reportOpen ? (
                  <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: colorTokens.borderSubtle, paddingTop: 12 }}>
                    <Text style={{ color: colorTokens.ink, fontWeight: "700" }}>What went wrong?</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {(Object.keys(reportReasonLabels) as ExchangeReportReason[]).map((reason) => (
                        <Pressable key={reason} onPress={() => { setReportReason(reason); setReportConfirming(false); }} style={chipStyle(reportReason === reason)}>
                          <Text style={{ color: reportReason === reason ? colorTokens.scanCyan : colorTokens.inkMuted, fontWeight: "700" }}>{reportReasonLabels[reason]}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      value={reportText}
                      onChangeText={(value) => setReportText(value.slice(0, 500))}
                      placeholder="Optional details (max 500 characters)"
                      placeholderTextColor={colorTokens.inkPlaceholder}
                      multiline
                      style={{ color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 12, paddingVertical: 11, minHeight: 64, textAlignVertical: "top" }}
                    />
                    {reportConfirming ? (
                      <Text style={{ color: colorTokens.dangerRed, fontSize: typeScaleTokens.caption.size, lineHeight: 19 }}>
                        Reporting closes this exchange and releases the reservation. Press confirm again to file the report.
                      </Text>
                    ) : null}
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable disabled={busy || !reportReason} onPress={() => void submitReport()} style={{ borderColor: colorTokens.dangerRed, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 16, paddingVertical: 10, opacity: busy || !reportReason ? 0.45 : 1 }}>
                        <Text style={{ color: colorTokens.dangerRed, fontWeight: "800" }}>{reportConfirming ? "Confirm report" : "Send report"}</Text>
                      </Pressable>
                      <Pressable onPress={() => { setReportOpen(false); setReportReason(undefined); setReportText(""); setReportConfirming(false); }} style={{ ...chipStyle(), justifyContent: "center" }}>
                        <Text style={{ color: colorTokens.inkMuted, fontWeight: "700" }}>Cancel</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable onPress={() => setReportOpen(true)} style={{ alignSelf: "flex-start" }}>
                    <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size, textDecorationLine: "underline" }}>Report a problem</Text>
                  </Pressable>
                )}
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
