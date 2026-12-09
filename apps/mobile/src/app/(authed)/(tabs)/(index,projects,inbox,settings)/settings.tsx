import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchTasteProfile, updateTasteProfile, type TasteProfileView } from "@/lib/api";
import { signOut as signOutAction, useAuthSession } from "@/lib/auth-session";
import { ErrorText } from "@/components/controls";

type StrictnessTier = "chill" | "picky" | "full_raccoon";

const tierCopy: Record<StrictnessTier, { label: string; paws: string; blurb: string }> = {
  chill: { label: "Chill", paws: "🐾", blurb: "More finds, looser bar. Good when you are browsing for serendipity." },
  picky: { label: "Picky", paws: "🐾🐾", blurb: "The default sift. Only keepers that clear the judge and your physics." },
  full_raccoon: { label: "Full Raccoon", paws: "🐾🐾🐾", blurb: "Maximum filter. One great find beats ten maybes — alerts stay rare." }
};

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
    <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", paddingLeft: 4 }}>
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
      style={{
        minHeight: 40,
        borderRadius: radiusTokens.control,
        paddingHorizontal: 12,
        justifyContent: "center",
        backgroundColor: selected ? colorTokens.surfaceRaised : "transparent",
        borderWidth: selected ? 1 : 0,
        borderColor: colorTokens.brandOrange
      }}
    >
      <Text style={{ color: selected ? colorTokens.ink : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: selected ? "800" : "600", fontSize: typeScaleTokens.body.size }}>{label}</Text>
    </Pressable>
  );
}

/** Tab 4 — Settings. The taste profile is a visible, auditable surface:
 * strictness, pickup physics, and the ledger the agent reads. Every edit
 * here lands in the same document update_taste_profile writes to. */
export default function SettingsScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const { user } = useAuthSession();
  const [profile, setProfile] = useState<TasteProfileView>();
  const [loading, setLoading] = useState(true);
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
      strictnessTier: input.strictnessTier ?? current.strictnessTier,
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

  const tier = profile?.strictnessTier ?? "picky";
  const physics = profile?.physics ?? {};

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 40, maxWidth: 760, width: "100%", alignSelf: "center", gap: 10 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading && !profile ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        <SectionLabel>Strictness</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={{ gap: 4 }}>
            {(Object.keys(tierCopy) as StrictnessTier[]).map((key) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: tier === key }}
                accessibilityLabel={`${tierCopy[key].label} strictness`}
                onPress={() => void patch({ strictnessTier: key })}
                style={{ borderRadius: radiusTokens.control, padding: 12, gap: 3, backgroundColor: tier === key ? colorTokens.surfaceRaised : "transparent", borderWidth: tier === key ? 1 : 0, borderColor: colorTokens.brandOrange }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: tier === key ? "800" : "600", fontSize: typeScaleTokens.body.size }}>
                    {tierCopy[key].label}
                  </Text>
                  <Text style={{ fontSize: typeScaleTokens.caption.size }}>{tierCopy[key].paws}</Text>
                </View>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                  {tierCopy[key].blurb}
                </Text>
              </Pressable>
            ))}
          </View>
        </KeeperCard>

        <SectionLabel>Pickup physics</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>Vehicle</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {Object.entries(vehicleCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.vehicle === key} onPress={() => void patch({ physics: { vehicle: key as never } })} />
                ))}
              </View>
            </View>
            <View style={{ gap: 4 }}>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>Carry crew</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {Object.entries(carryCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.carryCrew === key} onPress={() => void patch({ physics: { carryCrew: key as never } })} />
                ))}
              </View>
            </View>
            <View style={{ gap: 4 }}>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>Stairs</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {Object.entries(stairsCopy).map(([key, label]) => (
                  <OptionRow key={key} label={label} selected={physics.stairsTolerance === key} onPress={() => void patch({ physics: { stairsTolerance: key as never } })} />
                ))}
              </View>
            </View>
            <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
              Scout never surfaces finds your physics rule out. Tell it in chat and the same dials move.
            </Text>
          </View>
        </KeeperCard>

        {profile && (profile.topTags.length > 0 || profile.constitutionRules.length > 0) ? (
          <>
            <SectionLabel>Taste ledger</SectionLabel>
            <KeeperCard tone="surface" padding={4}>
              <View style={{ gap: 8 }}>
                {profile.constitutionRules.slice(0, 6).map((rule) => (
                  <View key={rule.key} style={{ flexDirection: "row", gap: 8 }}>
                    <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, fontWeight: "700" }}>{rule.key}</Text>
                    <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, flex: 1 }}>{rule.value}</Text>
                  </View>
                ))}
                {profile.topTags.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {profile.topTags.slice(0, 12).map((tag) => (
                      <View key={tag.tag} style={{ borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 4 }}>
                        <Text style={{ color: tag.pos >= tag.neg ? colorTokens.freeGreen : colorTokens.dangerRed, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                          {tag.tag} {tag.pos >= tag.neg ? `+${tag.pos - tag.neg}` : `-${tag.neg - tag.pos}`}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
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
            style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 12 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.body.size }}>Agent keys</Text>
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size }}>
                  Delegate scoped access to your own agents and scripts.
                </Text>
              </View>
              <Text style={{ color: colorTokens.scanCyan, fontSize: typeScaleTokens.headline.size }}>›</Text>
            </View>
          </Pressable>
        </KeeperCard>

        <SectionLabel>Account</SectionLabel>
        <KeeperCard tone="surface" padding={4}>
          <View style={{ padding: 12, gap: 10 }}>
            {user?.email ? (
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                Signed in as {user.email}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              onPress={() => void signOutAction()}
              style={{ alignSelf: "flex-start", borderColor: colorTokens.dangerRed, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 14, minHeight: 40, justifyContent: "center" }}
            >
              <Text style={{ color: colorTokens.dangerRed, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.label.size }}>Sign out</Text>
            </Pressable>
          </View>
        </KeeperCard>
        {saving ? (
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, textAlign: "center" }}>saving…</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
