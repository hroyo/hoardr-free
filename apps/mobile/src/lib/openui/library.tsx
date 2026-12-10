import React, { cloneElement, isValidElement, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { z } from "zod";
import {
  type ComponentRenderProps,
  createLibrary,
  defineComponent,
  useRenderNode,
  useTriggerAction,
} from "@openuidev/react-lang";
import { radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";

// Hoardr Scout chat catalog — keep component names + props in sync with
// apps/api/src/agent-chat/openui-catalog.ts (the API mirrors this spec to
// generate the intake system prompt).

const Prose = defineComponent({
  name: "Prose",
  description: "A paragraph of body text. Use for conversational replies.",
  props: z.object({
    text: z.string(),
  }),
  component: ({ props }: ComponentRenderProps<{ text: string }>) => {
    const c = useColorTokens();
    return <Text style={[styles.prose, { color: c.ink }]}>{props.text}</Text>;
  },
});

const Callout = defineComponent({
  name: "Callout",
  description:
    "A short highlighted aside. Use kind 'question' when asking the user a follow-up.",
  props: z.object({
    kind: z.enum(["note", "tip", "question", "caution"]),
    text: z.string(),
  }),
  component: ({
    props,
  }: ComponentRenderProps<{ kind: "note" | "tip" | "question" | "caution"; text: string }>) => {
    const c = useColorTokens();
    const accent =
      props.kind === "caution"
        ? "#B4522A"
        : props.kind === "question"
          ? c.scanCyan
          : c.inkMuted;
    return (
      <View style={[styles.callout, { borderColor: accent, backgroundColor: c.surfaceRaised }]}>
        <Text style={[styles.calloutKind, { color: accent }]}>{props.kind.toUpperCase()}</Text>
        <Text style={[styles.calloutText, { color: c.ink }]}>{props.text}</Text>
      </View>
    );
  },
});

const Checklist = defineComponent({
  name: "Checklist",
  description: "A simple non-interactive list of labeled rows.",
  props: z.object({
    eyebrow: z.string().optional(),
    items: z.array(z.object({ label: z.string(), detail: z.string().optional() })),
  }),
  component: ({
    props,
  }: ComponentRenderProps<{
    eyebrow?: string;
    items: { label: string; detail?: string }[];
  }>) => {
    const c = useColorTokens();
    return (
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.borderSubtle }]}>
        {props.eyebrow ? (
          <Text style={[styles.eyebrow, { color: c.inkMuted }]}>{props.eyebrow}</Text>
        ) : null}
        {props.items.map((item, i) => (
          <View key={i} style={styles.checkRow}>
            <Text style={[styles.bullet, { color: c.scanCyan }]}>•</Text>
            <View style={styles.checkText}>
              <Text style={[styles.itemLabel, { color: c.ink }]}>{item.label}</Text>
              {item.detail ? (
                <Text style={[styles.itemDetail, { color: c.inkMuted }]}>{item.detail}</Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    );
  },
});

type BlueprintItem = { query: string; selected: boolean };
type BlueprintProps = {
  title: string;
  items: string[];
  brief?: string;
  areaLabel?: string;
  radiusKm?: number;
  strictnessTier?: "chill" | "picky" | "full_raccoon";
  exclusions?: string[];
};

const ProjectBlueprint = defineComponent({
  name: "ProjectBlueprint",
  description:
    "An interactive card proposing a project the user can edit (uncheck items, rename, tune radius/tier) before starting the hunt. Emit this instead of listing items in text once you have enough to draft a project.",
  props: z.object({
    title: z.string(),
    brief: z.string().optional(),
    items: z.array(z.string()),
    areaLabel: z.string().optional(),
    radiusKm: z.number().optional(),
    strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).optional(),
    exclusions: z.array(z.string()).optional(),
  }),
  component: ({ props }: ComponentRenderProps<BlueprintProps>) => {
    const c = useColorTokens();
    const triggerAction = useTriggerAction();
    const [title, setTitle] = useState(props.title);
    const [items, setItems] = useState<BlueprintItem[]>(
      props.items.map((query) => ({ query, selected: true })),
    );
    const [radiusKm, setRadiusKm] = useState(props.radiusKm ?? 15);
    const [tier, setTier] = useState(props.strictnessTier ?? "chill");
    const [removed, setRemoved] = useState<string[]>([]);

    const checked = items.filter((i) => i.selected);
    const tiers: { key: BlueprintProps["strictnessTier"] & string; label: string }[] = [
      { key: "chill", label: "Chill" },
      { key: "picky", label: "Picky" },
      { key: "full_raccoon", label: "Full Raccoon" },
    ];

    const startHunting = () => {
      const exclusions = [...(props.exclusions ?? []), ...removed];
      triggerAction("Start hunting", undefined, {
        type: "CreateProject",
        params: {
          title: title.trim() || props.title,
          goalPrompt: props.brief,
          items: checked.map((i) => ({ query: i.query, category: "other" })),
          areaLabel: props.areaLabel,
          radiusKm,
          strictnessTier: tier,
          ...(exclusions.length ? { constraintsJson: { exclusions } } : {}),
        },
      });
    };

    return (
      <View style={[styles.card, styles.blueprint, { backgroundColor: c.surface, borderColor: c.scanCyan }]}>
        <Text style={[styles.eyebrow, { color: c.scanCyan }]}>PROJECT BLUEPRINT</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          style={[styles.titleInput, { color: c.ink, borderColor: c.borderSubtle }]}
          placeholder="Project name"
          placeholderTextColor={c.inkMuted}
        />
        {props.brief ? (
          <Text style={[styles.brief, { color: c.inkMuted }]}>{props.brief}</Text>
        ) : null}

        <Text style={[styles.sectionLabel, { color: c.inkMuted }]}>Watching for</Text>
        {items.map((item, i) => (
          <View key={i} style={styles.checkRow}>
            <Pressable
              onPress={() =>
                setItems((prev) =>
                  prev.map((p, j) => (j === i ? { ...p, selected: !p.selected } : p)),
                )
              }
              style={[
                styles.checkbox,
                {
                  borderColor: item.selected ? c.scanCyan : c.borderSubtle,
                  backgroundColor: item.selected ? c.scanCyan : "transparent",
                },
              ]}
            >
              {item.selected ? <Text style={[styles.checkmark, { color: c.onScanCyan }]}>✓</Text> : null}
            </Pressable>
            <View style={styles.checkText}>
              <Text style={[styles.itemLabel, { color: c.ink }]}>{item.query}</Text>
            </View>
            <Pressable
              onPress={() =>
                setItems((prev) => {
                  const next = prev.filter((_, j) => j !== i);
                  setRemoved((r) => [...r, item.query]);
                  return next;
                })
              }
              hitSlop={8}
            >
              <Text style={[styles.remove, { color: c.inkMuted }]}>✕</Text>
            </Pressable>
          </View>
        ))}

        <View style={styles.metaRow}>
          {props.areaLabel ? (
            <View style={[styles.chip, { borderColor: c.borderSubtle }]}>
              <Text style={[styles.chipText, { color: c.ink }]}>📍 {props.areaLabel}</Text>
            </View>
          ) : null}
          {[5, 10, 15, 25].map((km) => (
            <Pressable
              key={km}
              onPress={() => setRadiusKm(km)}
              style={[
                styles.chip,
                { borderColor: radiusKm === km ? c.scanCyan : c.borderSubtle },
                radiusKm === km && { backgroundColor: c.surfaceRaised },
              ]}
            >
              <Text
                style={[styles.chipText, { color: radiusKm === km ? c.scanCyan : c.inkMuted }]}
              >
                {km} km
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.metaRow}>
          {tiers.map((t) => (
            <Pressable
              key={t.key}
              onPress={() => setTier(t.key)}
              style={[
                styles.chip,
                { borderColor: tier === t.key ? c.scanCyan : c.borderSubtle },
                tier === t.key && { backgroundColor: c.surfaceRaised },
              ]}
            >
              <Text
                style={[styles.chipText, { color: tier === t.key ? c.scanCyan : c.inkMuted }]}
              >
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={startHunting}
          disabled={checked.length === 0}
          testID="blueprint-start-hunting"
          accessibilityLabel="Start hunting"
          style={[
            styles.cta,
            { backgroundColor: checked.length === 0 ? c.borderSubtle : c.scanCyan },
          ]}
        >
          <Text style={[styles.ctaText, { color: checked.length === 0 ? c.inkMuted : c.onScanCyan }]}>
            Start hunting · {checked.length} item{checked.length === 1 ? "" : "s"}
          </Text>
        </Pressable>
      </View>
    );
  },
});

const Answer = defineComponent({
  name: "Answer",
  description:
    "Root component of every reply. Compose Prose, Callout, Checklist and ProjectBlueprint children.",
  props: z.object({
    children: z.array(
      z.union([Prose.ref, Callout.ref, Checklist.ref, ProjectBlueprint.ref]),
    ),
  }),
  component: ({ props }: ComponentRenderProps<{ children: unknown[] }>) => {
    const renderNode = useRenderNode();
    return (
      <View style={styles.answer}>
        {props.children.map((node, i) => {
          const rendered = renderNode(node);
          const key = (node as { id?: string })?.id ?? i;
          return isValidElement(rendered) ? cloneElement(rendered, { key }) : rendered;
        })}
      </View>
    );
  },
});

export const hoardrChatLibrary = createLibrary({
  root: "Answer",
  componentGroups: [
    { name: "Text", components: ["Prose", "Callout"] },
    { name: "Data", components: ["Checklist", "ProjectBlueprint"] },
  ],
  components: [Answer, Prose, Callout, Checklist, ProjectBlueprint],
});

const styles = StyleSheet.create({
  answer: { gap: rhythmTokens.rowGap },
  prose: { fontSize: typeScaleTokens.label.size, lineHeight: 21 },
  callout: { borderLeftWidth: 3, borderRadius: 10, padding: 10, gap: 2 },
  calloutKind: { fontSize: 10, fontWeight: "700", letterSpacing: 0.8 },
  calloutText: { fontSize: 14, lineHeight: 19 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: rhythmTokens.chipGap },
  blueprint: { borderWidth: 1.5, gap: rhythmTokens.markerGap },
  eyebrow: { fontSize: 10, fontWeight: "700", letterSpacing: 1 },
  titleInput: {
    fontSize: typeScaleTokens.body.size,
    fontWeight: "600",
    borderBottomWidth: 1,
    paddingVertical: 4,
  },
  brief: { fontSize: typeScaleTokens.caption.size, lineHeight: 18 },
  sectionLabel: { fontSize: 11, fontWeight: "600", letterSpacing: 0.5, marginTop: 4 },
  checkRow: { flexDirection: "row", alignItems: "flex-start", gap: rhythmTokens.markerGap },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkmark: { fontSize: 12, fontWeight: "700" },
  checkText: { flex: 1 },
  bullet: { fontSize: typeScaleTokens.label.size, lineHeight: 20 },
  itemLabel: { fontSize: 14, fontWeight: "500" },
  itemDetail: { fontSize: 12, lineHeight: 16 },
  remove: { fontSize: typeScaleTokens.caption.size, padding: 2 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.chipGap, marginTop: 2 },
  chip: { borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontSize: 12, fontWeight: "500" },
  cta: { borderRadius: 10, paddingVertical: 11, alignItems: "center", marginTop: 4 },
  ctaText: { fontSize: 14, fontWeight: "700" },
});
