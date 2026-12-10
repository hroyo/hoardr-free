import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useRouter } from "expo-router";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { useAuthSession } from "@/lib/auth-session";
import {
  buildAgentConnectionFacts,
  buildAgentInstructionBlock,
  clearAgentKeyRecord,
  getAgentKeyRecord,
  hydrateAgentKeyRecord,
  mintAgentKey,
  revokeAgentKey,
  type AgentKeyRecord
} from "@/lib/agent-keys";
import { copyTextToClipboard } from "@/lib/agent-keys-clipboard";

function formatMintedAt(value: string): string {
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function AgentKeysPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const token = "authed";
  const { user } = useAuthSession();
  const [record, setRecord] = useState<AgentKeyRecord>();
  const [freshSecret, setFreshSecret] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<"mint" | "rotate" | "revoke" | undefined>();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void hydrateAgentKeyRecord().then(() => setRecord(getAgentKeyRecord()));
  }, []);

  const copyBlock = useCallback(async (value: string) => {
    try {
      await copyTextToClipboard(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Copy failed — select the text manually.");
    }
  }, []);

  const mint = useCallback(async (mode: "mint" | "rotate") => {
    if (!user) {
      setError("Your account is still loading — try again in a moment.");
      return;
    }
    setBusy(mode);
    setError(undefined);
    try {
      if (mode === "rotate") {
        const existing = getAgentKeyRecord();
        if (existing) {
          // Rotation revokes before minting: if the revoke fails we stop here
          // rather than leave two live keys unaccounted for.
          await revokeAgentKey(existing.id);
        }
      }
      const minted = await mintAgentKey(user.id);
      setFreshSecret(minted.secret);
      setRecord(getAgentKeyRecord());
      setConfirmRevoke(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not mint the key.");
      setRecord(getAgentKeyRecord());
    } finally {
      setBusy(undefined);
    }
  }, []);

  const revoke = useCallback(async () => {
    const existing = getAgentKeyRecord();
    if (!existing) return;
    if (!confirmRevoke) {
      setConfirmRevoke(true);
      return;
    }
    setBusy("revoke");
    setError(undefined);
    try {
      await revokeAgentKey(existing.id);
      setRecord(undefined);
      setFreshSecret(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke the key.");
    } finally {
      setBusy(undefined);
      setConfirmRevoke(false);
    }
  }, [confirmRevoke]);

  const instructionBlock = freshSecret ? buildAgentInstructionBlock(freshSecret) : undefined;

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.listContent}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <View>
          <Text style={[styles.pageTitle, { color: colorTokens.ink }]}>Agent key</Text>
          <Text style={[styles.pageIntro, { color: colorTokens.inkMuted }]}>
            One key connects your agent — Claude, ChatGPT, Devin — to your hoardr. It reads and writes within MCP scope, nothing more. Physical pickup always needs your approval.
          </Text>
        </View>

        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}

        {!token ? (
          <View style={[styles.card, styles.cardLoose, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, gap: rhythmTokens.rowGap }]}>
            <Text style={[styles.cardTitle, { color: colorTokens.ink }]}>Sign in to mint your key.</Text>
            <Text style={[styles.cardBody, { color: colorTokens.inkMuted }]}>Keys are minted for your account and scoped to you — no sign-in, no key.</Text>
            <Pressable onPress={() => router.push("/sign-in")} style={[styles.ctaButton, { backgroundColor: colorTokens.freeGreen }]}>
              <Text style={[styles.ctaText, { color: colorTokens.onFreeGreen }]}>Sign in</Text>
            </Pressable>
          </View>
        ) : null}

        {token && instructionBlock ? (
          <View style={[styles.card, styles.cardTight, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderStrong, gap: rhythmTokens.cardGap }]}>
            <Text style={[styles.mintedTitle, { color: colorTokens.freeGreen }]}>Key minted — copy this block now.</Text>
            <Text style={[styles.cardBody, { color: colorTokens.inkMuted }]}>
              Shown once, never stored. Paste it into your agent and it connects itself. Lose it and you rotate — there is no recovery.
            </Text>
            <View style={[styles.secretBlock, { backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle }]}>
              <Text style={[styles.secretText, { color: colorTokens.ink }]} selectable>{instructionBlock}</Text>
            </View>
            <Pressable
              onPress={() => void copyBlock(instructionBlock)}
              style={[styles.ctaButtonTall, { backgroundColor: colorTokens.freeGreen }]}
            >
              <Text style={[styles.ctaText, { color: colorTokens.onFreeGreen }]}>{copied ? "Copied — now paste into your agent" : "Copy instructions"}</Text>
            </Pressable>
          </View>
        ) : null}

        {token && record ? (
          <View style={[styles.card, styles.cardTight, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, gap: rhythmTokens.rowGap }]}>
            <View style={styles.activeRow}>
              <View style={[styles.activeDot, { backgroundColor: colorTokens.freeGreen }]} />
              <Text style={[styles.activeText, { color: colorTokens.ink }]}>Active · minted {formatMintedAt(record.mintedAt)}</Text>
            </View>
            <Text style={[styles.cardBody, { color: colorTokens.inkMuted }]}>
              Key id {record.id} · scopes {record.scopes.join(" · ")}. The secret itself is never retrievable.
            </Text>
            {!freshSecret ? (
              <View style={[styles.factsBlock, { backgroundColor: colorTokens.background, borderColor: colorTokens.borderSubtle }]}>
                <Text style={[styles.factsText, { color: colorTokens.inkMuted }]} selectable>{buildAgentConnectionFacts()}</Text>
              </View>
            ) : null}
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => void mint("rotate")}
                disabled={busy !== undefined}
                style={[styles.actionChip, { borderColor: colorTokens.scanCyan, opacity: busy ? motionTokens.disabledOpacity : 1 }]}
              >
                <Text style={[styles.actionText, { color: colorTokens.scanCyan }]}>{busy === "rotate" ? "Rotating…" : "Rotate key"}</Text>
              </Pressable>
              <Pressable
                onPress={() => void revoke()}
                disabled={busy !== undefined}
                style={[styles.actionChip, { borderColor: confirmRevoke ? colorTokens.dangerRed : colorTokens.borderSubtle, opacity: busy ? motionTokens.disabledOpacity : 1 }]}
              >
                <Text style={[styles.actionText, { color: confirmRevoke ? colorTokens.dangerRed : colorTokens.inkMuted }]}>
                  {busy === "revoke" ? "Revoking…" : confirmRevoke ? "Tap again to confirm revoke" : "Revoke key"}
                </Text>
              </Pressable>
            </View>
            {confirmRevoke ? (
              <Text style={[styles.captionText, { color: colorTokens.inkMuted }]}>Revoking kills the key immediately. Any agent still using it loses access — rotation is the recovery path.</Text>
            ) : null}
          </View>
        ) : null}

        {token && !record && !instructionBlock ? (
          <View style={[styles.card, styles.cardLoose, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, gap: rhythmTokens.cardGap }]}>
            <Text style={[styles.cardTitle, { color: colorTokens.ink }]}>No key on this device yet.</Text>
            <Text style={[styles.cardBody, { color: colorTokens.inkMuted }]}>
              Mint one key, paste the instruction block into your agent, done. If you minted a key somewhere else and lost it, minting here gives you a fresh one — rotate freely.
            </Text>
            <Pressable
              onPress={() => void mint("mint")}
              disabled={busy !== undefined}
              style={[styles.ctaButtonTall, { backgroundColor: colorTokens.freeGreen, opacity: busy ? motionTokens.disabledOpacity : 1 }]}
            >
              {busy === "mint" ? <ActivityIndicator color={colorTokens.background} /> : <Text style={[styles.ctaText, { color: colorTokens.onFreeGreen }]}>Mint my agent key</Text>}
            </Pressable>
          </View>
        ) : null}

        {token && record && !instructionBlock ? (
          <Pressable
            onPress={() => { clearAgentKeyRecord(); setRecord(undefined); }}
            style={styles.clearLink}
          >
            <Text style={[styles.captionText, { color: colorTokens.inkMuted }]}>Forgotten or wrong key reference? Clear local record</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.itemGap },
  pageTitle: { fontSize: typeScaleTokens.title.size, fontWeight: "800" },
  pageIntro: { marginTop: 6, lineHeight: 22 },
  card: {
    borderRadius: radiusTokens.card,
    borderWidth: 1
  },
  cardTight: { padding: 18 },
  cardLoose: { padding: 22 },
  cardTitle: { fontSize: typeScaleTokens.headline.size, fontWeight: "700" },
  cardBody: { lineHeight: 20 },
  mintedTitle: { fontWeight: "800", fontSize: typeScaleTokens.body.size },
  secretBlock: {
    borderRadius: radiusTokens.control,
    padding: 14,
    borderWidth: 1
  },
  secretText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: 19
  },
  ctaButton: {
    borderRadius: radiusTokens.control,
    paddingVertical: 12,
    alignItems: "center"
  },
  ctaButtonTall: {
    borderRadius: radiusTokens.control,
    paddingVertical: 13,
    alignItems: "center"
  },
  ctaText: { fontWeight: "800" },
  activeRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.markerGap },
  activeDot: { width: 8, height: 8, borderRadius: radiusTokens.chip },
  activeText: { fontWeight: "700", flex: 1 },
  factsBlock: {
    borderRadius: radiusTokens.control,
    padding: 12,
    borderWidth: 1
  },
  factsText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: 18
  },
  actionRow: { flexDirection: "row", gap: rhythmTokens.rowGap, flexWrap: "wrap" },
  actionChip: {
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  actionText: { fontWeight: "700" },
  captionText: { fontSize: typeScaleTokens.caption.size },
  clearLink: { alignSelf: "flex-start", paddingVertical: 6 }
});
