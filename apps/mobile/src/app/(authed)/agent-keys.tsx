import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { colorTokens, fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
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

export default function AgentKeysScreen() {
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
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 56, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}>
        <Pressable onPress={() => router.back()}><Text style={{ color: colorTokens.scanCyan }}>← Back</Text></Pressable>
        <View>
          <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.title.size, fontWeight: "800" }}>Agent key</Text>
          <Text style={{ color: colorTokens.inkMuted, marginTop: 6, lineHeight: 22 }}>
            One key connects your agent — Claude, ChatGPT, Devin — to your hoardr. It reads and writes within MCP scope, nothing more. Physical pickup always needs your approval.
          </Text>
        </View>

        {error ? <Text style={{ color: colorTokens.dangerRed }}>{error}</Text> : null}

        {!token ? (
          <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 22, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 10 }}>
            <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.headline.size, fontWeight: "700" }}>Sign in to mint your key.</Text>
            <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>Keys are minted for your account and scoped to you — no sign-in, no key.</Text>
            <Pressable onPress={() => router.push("/sign-in")} style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingVertical: 12, alignItems: "center" }}>
              <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Sign in</Text>
            </Pressable>
          </View>
        ) : null}

        {token && instructionBlock ? (
          <View style={{ backgroundColor: colorTokens.surfaceRaised, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderStrong, gap: 12 }}>
            <Text style={{ color: colorTokens.freeGreen, fontWeight: "800", fontSize: typeScaleTokens.body.size }}>Key minted — copy this block now.</Text>
            <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>
              Shown once, never stored. Paste it into your agent and it connects itself. Lose it and you rotate — there is no recovery.
            </Text>
            <View style={{ backgroundColor: colorTokens.background, borderRadius: radiusTokens.control, padding: 14, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
              <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: 19 }} selectable>{instructionBlock}</Text>
            </View>
            <Pressable
              onPress={() => void copyBlock(instructionBlock)}
              style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingVertical: 13, alignItems: "center" }}
            >
              <Text style={{ color: colorTokens.background, fontWeight: "800" }}>{copied ? "Copied — now paste into your agent" : "Copy instructions"}</Text>
            </Pressable>
          </View>
        ) : null}

        {token && record ? (
          <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 18, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: radiusTokens.chip, backgroundColor: colorTokens.freeGreen }} />
              <Text style={{ color: colorTokens.ink, fontWeight: "700", flex: 1 }}>Active · minted {formatMintedAt(record.mintedAt)}</Text>
            </View>
            <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>
              Key id {record.id} · scopes {record.scopes.join(" · ")}. The secret itself is never retrievable.
            </Text>
            {!freshSecret ? (
              <View style={{ backgroundColor: colorTokens.background, borderRadius: radiusTokens.control, padding: 12, borderWidth: 1, borderColor: colorTokens.borderSubtle }}>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: 18 }} selectable>{buildAgentConnectionFacts()}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
              <Pressable
                onPress={() => void mint("rotate")}
                disabled={busy !== undefined}
                style={{ borderColor: colorTokens.scanCyan, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 16, paddingVertical: 10, opacity: busy ? 0.5 : 1 }}
              >
                <Text style={{ color: colorTokens.scanCyan, fontWeight: "700" }}>{busy === "rotate" ? "Rotating…" : "Rotate key"}</Text>
              </Pressable>
              <Pressable
                onPress={() => void revoke()}
                disabled={busy !== undefined}
                style={{ borderColor: confirmRevoke ? colorTokens.dangerRed : colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 16, paddingVertical: 10, opacity: busy ? 0.5 : 1 }}
              >
                <Text style={{ color: confirmRevoke ? colorTokens.dangerRed : colorTokens.inkMuted, fontWeight: "700" }}>
                  {busy === "revoke" ? "Revoking…" : confirmRevoke ? "Tap again to confirm revoke" : "Revoke key"}
                </Text>
              </Pressable>
            </View>
            {confirmRevoke ? (
              <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size }}>Revoking kills the key immediately. Any agent still using it loses access — rotation is the recovery path.</Text>
            ) : null}
          </View>
        ) : null}

        {token && !record && !instructionBlock ? (
          <View style={{ backgroundColor: colorTokens.surface, borderRadius: radiusTokens.card, padding: 22, borderWidth: 1, borderColor: colorTokens.borderSubtle, gap: 12 }}>
            <Text style={{ color: colorTokens.ink, fontSize: typeScaleTokens.headline.size, fontWeight: "700" }}>No key on this device yet.</Text>
            <Text style={{ color: colorTokens.inkMuted, lineHeight: 20 }}>
              Mint one key, paste the instruction block into your agent, done. If you minted a key somewhere else and lost it, minting here gives you a fresh one — rotate freely.
            </Text>
            <Pressable
              onPress={() => void mint("mint")}
              disabled={busy !== undefined}
              style={{ backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, paddingVertical: 13, alignItems: "center", opacity: busy ? 0.5 : 1 }}
            >
              {busy === "mint" ? <ActivityIndicator color={colorTokens.background} /> : <Text style={{ color: colorTokens.background, fontWeight: "800" }}>Mint my agent key</Text>}
            </Pressable>
          </View>
        ) : null}

        {token && record && !instructionBlock ? (
          <Pressable
            onPress={() => { clearAgentKeyRecord(); setRecord(undefined); }}
            style={{ alignSelf: "flex-start", paddingVertical: 6 }}
          >
            <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.caption.size }}>Forgotten or wrong key reference? Clear local record</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
