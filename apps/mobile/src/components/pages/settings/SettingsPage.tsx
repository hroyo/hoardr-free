import { useCallback, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useFocusEffect, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard, useColorTokens } from "@hoardr/ui";
import { useValue } from "@legendapp/state/react";
import { fetchTasteProfile, updateTasteProfile, type TasteProfileView } from "@/lib/api";
import { fontScale$, setFontScaleMode, setFontScaleSize } from "@/lib/font-scale.store";
import { FONT_SCALE_LABELS, FONT_SCALE_SIZES } from "@/lib/font-scale.shared";
import { signOut as signOutAction, useAuthSession } from "@/lib/auth-session";
import { ErrorText } from "@/components/ui/Controls";

const vehicleCopy: Record<string, string> = {
  walk: "On foot",
  bike: "Bike",
  compact_car: "Compact car",
  suv: "SUV / wagon",
  truck: "Truck / van"
};

const carryCopy: Record<string, string> = {
  solo: "Just me",
  partner: "Me + one",
  helpers: "A crew"
};

const stairsCopy: Record<string, string> = {
  none: "No stairs",
  few_flights: "A few flights",
  any: "Whatever it takes"
};

function SectionLabel({ children }: { children: string }) {
  const colorTokens = useColorTokens();
  return (
    <Text style={[styles.sectionLabel, { color: colorTokens.scanCyan }]}>
      {children}
    </Text>
  );
}

function OptionRow({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.optionRow, {
        backgroundColor: selected ? colorTokens.surfaceRaised : "transparent",
        borderWidth: selected ? 1 : 0,
        borderColor: colorTokens.brandOrange
      }]}
    >
      <Text style={[styles.optionLabel, { color: selected ? colorTokens.ink : colorTokens.inkMuted, fontWeight: selected ? "800" : "600" }]}>{label}</Text>
    </Pressable>
  );
}

/** Tab 4 — Settings. The taste profile is a visible, auditable surface:
 * strictness, pickup physics, and the ledger the agent reads. Every edit
 * here lands in the same document update_taste_profile writes to. */
