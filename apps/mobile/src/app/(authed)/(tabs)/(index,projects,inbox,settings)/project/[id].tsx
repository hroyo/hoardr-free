import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { fetchProject, passMatch, photoUrl, updateProject, updateWantStatus, type ListingPhotoView, type MatchWithContext, type ProjectDetailView } from "@/lib/api";
import { ErrorText } from "@/components/controls";
import { NativeEmptyState } from "@/components/native-empty-state";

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
        style={{ flex: 1, minHeight: 36, borderRadius: radiusTokens.control, alignItems: "center", justifyContent: "center", backgroundColor: active ? colorTokens.surfaceRaised : "transparent" }}
      >
        <Text style={{ color: active ? colorTokens.ink : colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: active ? "800" : "600", fontSize: typeScaleTokens.label.size }}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: "row", backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.control, padding: 3 }}>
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
    <View style={{ backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle, borderWidth: 1, borderRadius: radiusTokens.card, overflow: "hidden" }}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${row.listing.title}`} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
        {firstPhoto ? (
          <Image source={{ uri: firstPhoto }} accessibilityLabel={`Photo of ${row.listing.title}`} style={{ width: "100%", aspectRatio: 4 / 3, backgroundColor: colorTokens.surfaceRaised }} resizeMode="cover" />
        ) : null}
        <View style={{ padding: 14, gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
            <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.headline.size, lineHeight: typeScaleTokens.headline.lineHeight, fontWeight: "700", flex: 1 }}>
              {row.listing.title}
            </Text>
            <Text style={{ color: colorTokens.freeGreen, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>FREE</Text>
          </View>
          <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.body.size, lineHeight: typeScaleTokens.body.lineHeight }}>
            {row.match.worthExplanation}
          </Text>
          <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
            fit {fitPercent}% · for “{row.want.query}”{row.listing.neighborhood ? ` · ${row.listing.neighborhood}` : ""}
          </Text>
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingBottom: 14 }}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open keeper ${row.listing.title}`} style={{ flex: 1, backgroundColor: colorTokens.freeGreen, borderRadius: radiusTokens.control, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colorTokens.background, fontSize: typeScaleTokens.label.size, fontWeight: "800" }}>Open</Text>
        </Pressable>
        <Pressable onPress={onPass} accessibilityRole="button" accessibilityLabel={`Pass on ${row.listing.title}`} style={{ borderColor: colorTokens.borderStrong, borderWidth: 1, borderRadius: radiusTokens.control, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 }}>
          <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.label.size, fontWeight: "700" }}>Pass</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Project workspace — one life chapter's hunt. Picks are keeper cards grouped
 * by the checklist slot they fill; List is the editable checklist of standing
 * wants; Scout opens the durable project thread that steers the whole hunt. */
export default function ProjectWorkspaceScreen() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const projectId = params.id;
  const [detail, setDetail] = useState<ProjectDetailView>();
  const [segment, setSegment] = useState<Segment>("picks");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!projectId) return;
    setError(undefined);
    try {
      setDetail(await fetchProject(projectId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this project.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const project = detail?.project;
  const wants = detail?.wants ?? [];
  const matches = (detail?.matches ?? []) as Array<MatchWithContext & { listing: MatchWithContext["listing"] & { photos?: ListingPhotoView[] } }>;
  const liveMatches = matches.filter((row) => row.match.status === "ALERTED" || row.match.status === "CANDIDATE");
  const filled = wants.filter((want) => want.status === "FILLED").length;

  const openScout = () => {
  const colorTokens = useColorTokens();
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
    <View style={{ flex: 1, backgroundColor: colorTokens.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingTop: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center", gap: 14 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} tintColor={colorTokens.freeGreen} />}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
        {loading && !detail ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

        {project ? (
          <>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                  {filled}/{wants.length} found · {[project.areaLabel, `${project.radiusKm} km`].filter(Boolean).join(" · ")}
                </Text>
                <Pressable onPress={() => void toggleProject()} accessibilityRole="button" accessibilityLabel={project.status === "PAUSED" ? "Resume project" : "Pause project"}>
                  <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.caption.size }}>
                    {project.status === "PAUSED" ? "resume" : "pause"}
                  </Text>
                </Pressable>
              </View>
              {project.goalPrompt ? (
                <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontSize: typeScaleTokens.caption.size, lineHeight: typeScaleTokens.caption.lineHeight }}>
                  “{project.goalPrompt}”
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={openScout}
              accessibilityRole="button"
              accessibilityLabel="Open project Scout chat"
              style={{ backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.brandOrange, borderWidth: 1, borderRadius: radiusTokens.control, paddingHorizontal: 14, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
            >
              <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.body.size, flex: 1 }}>
                Scout this project — add items, cross things off, resteer
              </Text>
              <Text style={{ color: colorTokens.brandOrange, fontSize: typeScaleTokens.headline.size }}>›</Text>
            </Pressable>

            <SegmentControl segment={segment} onChange={setSegment} />

            {segment === "picks" ? (
              <>
                {liveMatches.length === 0 && !loading ? (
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
              <View style={{ gap: 8 }}>
                {wants.map((want) => {
                  const chip = wantStateChip(want.status);
                  const itemMatches = liveMatches.filter((row) => row.want.id === want.id).length;
                  return (
                    <KeeperCard key={want.id} tone="surface" padding={4}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={{ color: colorTokens.ink, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.body.size }}>{want.query}</Text>
                          <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.functionalMono, fontSize: typeScaleTokens.caption.size }}>
                            {itemMatches > 0 ? `${itemMatches} live pick${itemMatches === 1 ? "" : "s"}` : chip.label}
                          </Text>
                        </View>
                        <Chip label={chip.label} tone={chip.tone} />
                        {want.status === "ACTIVE" ? (
                          <View style={{ flexDirection: "row", gap: 8 }}>
                            <Pressable onPress={() => void toggleWant(want.id, "FILLED")} accessibilityRole="button" accessibilityLabel={`Mark ${want.query} as filled`} style={{ minHeight: 36, justifyContent: "center" }}>
                              <Text style={{ color: colorTokens.freeGreen, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.caption.size }}>got one</Text>
                            </Pressable>
                            <Pressable onPress={() => void toggleWant(want.id, "PAUSED")} accessibilityRole="button" accessibilityLabel={`Pause ${want.query}`} style={{ minHeight: 36, justifyContent: "center" }}>
                              <Text style={{ color: colorTokens.inkMuted, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.caption.size }}>pause</Text>
                            </Pressable>
                          </View>
                        ) : want.status === "PAUSED" ? (
                          <Pressable onPress={() => void toggleWant(want.id, "ACTIVE")} accessibilityRole="button" accessibilityLabel={`Resume ${want.query}`} style={{ minHeight: 36, justifyContent: "center" }}>
                            <Text style={{ color: colorTokens.scanCyan, fontFamily: fontFamilyTokens.brandSans, fontWeight: "700", fontSize: typeScaleTokens.caption.size }}>resume</Text>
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
