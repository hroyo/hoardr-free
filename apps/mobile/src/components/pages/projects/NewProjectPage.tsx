import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useLocalSearchParams, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { createProject, fetchTasteProfile } from "@/lib/api";
import { readApproximateArea } from "@/lib/device-location";
import { ActionButton, ErrorText, FormField, ScreenIntro } from "@/components/ui/Controls";

type ChecklistItem = { id: string; text: string; checked: boolean };

type StarterTemplate = {
  key: string;
  label: string;
  title: string;
  prompt: string;
  items: string[];
};

const starterTemplates: StarterTemplate[] = [
  {
    key: "furnish",
    label: "Furnish a place",
    title: "Furnish a place",
    prompt: "I'm moving and need to furnish a new place.",
    items: ["Compact desk", "Desk chair", "Floor lamp", "Bed frame", "Nightstand", "Dining table + chairs", "Shelving"]
  },
  {
    key: "baby",
    label: "New baby",
    title: "Baby prep",
    prompt: "I'm expecting a baby and need baby gear.",
    items: ["Crib", "Stroller", "Baby carrier", "Changing table", "Baby monitor", "High chair"]
  },
  {
    key: "office",
    label: "Home office",
    title: "Home office",
    prompt: "I'm setting up a home office.",
    items: ["Desk", "Ergonomic chair", "Monitor", "Desk lamp", "Keyboard / peripherals"]
  },
  {
    key: "workshop",
    label: "Workshop / hobby",
    title: "Workshop",
    prompt: "I'm setting up a workshop and need tools and gear.",
    items: ["Workbench", "Power drill", "Hand tools", "Storage shelving", "Clamps"]
  }
];

const radiusOptions = [5, 10, 15, 25] as const;
const tierOptions = [
  { key: "chill", label: "Chill 🐾" },
  { key: "picky", label: "Picky 🐾🐾" },
  { key: "full_raccoon", label: "Full Raccoon 🐾🐾🐾" }
] as const;

type Tier = (typeof tierOptions)[number]["key"];

let nextItemId = 0;
function makeItem(text: string): ChecklistItem {
  nextItemId += 1;
  return { id: `item-${nextItemId}`, text, checked: true };
}

function deriveTitle(brief: string): string {
  const words = brief.trim().split(/\s+/).slice(0, 5).join(" ");
  return words.length > 44 ? `${words.slice(0, 41)}…` : words;
}