export default function SettingsPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const { user } = useAuthSession();
  const [profile, setProfile] = useState<TasteProfileView>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      setProfile(await fetchTasteProfile());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your taste profile.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const patch = useCallback(async (input: Parameters<typeof updateTasteProfile>[0]) => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    // Optimistic merge so the control responds instantly; the server document
    // is schemaless physics, shallow-merged with null deletes.
    setProfile((current) => current ? {
      ...current,
      physics: { ...current.physics, ...(input.physics ?? {}) },
      homeArea: { ...current.homeArea, ...(input.homeArea ?? {}) },
      hasProfile: true
    } : current);
    try {
      await updateTasteProfile(input);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Pull to retry.");
      void load();
    } finally {
      setSaving(false);
    }
  }, [load, saving]);

  const physics = profile?.physics ?? {};
  const textScaleMode = useValue(fontScale$.mode);
  const textScaleSize = useValue(fontScale$.size);

  return (
    <View style={styles.flex}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading && !profile ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        <SectionLabel>Text size</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={styles.optionWrap}>
            <OptionRow label="Device" selected={textScaleMode === "system"} onPress={() => setFontScaleMode("system")} />
            {FONT_SCALE_SIZES.map((size) => (
              <OptionRow key={size} label={FONT_SCALE_LABELS[size]} selected={textScaleMode === "custom" && textScaleSize === size} onPress={() => setFontScaleSize(size)} />
            ))}
          </View>
          <Text style={[styles.monoHint, { color: colorTokens.inkMuted, marginTop: 8 }]}>
            Applies to this device. "Device" follows your system text-size setting.
          </Text>
        </KeeperCard>

        <SectionLabel>Pickup physics</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={styles.physicsStack}>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colorTokens.inkMuted }]}>Vehicle</Text>
              <View style={styles.optionWrap}>
                {Object.entries(vehicleCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.vehicle === key} onPress={() => void patch({ physics: { vehicle: key as never } })} />
                ))}
              </View>
            </View>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colorTokens.inkMuted }]}>Carry crew</Text>
              <View style={styles.optionWrap}>
                {Object.entries(carryCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.carryCrew === key} onPress={() => void patch({ physics: { carryCrew: key as never } })} />
                ))}
              </View>
            </View>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colorTokens.inkMuted }]}>Stairs</Text>
              <View style={styles.optionWrap}>
                {Object.entries(stairsCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.stairsTolerance === key} onPress={() => void patch({ physics: { stairsTolerance: key as never } })} />
                ))}
              </View>
            </View>
            <Text style={[styles.monoHint, { color: colorTokens.inkMuted }]}>
              Hoardr never surfaces finds your physics rule out. Tell it in chat and the same dials move.
            </Text>
          </View>
        </KeeperCard>

        {profile && (profile.topTags.length > 0 || profile.constitutionRules.length > 0) ? (
          <>
            <SectionLabel>Taste ledger</SectionLabel>
            <KeeperCard tone="surface" padding={4}>
              <View style={styles.ledgerStack}>
                {profile.constitutionRules.slice(0, 6).map((rule) => (
                  <View key={rule.key} style={styles.ledgerRow}>
                    <Text style={[styles.ledgerKey, { color: colorTokens.scanCyan }]}>{rule.key}</Text>
                    <Text style={[styles.ledgerValue, { color: colorTokens.ink }]}>{rule.value}</Text>
                  </View>
                ))}
                {profile.topTags.length > 0 ? (
                  <View style={styles.optionWrap}>
                    {profile.topTags.slice(0, 12).map((tag) => (
                      <View key={tag.tag} style={[styles.tagChip, { borderColor: colorTokens.borderSubtle }]}>
                        <Text style={[styles.tagText, { color: tag.pos >= tag.neg ? colorTokens.freeGreen : colorTokens.dangerRed }]}>
                          {tag.tag} {tag.pos >= tag.neg ? `+${tag.pos - tag.neg}` : `-${tag.neg - tag.pos}`}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <Text style={[styles.ledgerFoot, { color: colorTokens.inkMuted }]}>
                  Evidence from your passes and corrections — auditable, never hidden memory.
                </Text>
              </View>
            </KeeperCard>
          </>
        ) : null}

        <SectionLabel>Agent access</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open agent keys"
            onPress={() => router.push("/agent-keys")}
            style={styles.linkRow}
          >
            <View style={styles.linkRowInner}>
              <View style={styles.linkRowText}>
                <Text style={[styles.linkTitle, { color: colorTokens.ink }]}>Agent keys</Text>
                <Text style={[styles.linkBody, { color: colorTokens.inkMuted }]}>
                  Delegate scoped access to your own agents and scripts.
                </Text>
              </View>
              <Text style={[styles.chevron, { color: colorTokens.scanCyan }]}>›</Text>
            </View>
          </Pressable>
        </KeeperCard>

        <SectionLabel>Account</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={styles.accountStack}>
            {user?.email ? (
              <Text style={[styles.monoText, { color: colorTokens.inkMuted }]}>
                Signed in as {user.email}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              onPress={() => void signOutAction()}
              style={[styles.signOutButton, { borderColor: colorTokens.dangerRed }]}
            >
              <Text style={[styles.signOutText, { color: colorTokens.dangerRed }]}>Sign out</Text>
            </Pressable>
          </View>
        </KeeperCard>
        {saving ? (
          <Text style={[styles.savingText, { color: colorTokens.scanCyan }]}>saving…</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 40, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.rowGap },
  sectionLabel: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    paddingLeft: 4
  },
  optionRow: {
    minHeight: 40,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    justifyContent: "center"
  },
  optionLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size
  },
  optionWrap: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.chipGap },
  monoHint: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  physicsStack: { gap: rhythmTokens.cardGap },
  fieldGroup: { gap: rhythmTokens.titleToBody },
  fieldLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700"
  },
  ledgerStack: { gap: rhythmTokens.markerGap },
  ledgerRow: { flexDirection: "row", gap: rhythmTokens.markerGap },
  ledgerKey: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700"
  },
  ledgerValue: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    flex: 1
  },
  tagChip: {
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 10,
    paddingVertical: 4
  },
  tagText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  ledgerFoot: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  linkRow: { minHeight: 48, justifyContent: "center", paddingHorizontal: 12 },
  linkRowInner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  linkRowText: { flex: 1, gap: 2 },
  linkTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.body.size
  },
  linkBody: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  chevron: { fontSize: typeScaleTokens.headline.size },
  accountStack: { padding: 12, gap: rhythmTokens.rowGap },
  monoText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  signOutButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    minHeight: 40,
    justifyContent: "center"
  },
  signOutText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.label.size
  },
  savingText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    textAlign: "center"
  }
});
