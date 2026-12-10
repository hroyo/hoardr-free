import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useLocalSearchParams, useRouter } from "expo-router";
import { motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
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

export default function ExchangePage() {
  const colorTokens = useColorTokens();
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
    <View style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.listContent}>
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
        {exchange ? (
          <>
            <View style={styles.headerStack}>
              <Text style={[styles.title, { color: colorTokens.ink }]}>{exchange.listing.title}</Text>
              <Text style={[styles.captionText, { color: colorTokens.scanCyan }]}>
                {exchange.role === "giver" ? "You are giving this item" : "You claimed this item"} · {exchange.claim.status}
              </Text>
            </View>

            {leaseActive && lease ? (
              <View style={[styles.banner, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.bannerTitle, { color: colorTokens.scanCyan }]}>Reserved · {lease.label}</Text>
                <Text style={[styles.bannerBody, { color: colorTokens.inkMuted }]}>Agree on a pickup window before the reservation lapses.</Text>
              </View>
            ) : null}
            {leaseExpired ? (
              <View style={[styles.banner, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.bannerTitle, { color: colorTokens.dangerRed }]}>Reservation released</Text>
                <Text style={[styles.bannerBody, { color: colorTokens.inkMuted }]}>This reservation expired or was canceled, and the item is available again.</Text>
              </View>
            ) : null}

            {disputed ? (
              <View style={[styles.card, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.dangerRed }]}>
                <Text style={[styles.cardTitle, { color: colorTokens.dangerRed }]}>Exchange disputed</Text>
                <Text style={[styles.cardBodyText, { color: colorTokens.inkMuted }]}>A problem was reported in this exchange. The thread is closed and the reservation is released while the report is reviewed.</Text>
              </View>
            ) : null}

            {exchange.handoffComplete ? (
              <View style={[styles.card, styles.cardNoGap, { backgroundColor: colorTokens.surfaceRaised }]}>
                <Text style={[styles.cardTitle, { color: colorTokens.freeGreen }]}>Pickup complete</Text>
                <Text style={[styles.cardFoot, { color: colorTokens.inkMuted }]}>Both participants confirmed the handoff.</Text>
              </View>
            ) : exchange.waitingForOtherHandoffConfirmation ? (
              <View style={[styles.card, styles.cardNoGap, { backgroundColor: colorTokens.surfaceRaised }]}>
                <Text style={[styles.cardTitleSmall, { color: colorTokens.scanCyan }]}>Waiting for the other person to confirm</Text>
                <Text style={[styles.cardFoot, { color: colorTokens.inkMuted }]}>You confirmed the handoff. The item is fulfilled after both sides confirm.</Text>
              </View>
            ) : null}

            {exchange.pickupDetailsRevealed && exchange.pickupDetails ? (
              <View style={[styles.card, { backgroundColor: colorTokens.surface, borderColor: colorTokens.freeGreen }]}>
                <Text style={[styles.cardTitleSmall, { color: colorTokens.freeGreen }]}>Pickup details</Text>
                <Text style={[styles.detailsText, { color: colorTokens.ink }]}>{exchange.pickupDetails}</Text>
              </View>
            ) : !exchange.handoffComplete && !disputed ? (
              <View style={[styles.card, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.lockedTitle, { color: colorTokens.inkMuted }]}>Pickup details locked</Text>
                <Text style={[styles.lockedBody, { color: colorTokens.inkMuted }]}>Exact pickup details unlock after a pickup window is accepted.</Text>
              </View>
            ) : null}

            {exchange.role === "giver" && !terminal ? (
              <View style={[styles.card, styles.cardRows, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.cardTitleSmall, { color: colorTokens.ink }]}>Exact pickup details</Text>
                <Text style={[styles.lockedBody, { color: colorTokens.inkMuted }]}>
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
                      style={[styles.detailsInput, { color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle }]}
                    />
                    <View style={styles.actionRow}>
                      <Pressable disabled={busy || detailsDraft.trim().length === 0} onPress={() => void savePickupDetails()} style={[styles.solidButton, { backgroundColor: colorTokens.freeGreen, opacity: busy || detailsDraft.trim().length === 0 ? motionTokens.disabledOpacity : 1 }]}>
                        <Text style={[styles.solidButtonText, { color: colorTokens.onFreeGreen }]}>Save details</Text>
                      </Pressable>
                      <Pressable onPress={() => { setDetailsEditing(false); setDetailsDraft(""); }} style={[styles.chip, styles.chipCenter, { borderColor: colorTokens.borderSubtle }]}>
                        <Text style={[styles.chipText, { color: colorTokens.inkMuted }]}>Cancel</Text>
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <Pressable onPress={() => { setDetailsDraft(exchange.pickupDetails ?? ""); setDetailsEditing(true); }} style={[styles.chip, styles.chipSelfStart, { borderColor: colorTokens.scanCyan }]}>
                    <Text style={[styles.chipText, { color: colorTokens.scanCyan }]}>{exchange.pickupDetails ? "Update pickup details" : "Set pickup details"}</Text>
                  </Pressable>
                )}
              </View>
            ) : null}

            <View style={styles.turnStack}>
              {exchange.turns.length === 0 ? (
                <View style={[styles.card, styles.cardWide, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
                  <Text style={{ color: colorTokens.inkMuted }}>No messages yet. Propose a pickup window or send a note.</Text>
                </View>
              ) : null}
              {exchange.turns.map((turn) => {
                const mine = turn.actorId === user?.id;
                return (
                  <View key={turn.id} style={[styles.turn, {
                    alignSelf: mine ? "flex-end" : "flex-start",
                    backgroundColor: mine ? colorTokens.freeGreen : colorTokens.surface,
                    borderColor: colorTokens.borderSubtle,
                    borderWidth: mine ? 0 : 1
                  }]}>
                    <Text style={[styles.turnText, { color: mine ? colorTokens.background : colorTokens.ink }]}>{turnText(turn)}</Text>
                    <Text style={[styles.turnMeta, { color: mine ? colorTokens.background : colorTokens.inkMuted }]}>{mine ? "You" : exchange.role === "claimant" ? "Giver" : "Claimant"} · {formatTime(turn.createdAt)}</Text>
                  </View>
                );
              })}
            </View>

            {!terminal ? (
              <View style={[styles.card, styles.cardActions, styles.cardRows, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.cardTitleSmall, { color: colorTokens.ink }]}>Pickup actions</Text>
                <View style={styles.chipRow}>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 10, 12))} style={[styles.chip, { borderColor: colorTokens.borderSubtle, opacity: busy ? motionTokens.disabledOpacity : 1 }]}>
                    <Text style={[styles.chipText, { color: colorTokens.scanCyan }]}>Propose tomorrow 10–12</Text>
                  </Pressable>
                  <Pressable disabled={busy} onPress={() => void send(windowPayload(1, 17, 19))} style={[styles.chip, { borderColor: colorTokens.borderSubtle, opacity: busy ? motionTokens.disabledOpacity : 1 }]}>
                    <Text style={[styles.chipText, { color: colorTokens.scanCyan }]}>Propose tomorrow 5–7pm</Text>
                  </Pressable>
                  {canAccept ? (
                    <Pressable disabled={busy} onPress={() => void send({ type: "accept", acceptedPriceCents: 0, quantity: 1 })} style={[styles.chip, { backgroundColor: colorTokens.scanCyan, borderColor: colorTokens.scanCyan, opacity: busy ? motionTokens.disabledOpacity : 1 }]}>
                      <Text style={[styles.solidButtonText, { color: colorTokens.onScanCyan }]}>Accept pickup window</Text>
                    </Pressable>
                  ) : null}
                  {!alreadyConfirmed ? (
                    <Pressable disabled={busy} onPress={() => void send({ type: "handoff_confirm", confirmedAt: new Date().toISOString() })} style={[styles.chip, { backgroundColor: colorTokens.freeGreen, borderColor: colorTokens.freeGreen, opacity: busy ? motionTokens.disabledOpacity : 1 }]}>
                      <Text style={[styles.solidButtonText, { color: colorTokens.onFreeGreen }]}>Confirm handoff</Text>
                    </Pressable>
                  ) : null}
                  {exchange.role === "claimant" && ["RESERVED", "CONTACTING"].includes(exchange.claim.status) ? (
                    <Pressable disabled={busy} onPress={() => void (async () => {
                      setBusy(true);
                      try {
                        await cancelClaim(exchange.claim.id);
                        router.replace("/inbox");
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : "Could not cancel reservation.");
                      } finally {
                        setBusy(false);
                      }
                    })()} style={[styles.chip, { borderColor: colorTokens.dangerRed, opacity: busy ? motionTokens.disabledOpacity : 1 }]}>
                      <Text style={[styles.solidButtonText, { color: colorTokens.dangerRed }]}>Cancel reservation</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.actionRow}>
                  <TextInput
                    value={message}
                    onChangeText={setMessage}
                    placeholder="Write a pickup note"
                    placeholderTextColor={colorTokens.inkPlaceholder}
                    style={[styles.messageInput, { color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle }]}
                  />
                  <Pressable disabled={busy || message.trim().length === 0} onPress={() => void send({ type: "text", text: message.trim() })} style={[styles.sendButton, { backgroundColor: colorTokens.freeGreen, opacity: busy || message.trim().length === 0 ? motionTokens.disabledOpacity : 1 }]}>
                    {busy ? <ActivityIndicator color={colorTokens.background} /> : <Text style={[styles.solidButtonText, { color: colorTokens.onFreeGreen }]}>Send</Text>}
                  </Pressable>
                </View>

                {reportOpen ? (
                  <View style={[styles.reportWrap, { borderTopColor: colorTokens.borderSubtle }]}>
                    <Text style={[styles.reportTitle, { color: colorTokens.ink }]}>What went wrong?</Text>
                    <View style={styles.chipRow}>
                      {(Object.keys(reportReasonLabels) as ExchangeReportReason[]).map((reason) => (
                        <Pressable key={reason} onPress={() => { setReportReason(reason); setReportConfirming(false); }} style={[styles.chip, { borderColor: reportReason === reason ? colorTokens.scanCyan : colorTokens.borderSubtle }]}>
                          <Text style={[styles.chipText, { color: reportReason === reason ? colorTokens.scanCyan : colorTokens.inkMuted }]}>{reportReasonLabels[reason]}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      value={reportText}
                      onChangeText={(value) => setReportText(value.slice(0, 500))}
                      placeholder="Optional details (max 500 characters)"
                      placeholderTextColor={colorTokens.inkPlaceholder}
                      multiline
                      style={[styles.reportInput, { color: colorTokens.ink, backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle }]}
                    />
                    {reportConfirming ? (
                      <Text style={[styles.reportWarn, { color: colorTokens.dangerRed }]}>
                        Reporting closes this exchange and releases the reservation. Press confirm again to file the report.
                      </Text>
                    ) : null}
                    <View style={styles.actionRow}>
                      <Pressable disabled={busy || !reportReason} onPress={() => void submitReport()} style={[styles.solidButton, { borderColor: colorTokens.dangerRed, borderWidth: 1, backgroundColor: "transparent", opacity: busy || !reportReason ? motionTokens.disabledOpacity : 1 }]}>
                        <Text style={[styles.solidButtonText, { color: colorTokens.dangerRed }]}>{reportConfirming ? "Confirm report" : "Send report"}</Text>
                      </Pressable>
                      <Pressable onPress={() => { setReportOpen(false); setReportReason(undefined); setReportText(""); setReportConfirming(false); }} style={[styles.chip, styles.chipCenter, { borderColor: colorTokens.borderSubtle }]}>
                        <Text style={[styles.chipText, { color: colorTokens.inkMuted }]}>Cancel</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable onPress={() => setReportOpen(true)} style={styles.reportLink}>
                    <Text style={[styles.reportLinkText, { color: colorTokens.inkMuted }]}>Report a problem</Text>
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.itemGap },
  headerStack: { gap: rhythmTokens.chipGap },
  title: { fontSize: typeScaleTokens.title.size, fontWeight: "800" },
  captionText: { fontSize: typeScaleTokens.caption.size },
  banner: {
    borderRadius: radiusTokens.card,
    padding: 14,
    borderWidth: 1
  },
  bannerTitle: { fontWeight: "800" },
  bannerBody: { fontSize: typeScaleTokens.caption.size, marginTop: 3 },
  card: {
    borderRadius: radiusTokens.card,
    padding: 16,
    borderWidth: 1,
    gap: rhythmTokens.titleToBody
  },
  cardNoGap: { gap: 0 },
  cardRows: { gap: rhythmTokens.rowGap },
  cardActions: { padding: 14 },
  cardWide: { padding: 18 },
  cardTitle: { fontSize: typeScaleTokens.headline.size, fontWeight: "800" },
  cardTitleSmall: { fontWeight: "800" },
  cardBodyText: { lineHeight: 20 },
  cardFoot: { marginTop: 4 },
  lockedTitle: { fontWeight: "700" },
  lockedBody: { fontSize: typeScaleTokens.caption.size, lineHeight: 19 },
  detailsText: { lineHeight: 21 },
  detailsInput: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 76,
    textAlignVertical: "top"
  },
  actionRow: { flexDirection: "row", gap: rhythmTokens.markerGap },
  chip: {
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 12,
    paddingVertical: 9
  },
  chipCenter: { justifyContent: "center" },
  chipSelfStart: { alignSelf: "flex-start" },
  chipText: { fontWeight: "700" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap },
  solidButton: {
    borderRadius: radiusTokens.control,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  solidButtonText: { fontWeight: "800" },
  turnStack: { gap: rhythmTokens.rowGap },
  turn: {
    maxWidth: "88%",
    borderRadius: radiusTokens.card,
    padding: 13,
    gap: 5
  },
  turnText: { lineHeight: 20 },
  turnMeta: { fontSize: typeScaleTokens.caption.size, opacity: 0.75 },
  messageInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 11
  },
  sendButton: {
    borderRadius: radiusTokens.control,
    paddingHorizontal: 16,
    justifyContent: "center"
  },
  reportWrap: { gap: rhythmTokens.rowGap, borderTopWidth: 1, paddingTop: 12 },
  reportTitle: { fontWeight: "700" },
  reportInput: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 64,
    textAlignVertical: "top"
  },
  reportWarn: { fontSize: typeScaleTokens.caption.size, lineHeight: 19 },
  reportLink: { alignSelf: "flex-start" },
  reportLinkText: { fontSize: typeScaleTokens.caption.size, textDecorationLine: "underline" }
});
