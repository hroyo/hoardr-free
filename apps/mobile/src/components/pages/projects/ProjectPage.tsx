import { useCallback, useState } from "react";
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchProject, passMatch, photoUrl, updateProject, updateWantStatus, type ListingPhotoView, type MatchWithContext, type ProjectDetailView } from "@/lib/api";
import { useCacheValues } from "@/lib/app-cache";
import { ErrorText } from "@/components/ui/Controls";
import { NativeEmptyState } from "@/components/ui/NativeEmptyState";

type Segment = "picks" | "list";

function wantStateChip(status: string): { label: string; tone: "free" | "scan" | "muted" } {
  if (status === "FILLED") return { label: "found ✓", tone: "free" };
  if (status === "PAUSED") return { label: "paused", tone: "muted" };
  return { label: "watching", tone: "scan" };
}

function SegmentControl({ segment, onChange }: { segment: Segment; onChange: (next: Segment) => void }) {
  const colorTokens = useColorTokens();
  const option = (key: Segment, label: string) => {
    const active = segment === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(key)}
        style={[styles.segmentOption, { backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }]}
      >
        <Text style={[styles.segmentLabel, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.segmentTrack, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
      {option("picks", "Picks")}
      {option("list", "List")}
    </View>
  );
}

function PickCard({ row, onOpen, onPass }: { row: MatchWithContext & { listing: MatchWithContext["listing"] & { photos?: ListingPhotoView[] } }; onOpen: () => void; onPass: () => void }) {
  const colorTokens = useColorTokens();
  const firstPhoto = photoUrl(row.listing.photos?.[0], "card");
  const fitPercent = Math.round(row.match.score * 100);
  return (
    <View style={[styles.pickCard, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${row.listing.title}`} pressScale={motionTokens.pressedScaleCard}>
        {firstPhoto ? (
          <Image source={{ uri: firstPhoto }} accessibilityLabel={`Photo of ${row.listing.title}`} style={[styles.pickImage, { backgroundColor: colorTokens.surfaceRaised }]} resizeMode="cover" />
        ) : null}
        <View style={styles.pickBody}>
          <View style={styles.pickTitleRow}>
            <Text style={[styles.pickTitle, { color: colorTokens.ink }]}>
              {row.listing.title}
            </Text>
            <Text style={[styles.pickFree, { color: colorTokens.freeGreen }]}>FREE</Text>
          </View>
          <Text style={[styles.pickBodyText, { color: colorTokens.ink }]}>
            {row.match.worthExplanation}
          </Text>
          <Text style={[styles.pickMeta, { color: colorTokens.scanCyan }]}>
            fit {fitPercent}% · for “{row.want.query}”{row.listing.neighborhood ? ` · ${row.listing.neighborhood}` : ""}
          </Text>
        </View>
      </Pressable>
      <View style={styles.pickActions}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open keeper ${row.listing.title}`} style={[styles.openButton, { backgroundColor: colorTokens.freeGreen }]}>
          <Text style={[styles.openButtonText, { color: colorTokens.onFreeGreen }]}>Open</Text>
        </Pressable>
        <Pressable onPress={onPass} accessibilityRole="button" accessibilityLabel={`Pass on ${row.listing.title}`} style={[styles.passButton, { borderColor: colorTokens.borderStrong }]}>
          <Text style={[styles.passButtonText, { color: colorTokens.inkMuted }]}>Pass</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Project workspace — one life chapter's hunt. Picks are keeper cards grouped
 * by the checklist slot they fill; List is the editable checklist of standing
 * wants; Scout opens the durable project thread that steers the whole hunt. */
export default function ProjectPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const projectId = params.id;
  const cachedSummary = useCacheValues("projects")?.find((summary) => summary.project.id === projectId);
  const cachedWants = useCacheValues("wants");
  const cachedMatches = useCacheValues("matches");
  const [detail, setDetail] = useState<ProjectDetailView>();
  const [segment, setSegment] = useState<Segment>("picks");
  const [settled, setSettled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      setDetail(await fetchProject(projectId));
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this project.");
    } finally {
      setSettled(true);
      setRefreshing(false);
    }
  }, [projectId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Cache seed: last-known summary + this project's wants/matches paint on the
  // first frame; the fetch swaps in the authoritative detail when it lands.
  const project = detail?.project ?? cachedSummary?.project;
  const wants = detail?.wants ?? (cachedWants ?? []).filter((want) => want.bundleId === projectId);
  const matches = (detail?.matches ?? (cachedMatches ?? []).filter((row) => row.want.bundleId === projectId)) as Array<MatchWithContext & { listing: MatchWithContext["listing"] & { photos?: ListingPhotoView[] } }>;
  const liveMatches = matches.filter((row) => row.match.status === "ALERTED" || row.match.status === "CANDIDATE");
  const filled = wants.filter((want) => want.status === "FILLED").length;
  const loading = !settled && !project;

  const openScout = () => {
    router.push({ pathname: "/scout", params: { kind: "project", bundleId: projectId ?? "", title: project?.title ?? "" } });
  };

  const pass = async (matchId: string) => {
    try {
      await passMatch(matchId);
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not pass on this match.");
    }
  };

  const toggleWant = async (wantId: string, status: "ACTIVE" | "PAUSED" | "FILLED") => {
    try {
      await updateWantStatus(wantId, status);
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the item.");
    }
  };

  const toggleProject = async () => {
    if (!project) return;
    try {
      await updateProject(project.id, { status: project.status === "PAUSED" ? "ACTIVE" : "PAUSED", propagateToWants: true });
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the project.");
    }
  };

  return (
    <View style={styles.flex}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error && !project ? <ErrorText>{error}</ErrorText> : null}
        {loading ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {project ? (
          <>
            <View style={styles.headerStack}>
              <View style={styles.headerRow}>
                <Text style={[styles.headerMeta, { color: colorTokens.scanCyan }]}>
                  {filled}/{wants.length} found · {[project.areaLabel, `${project.radiusKm} km`].filter(Boolean).join(" · ")}
                </Text>
                <Pressable onPress={() => void toggleProject()} accessibilityRole="button" accessibilityLabel={project.status === "PAUSED" ? "Resume project" : "Pause project"}>
                  <Text style={[styles.headerToggle, { color: colorTokens.scanCyan }]}>
                    {project.status === "PAUSED" ? "resume" : "pause"}
                  </Text>
                </Pressable>
              </View>
              {project.goalPrompt ? (
                <Text style={[styles.goalText, { color: colorTokens.inkMuted }]}>
                  “{project.goalPrompt}”
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={openScout}
              accessibilityRole="button"
              accessibilityLabel="Open project Scout chat"
              style={[styles.scoutLink, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.brandOrange }]}
            >
              <Text style={[styles.scoutLinkText, { color: colorTokens.ink }]}>
                Scout this project — add items, cross things off, resteer
              </Text>
              <Text style={[styles.chevron, { color: colorTokens.brandOrange }]}>›</Text>
            </Pressable>

            <SegmentControl segment={segment} onChange={setSegment} />

            {segment === "picks" ? (
              <>
                {liveMatches.length === 0 && settled ? (
                  <NativeEmptyState
                    title="Nothing worth the trip yet."
                    description="Scout is watching every item on the list. When a keeper clears the judge and your physics, it lands here."
                    systemImage="binoculars"
                  />
                ) : null}
                {liveMatches.map((row) => (
                  <PickCard
                    key={row.match.id}
                    row={row}
                    onOpen={() => router.push({ pathname: "/listing/[id]", params: { id: row.listing.id } })}
                    onPass={() => void pass(row.match.id)}
                  />
                ))}
              </>
            ) : (
              <View style={styles.wantsList}>
                {wants.map((want) => {
                  const chip = wantStateChip(want.status);
                  const itemMatches = liveMatches.filter((row) => row.want.id === want.id).length;
                  return (
                    <KeeperCard key={want.id} tone="surface" padding={4}>
                      <View style={styles.wantRow}>
                        <View style={styles.wantText}>
                          <Text style={[styles.wantQuery, { color: colorTokens.ink }]}>{want.query}</Text>
                          <Text style={[styles.wantMeta, { color: colorTokens.inkMuted }]}>
                            {itemMatches > 0 ? `${itemMatches} live pick${itemMatches === 1 ? "" : "s"}` : chip.label}
                          </Text>
                        </View>
                        <Chip label={chip.label} tone={chip.tone} />
                        {want.status === "ACTIVE" ? (
                          <View style={styles.wantActions}>
                            <Pressable onPress={() => void toggleWant(want.id, "FILLED")} accessibilityRole="button" accessibilityLabel={`Mark ${want.query} as filled`} style={styles.wantAction}>
                              <Text style={[styles.wantActionText, { color: colorTokens.freeGreen }]}>got one</Text>
                            </Pressable>
                            <Pressable onPress={() => void toggleWant(want.id, "PAUSED")} accessibilityRole="button" accessibilityLabel={`Pause ${want.query}`} style={styles.wantAction}>
                              <Text style={[styles.wantActionText, { color: colorTokens.inkMuted }]}>pause</Text>
                            </Pressable>
                          </View>
                        ) : want.status === "PAUSED" ? (
                          <Pressable onPress={() => void toggleWant(want.id, "ACTIVE")} accessibilityRole="button" accessibilityLabel={`Resume ${want.query}`} style={styles.wantAction}>
                            <Text style={[styles.wantActionText, { color: colorTokens.scanCyan }]}>resume</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </KeeperCard>
                  );
                })}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.itemGap },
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
    fontSize: typeScaleTokens.label.size
  },
  pickCard: {
    borderWidth: 1,
    borderRadius: radiusTokens.card,
    overflow: "hidden"
  },
  pickImage: { width: "100%", aspectRatio: 4 / 3 },
  pickBody: { padding: 14, gap: rhythmTokens.markerGap },
  pickTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: rhythmTokens.rowGap },
  pickTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    lineHeight: typeScaleTokens.headline.lineHeight,
    fontWeight: "700",
    flex: 1
  },
  pickFree: { fontSize: typeScaleTokens.label.size, fontWeight: "800" },
  pickBodyText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight
  },
  pickMeta: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  pickActions: { flexDirection: "row", gap: rhythmTokens.markerGap, paddingHorizontal: 14, paddingBottom: 14 },
  openButton: {
    flex: 1,
    borderRadius: radiusTokens.control,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center"
  },
  openButtonText: { fontSize: typeScaleTokens.label.size, fontWeight: "800" },
  passButton: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18
  },
  passButtonText: { fontSize: typeScaleTokens.label.size, fontWeight: "700" },
  headerStack: { gap: rhythmTokens.markerGap },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: rhythmTokens.cardGap },
  headerMeta: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  headerToggle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.caption.size
  },
  goalText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  scoutLink: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 14,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  scoutLinkText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.body.size,
    flex: 1
  },
  chevron: { fontSize: typeScaleTokens.headline.size },
  wantsList: { gap: rhythmTokens.markerGap },
  wantRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap },
  wantText: { flex: 1, gap: 3 },
  wantQuery: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.body.size
  },
  wantMeta: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  wantActions: { flexDirection: "row", gap: rhythmTokens.markerGap },
  wantAction: { minHeight: 36, justifyContent: "center" },
  wantActionText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "700",
    fontSize: typeScaleTokens.caption.size
  }
});
