import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchProjects, type ProjectSummaryView } from "@/lib/api";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

const starterTemplates = [
  { key: "furnish", label: "Furnish a place", prompt: "I'm moving and need to furnish a new place." },
  { key: "baby", label: "New baby", prompt: "I'm expecting a baby and need baby gear." },
  { key: "workshop", label: "Workshop", prompt: "I'm setting up a workshop and need tools and workbenches." }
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
      style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
    >
      <KeeperCard tone="surface" padding={4}>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>
              {project.title}
            </Text>
            <Chip label={`${summary.filledItems}/${summary.totalItems} found`} tone={summary.filledItems === summary.totalItems && summary.totalItems > 0 ? "free" : "scan"} />
          </View>
          <View style={{ height: 6, borderRadius: radiusTokens.chip, backgroundColor: colorTokens.surfaceRaised, overflow: "hidden" }}>
            <View style={{ width: `${Math.round(progress * 100)}%`, height: "100%", backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.chip }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
              {[project.areaLabel, `${project.radiusKm} km`, tierPaws(project.strictnessTier)].filter(Boolean).join(" · ")}
            </Text>
            {paused ? <Chip label="paused" tone="muted" /> : null}
            {summary.activeMatchCount > 0 ? <Chip label={`${summary.activeMatchCount} new pick${summary.activeMatchCount === 1 ? "" : "s"}`} tone="free" /> : null}
            {summary.watchingItems > 0 ? (
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                watching {summary.watchingItems}
              </Text>
            ) : null}
          </View>
          {summary.previewPhotos.length > 0 ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {summary.previewPhotos.map((url) => (
                <Image key={url} source={{ uri: url }} accessibilityLabel="Project pick preview" style={{ width: 64, height: 64, borderRadius: radiusTokens.control, backgroundColor: colorTokens.surfaceRaised }} resizeMode="cover" />
              ))}
            </View>
          ) : null}
        </View>
      </KeeperCard>
    </Pressable>
  );
}

/** Tab 2 — Projects. Free-stuff demand happens in life chapters, not isolated
 * searches: furnishing a studio, prepping for a baby, setting up a workshop.
 * Each project is a bundle of standing wants sharing one brief — area, carry
 * physics, strictness — with a durable Scout thread steering the whole hunt. */
export default function ProjectsScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummaryView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      setProjects(await fetchProjects());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const startProject = (prompt?: string) => {
  const colorTokens = useColorTokens();
    router.push({ pathname: "/scout", params: { kind: "project", ...(prompt ? { prefill: prompt } : {}) } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={() => startProject()}>New project</Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {!loading && projects.length === 0 ? (
          <>
            <NativeEmptyState
              title="Hunt by life chapter."
              description="Tell Scout what changed — a move, a baby, a new workshop — and it builds a checklist of standing wants that share one brief: your area, your car, your bar for quality."
              systemImage="folder"
              actionLabel="Start a project"
              onAction={() => startProject()}
            />
            <View style={{ gap: 8 }}>
              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size, textAlign: "center" }}>
                or start from a template
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                {starterTemplates.map((template) => (
                  <Pressable
                    key={template.key}
                    accessibilityRole="button"
                    accessibilityLabel={`Start ${template.label} project`}
                    onPress={() => startProject(template.prompt)}
                    style={{ borderColor: colorTokens.borderStrong, borderWidth: 1, borderRadius: radiusTokens.chip, paddingHorizontal: 14, minHeight: 40, justifyContent: "center", backgroundColor: colorTokens.surfaceRaised }}
                  >
                    <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.label.size }}>{template.label}</Text>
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
            style={{ borderColor: colorTokens.borderStrong, borderWidth: 1, borderStyle: "dashed", borderRadius: radiusTokens.card, minHeight: 56, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.body.size }}>+ Start another project</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