function TierPicker({ tier, onChange }: { tier: Tier; onChange: (next: Tier) => void }) {
  const colorTokens = useColorTokens();
  return (
    <View style={[styles.segmentTrack, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
      {tierOptions.map((option) => {
        const active = tier === option.key;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${option.label} strictness`}
            onPress={() => onChange(option.key)}
            style={[styles.segmentOption, { backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }]}
          >
            <Text style={[styles.segmentLabel, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Project intake — the "start a project" sheet. A short brief plus starter
 * templates seed an editable blueprint: project name, a checklist of standing
 * wants, a shared pickup area, and a strictness tier. "Start hunting" creates
 * the bundle and every checked want in one shot, then drops the human into
 * the workspace where Hoardr keeps steering. */
export default function NewProjectPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ prompt?: string; template?: string }>();

  const seededTemplate = starterTemplates.find((template) => template.key === params.template);
  const [brief, setBrief] = useState(seededTemplate?.prompt ?? params.prompt ?? "");
  const [title, setTitle] = useState(seededTemplate?.title ?? "");
  const [items, setItems] = useState<ChecklistItem[]>(() => (seededTemplate ? seededTemplate.items.map(makeItem) : []));
  const [activeTemplate, setActiveTemplate] = useState<string | undefined>(seededTemplate?.key);
  const [area, setArea] = useState<{ label?: string; latitude?: number; longitude?: number }>();
  const [radiusKm, setRadiusKm] = useState<number>(15);
  const [tier, setTier] = useState<Tier>("picky");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The shared brief inherits the human's saved home area and strictness so
  // returning users never re-enter physics — device area is the fallback.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const profile = await fetchTasteProfile();
        if (cancelled) return;
        if (profile.hasProfile) setTier(profile.strictnessTier);
        if (profile.homeArea.latitude !== undefined && profile.homeArea.longitude !== undefined) {
          setArea({ label: profile.homeArea.areaLabel, latitude: profile.homeArea.latitude, longitude: profile.homeArea.longitude });
          if (profile.homeArea.radiusKm) setRadiusKm(profile.homeArea.radiusKm);
          return;
        }
      } catch {
        // Profile read is best-effort; fall through to device area.
      }
      try {
        const deviceArea = await readApproximateArea();
        if (!cancelled) setArea({ label: deviceArea.label, latitude: deviceArea.latitude, longitude: deviceArea.longitude });
      } catch {
        // No area is fine — project wants just skip the distance bound.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyTemplate = (template: StarterTemplate) => {
    setActiveTemplate(template.key);
    setTitle(template.title);
    setBrief(template.prompt);
    setItems(template.items.map(makeItem));
  };

  const checkedItems = useMemo(() => items.filter((item) => item.checked && item.text.trim().length > 0), [items]);
  const canStart = !busy && checkedItems.length > 0 && (title.trim().length > 0 || brief.trim().length > 0);

  const updateItem = (id: string, text: string) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, text } : item)));
  };

  const toggleItem = (id: string) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)));
  };

  const removeItem = (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  };

  const addItem = () => {
    setActiveTemplate(undefined);
    setItems((current) => [...current, makeItem("")]);
  };

  const start = async () => {
    if (!canStart) return;
    setBusy(true);
    setError(undefined);
    try {
      const created = await createProject({
        title: title.trim() || deriveTitle(brief),
        goalPrompt: brief.trim() || undefined,
        items: checkedItems.map((item) => ({ query: item.text.trim() })),
        ...(area?.label ? { areaLabel: area.label } : {}),
        ...(area?.latitude !== undefined && area?.longitude !== undefined ? { latitude: area.latitude, longitude: area.longitude } : {}),
        radiusKm,
        strictnessTier: tier
      });
      router.replace({ pathname: "/project/[id]", params: { id: created.project.id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start this project.");
      setBusy(false);
    }
  };

  return (
    <View style={styles.flex}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
      >
        <ScreenIntro
          title="What are you putting together?"
          body="One brief becomes a checklist of standing wants that share your area, your carry physics, and your bar for quality. Hoardr keeps hunting until every line is found."
        />

        <View style={styles.templateRow}>
          {starterTemplates.map((template) => {
            const active = activeTemplate === template.key;
            return (
              <Pressable
                key={template.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Start from ${template.label} template`}
                onPress={() => applyTemplate(template)}
                style={[styles.templateChip, { borderColor: active ? colorTokens.brandOrange : colorTokens.borderStrong, backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }]}
              >
                <Text style={[styles.templateChipText, { color: active ? colorTokens.ink : colorTokens.scanCyan }]}>
                  {template.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <FormField
          label="the brief"
          value={brief}
          onChangeText={(text) => {
            setActiveTemplate(undefined);
            setBrief(text);
          }}
          placeholder="Moving to a studio in the Mission — 3rd floor walk-up, compact car, warm wood, no flatpack."
          placeholderTextColor={colorTokens.inkPlaceholder}
          multiline
          style={{ minHeight: 84, textAlignVertical: "top" }}
        />

        <FormField
          label="project name"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. SF Studio Move"
          placeholderTextColor={colorTokens.inkPlaceholder}
        />

        <View style={styles.checklistStack}>
          <Text style={[styles.fieldLabel, { color: colorTokens.inkMuted }]}>
            the checklist — uncheck what you already have
          </Text>
          {items.map((item) => (
            <View key={item.id} style={styles.checklistRow}>
              <Pressable
                onPress={() => toggleItem(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.checked }}
                accessibilityLabel={item.text || "Checklist item"}
                style={[styles.checkbox, { borderColor: item.checked ? colorTokens.freeGreen : colorTokens.borderStrong, backgroundColor: item.checked ? colorTokens.freeGreen : "transparent" }]}
              >
                {item.checked ? <Text style={[styles.checkmark, { color: colorTokens.onFreeGreen }]}>✓</Text> : null}
              </Pressable>
              <TextInput
                value={item.text}
                onChangeText={(text) => updateItem(item.id, text)}
                placeholder="Add an item, e.g. compact desk under 120 cm"
                placeholderTextColor={colorTokens.inkPlaceholder}
                style={[styles.itemInput, { color: colorTokens.ink, backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}
              />
              <Pressable onPress={() => removeItem(item.id)} accessibilityRole="button" accessibilityLabel={`Remove ${item.text || "item"}`} hitSlop={8}>
                <Text style={[styles.removeGlyph, { color: colorTokens.inkMuted }]}>×</Text>
              </Pressable>
            </View>
          ))}
          <Pressable onPress={addItem} accessibilityRole="button" accessibilityLabel="Add a checklist item" style={styles.addItem}>
            <Text style={[styles.linkText, { color: colorTokens.scanCyan }]}>+ Add item</Text>
          </Pressable>
        </View>

        <KeeperCard tone="surface" padding={4}>
          <View style={styles.briefCard}>
            <Text style={[styles.fieldLabel, { color: colorTokens.inkMuted }]}>
              shared brief
            </Text>
            <View style={styles.briefRow}>
              {area ? (
                <Chip label={area.label ?? "your area"} tone="scan" />
              ) : (
                <Text style={[styles.monoText, { color: colorTokens.inkMuted }]}>
                  locating your area…
                </Text>
              )}
              {radiusOptions.map((km) => {
                const active = radiusKm === km;
                return (
                  <Pressable
                    key={km}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${km} kilometer radius`}
                    onPress={() => setRadiusKm(km)}
                    style={[styles.radiusChip, { borderColor: active ? colorTokens.brandOrange : colorTokens.borderSubtle, backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }]}
                  >
                    <Text style={[styles.radiusChipText, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>
                      {km} km
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TierPicker tier={tier} onChange={setTier} />
          </View>
        </KeeperCard>

        {error ? <ErrorText>{error}</ErrorText> : null}
        {checkedItems.length === 0 ? (
          <Text style={[styles.emptyHint, { color: colorTokens.inkMuted }]}>
            Add at least one checklist item — each one becomes a standing want under this project.
          </Text>
        ) : null}

        <ActionButton
          label={busy ? "Starting the hunt…" : `Start hunting — ${checkedItems.length} item${checkedItems.length === 1 ? "" : "s"}`}
          onPress={() => void start()}
          disabled={!canStart}
          busy={busy}
          accessibilityHint="Creates the project and its standing wants, then opens the workspace."
        />

        <Pressable
          onPress={() => router.push({ pathname: "/hoardr", params: { surface: "project_intake", ...(brief.trim() ? { prefill: brief.trim() } : {}) } })}
          accessibilityRole="button"
          accessibilityLabel="Describe the project in chat instead"
          style={styles.chatLink}
        >
          <Text style={[styles.linkText, { color: colorTokens.scanCyan }]}>
            rather talk it through? describe it in chat →
          </Text>
        </Pressable>

        {busy ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center", gap: 18 },
  segmentTrack: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    padding: 3
  },
  segmentOption: {
    flex: 1,
    minHeight: 36,
    borderRadius: radiusTokens.control,
    alignItems: "center",
    justifyContent: "center"
  },
  segmentLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  templateRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap },
  templateChip: {
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 14,
    minHeight: 40,
    justifyContent: "center"
  },
  templateChipText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.label.size
  },
  checklistStack: { gap: rhythmTokens.markerGap },
  fieldLabel: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    letterSpacing: 0.4
  },
  checklistRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 7, // tokens:allow — bespoke checkbox corner; no 7px stop in radiusTokens
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center"
  },
  checkmark: { fontSize: 14 /* tokens:allow — glyph sizing, not type-scale text */, fontWeight: "800" },
  itemInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    minHeight: 44,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size
  },
  removeGlyph: { fontSize: typeScaleTokens.headline.size },
  addItem: { alignSelf: "flex-start", minHeight: 36, justifyContent: "center" },
  linkText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.label.size
  },
  briefCard: { padding: 14, gap: rhythmTokens.cardGap },
  briefRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap, alignItems: "center" },
  monoText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  radiusChip: {
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 12,
    minHeight: 34,
    justifyContent: "center"
  },
  radiusChipText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  emptyHint: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  chatLink: { alignSelf: "center", minHeight: 44, justifyContent: "center" }
});
