import { useCallback, useState } from "react";
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import type { Want } from "@hoardr/contracts";
import { fetchProjects, fetchWants, updateWantStatus, type ProjectSummaryView } from "@/lib/api";
import { useCacheValues, writeCache } from "@/lib/app-cache";
import { ErrorText } from "@/components/ui/Controls";
import { NativeEmptyState } from "@/components/ui/NativeEmptyState";

const EMPTY_PROJECTS: ProjectSummaryView[] = [];

const starterTemplates = [
  { key: "furnish", label: "Furnish a place", prompt: "I'm moving in and need to furnish an empty place" },
  { key: "baby", label: "New baby", prompt: "New baby on the way — I need baby gear" },
  { key: "office", label: "Home office", prompt: "I'm setting up a home office from scratch" },
  { key: "workshop", label: "Workshop / hobby", prompt: "I'm building out a workshop / hobby setup" }
] as const;

function tierPaws(tier: string): string {
  if (tier === "full_raccoon") return "🐾🐾🐾";
  if (tier === "picky") return "🐾🐾";
  return "🐾";
}

function ProjectCard({ summary, onPress }: { summary: ProjectSummaryView; onPress: () => void }) {
  const colorTokens = useColorTokens();
  const { project } = summary;
  const progress = summary.totalItems > 0 ? summary.filledItems / summary.totalItems : 0;
  const paused = project.status === "PAUSED";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${project.title}. ${summary.filledItems} of ${summary.totalItems} found. ${summary.activeMatchCount} live picks.`}
      accessibilityHint="Opens the project workspace"
      onPress={onPress}
      pressScale={motionTokens.pressedScaleCard}
    >
      <KeeperCard tone="surface" padding={4}>
        <View style={styles.cardBody}>
          <View style={styles.cardTitleRow}>
            <Text style={[styles.cardTitle, { color: colorTokens.ink }]}>
              {project.title}
            </Text>
            <Chip label={`${summary.filledItems}/${summary.totalItems} found`} tone={summary.filledItems === summary.totalItems && summary.totalItems > 0 ? "free" : "scan"} />
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colorTokens.surfaceRaised }]}>
            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: colorTokens.freeGreen }]} />
          </View>
          <View style={styles.cardMetaRow}>
            <Text style={[styles.metaText, { color: colorTokens.scanCyan }]}>
              {[project.areaLabel, `${project.radiusKm} km`, tierPaws(project.strictnessTier)].filter(Boolean).join(" · ")}
            </Text>
            {paused ? <Chip label="paused" tone="muted" /> : null}
            {summary.activeMatchCount > 0 ? <Chip label={`${summary.activeMatchCount} new pick${summary.activeMatchCount === 1 ? "" : "s"}`} tone="free" /> : null}
            {summary.watchingItems > 0 ? (
              <Text style={[styles.metaText, { color: colorTokens.inkMuted }]}>
                watching {summary.watchingItems}
              </Text>
            ) : null}
          </View>
          {summary.previewPhotos.length > 0 ? (
            <View style={styles.previewRow}>
              {summary.previewPhotos.map((url) => (
                <Image key={url} source={{ uri: url }} accessibilityLabel="Project pick preview" style={[styles.previewThumb, { backgroundColor: colorTokens.surfaceRaised }]} resizeMode="cover" />
              ))}
            </View>
          ) : null}
        </View>
      </KeeperCard>
    </Pressable>
  );
}

function StandaloneWantRow({ want, onStatus }: { want: Want; onStatus: (wantId: string, status: "ACTIVE" | "PAUSED" | "FILLED") => void }) {
  const colorTokens = useColorTokens();
  const statusLabel = want.status === "FILLED" ? "found ✓" : want.status === "PAUSED" ? "paused" : "watching";
  return (
    <KeeperCard tone="surface" padding={4}>
      <View style={styles.wantRow}>
        <View style={styles.wantText}>
          <Text style={[styles.wantQuery, { color: colorTokens.ink }]}>{want.query}</Text>
          <Text style={[styles.metaText, { color: colorTokens.inkMuted }]}>
            {[statusLabel, want.category, tierPaws(want.strictnessTier)].filter(Boolean).join(" · ")}
          </Text>
        </View>
        {want.status === "ACTIVE" ? (
          <View style={styles.wantActions}>
            <Pressable onPress={() => onStatus(want.id, "FILLED")} accessibilityRole="button" accessibilityLabel={`Mark ${want.query} as filled`} style={styles.wantAction}>
              <Text style={[styles.wantActionText, { color: colorTokens.freeGreen }]}>got one</Text>
            </Pressable>
            <Pressable onPress={() => onStatus(want.id, "PAUSED")} accessibilityRole="button" accessibilityLabel={`Pause ${want.query}`} style={styles.wantAction}>
              <Text style={[styles.wantActionText, { color: colorTokens.inkMuted }]}>pause</Text>
            </Pressable>
          </View>
        ) : want.status === "PAUSED" ? (
          <Pressable onPress={() => onStatus(want.id, "ACTIVE")} accessibilityRole="button" accessibilityLabel={`Resume ${want.query}`} style={styles.wantAction}>
            <Text style={[styles.wantActionText, { color: colorTokens.scanCyan }]}>resume</Text>
          </Pressable>
        ) : null}
      </View>
    </KeeperCard>
  );
}

/** Tab 2 — Projects. Free-stuff demand happens in life chapters, not isolated
 * searches: furnishing a studio, prepping for a baby, setting up a workshop.
 * Each project is a bundle of standing wants sharing one brief — area, carry
 * physics, strictness — with a durable Hoardr thread steering the whole hunt.
 * Standalone wants declared in chat sit below as one-offs. Reads the
 * offlineCache$ branches hydrated before the authed shell renders — last-known
 * projects paint on the first frame and focus revalidates silently, so the
 * spinner only appears when there is genuinely nothing to show yet. */
export default function ProjectsPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const projects = useCacheValues("projects") ?? EMPTY_PROJECTS;
  const wants = useCacheValues("wants");
  const [wantsExpanded, setWantsExpanded] = useState(false);
  const [settled, setSettled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();

  const standaloneWants = (wants ?? []).filter((want) => !want.bundleId && want.status !== "WITHDRAWN");

  const load = useCallback(async () => {
    try {
      const [nextProjects, nextWants] = await Promise.all([fetchProjects(), fetchWants()]);
      writeCache("projects", nextProjects);
      writeCache("wants", nextWants);
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load projects.");
    } finally {
      setSettled(true);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const startProject = (prompt?: string) => {
    router.push({
      pathname: "/hoardr",
      params: { surface: "project_intake", ...(prompt ? { prefill: prompt } : {}) }
    });
  };

  const setWantStatus = async (wantId: string, status: "ACTIVE" | "PAUSED" | "FILLED") => {
    try {
      await updateWantStatus(wantId, status);
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the item.");
    }
  };

  const loading = !settled && projects.length === 0;

  return (
    <View style={styles.flex}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={() => startProject()}>New project</Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error && projects.length === 0 ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {!loading && !error && projects.length === 0 ? (
          <>
            <NativeEmptyState
              title="Hunt by life chapter."
              description="Tell Hoardr what changed — a move, a baby, a new workshop — and it builds a checklist of standing wants that share one brief: your area, your car, your bar for quality."
              systemImage="folder"
              actionLabel="Start a project"
              onAction={() => startProject()}
            />
            <View style={styles.templateStack}>
              <Text style={[styles.templateHint, { color: colorTokens.inkMuted }]}>
                or start from a template
              </Text>
              <View style={styles.templateRow}>
                {starterTemplates.map((template) => (
                  <Pressable
                    key={template.key}
                    accessibilityRole="button"
                    accessibilityLabel={`Start ${template.label} project`}
                    onPress={() => startProject(template.prompt)}
                    style={[styles.templateChip, { borderColor: colorTokens.borderStrong, backgroundColor: colorTokens.surfaceRaised }]}
                  >
                    <Text style={[styles.templateChipText, { color: colorTokens.scanCyan }]}>{template.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        ) : null}

        {projects.map((summary) => (
          <ProjectCard key={summary.project.id} summary={summary} onPress={() => router.push({ pathname: "/project/[id]", params: { id: summary.project.id } })} />
        ))}

        {!loading && projects.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start another project"
            onPress={() => startProject()}
            style={[styles.newProjectCard, { borderColor: colorTokens.borderStrong }]}
          >
            <Text style={[styles.newProjectText, { color: colorTokens.scanCyan }]}>+ Start another project</Text>
          </Pressable>
        ) : null}

        {standaloneWants.length > 0 ? (
          <View style={styles.wantsSection}>
            <Pressable
              onPress={() => setWantsExpanded((current) => !current)}
              accessibilityRole="button"
              accessibilityState={{ expanded: wantsExpanded }}
              accessibilityLabel={`${wantsExpanded ? "Collapse" : "Expand"} one-off wants`}
              style={styles.wantsHeader}
            >
              <Text style={[styles.wantsHeaderText, { color: colorTokens.inkMuted }]}>
                one-off wants — {standaloneWants.length}
              </Text>
              <Text style={[styles.wantsToggle, { color: colorTokens.scanCyan }]}>{wantsExpanded ? "−" : "+"}</Text>
            </Pressable>
            {wantsExpanded ? (
              <View style={styles.wantsList}>
                {standaloneWants.map((want) => (
                  <StandaloneWantRow key={want.id} want={want} onStatus={(wantId, status) => void setWantStatus(wantId, status)} />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.itemGap },
  cardBody: { gap: rhythmTokens.rowGap },
  cardTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: rhythmTokens.cardGap },
  cardTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    lineHeight: typeScaleTokens.headline.lineHeight,
    fontWeight: "700",
    flex: 1
  },
  progressTrack: { height: 6, borderRadius: radiusTokens.chip, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: radiusTokens.chip },
  cardMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap, alignItems: "center" },
  metaText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  previewRow: { flexDirection: "row", gap: rhythmTokens.markerGap },
  previewThumb: { width: 64, height: 64, borderRadius: radiusTokens.control },
  wantRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap, padding: 4 },
  wantText: { flex: 1, gap: 3 },
  wantQuery: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.body.size
  },
  wantActions: { flexDirection: "row", gap: rhythmTokens.rowGap },
  wantAction: { minHeight: 36, justifyContent: "center" },
  wantActionText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.caption.size
  },
  templateStack: { gap: rhythmTokens.markerGap },
  templateHint: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    textAlign: "center"
  },
  templateRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.markerGap, justifyContent: "center" },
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
  newProjectCard: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radiusTokens.card,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center"
  },
  newProjectText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.body.size
  },
  wantsSection: { gap: rhythmTokens.markerGap },
  wantsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  wantsHeaderText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    letterSpacing: 0.4
  },
  wantsToggle: { fontSize: typeScaleTokens.headline.size },
  wantsList: { gap: rhythmTokens.markerGap }
});
