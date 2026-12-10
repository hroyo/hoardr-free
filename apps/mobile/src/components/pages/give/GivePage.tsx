import { useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useRouter } from "expo-router";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { createListing, draftListingFromPhotos, uploadListingPhoto, type ListingDraftView } from "@/lib/api";
import { readApproximateArea } from "@/lib/device-location";
import { ActionButton, ErrorText } from "@/components/ui/Controls";

type PreparedPhoto = { uri: string; base64: string };
type UploadedPhoto = { id: string; uri: string };

async function toPreparedPhoto(uri: string): Promise<PreparedPhoto | undefined> {
  const manipulated = await manipulateAsync(uri, [{ resize: { width: 1280 } }], {
    compress: 0.72,
    format: SaveFormat.JPEG,
    base64: true
  });
  return manipulated.base64 ? { uri: manipulated.uri, base64: manipulated.base64 } : undefined;
}

function labelize(value: string): string {
  return value.replaceAll("_", " ");
}

function DraftField({ label, value, onChangeText, multiline, placeholder }: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const colorTokens = useColorTokens();
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: colorTokens.scanCyan }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colorTokens.inkPlaceholder}
        style={[styles.fieldInput, {
          color: colorTokens.ink,
          backgroundColor: colorTokens.surfaceInputStart,
          borderColor: colorTokens.borderSubtle,
          paddingVertical: multiline ? 10 : 0,
          minHeight: multiline ? 88 : 44,
          textAlignVertical: multiline ? "top" : "center"
        }]}
      />
    </View>
  );
}

/** Give — the chat-generated listing flow. Photos land first; the same tier-1
 * JEV battery the judge runs extracts category, condition, carry size, and
 * friction caveats into an editable draft card. The model drafts, the human
 * edits anything by tap, and only the explicit Post button publishes. */
export default function GivePage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<ListingDraftView>();
  const [draftId, setDraftId] = useState<string>();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [extractionNotes, setExtractionNotes] = useState<string>();
  const [busy, setBusy] = useState<"photos" | "draft" | "post" | undefined>();
  const [error, setError] = useState<string>();

  const uploadPrepared = async (prepared: PreparedPhoto[]) => {
    const uploaded: UploadedPhoto[] = [];
    for (const [index, photo] of prepared.entries()) {
      const result = await uploadListingPhoto({ base64: photo.base64, contentType: "image/jpeg", position: photos.length + index });
      uploaded.push({ id: result.id, uri: photo.uri });
    }
    return uploaded;
  };

  const draftFrom = async (uploaded: UploadedPhoto[], noteText: string, areaHint?: { neighborhood?: string }) => {
    setBusy("draft");
    setError(undefined);
    try {
      const result = await draftListingFromPhotos({
        photoIds: uploaded.map((photo) => photo.id),
        ...(noteText.trim() ? { note: noteText.trim() } : {}),
        ...(areaHint?.neighborhood ? { neighborhood: areaHint.neighborhood } : {})
      });
      setDraft(result.draft);
      setDraftId(result.draftId);
      setTitle(result.draft.title);
      setDescription(result.draft.description);
      if (result.draft.neighborhood) setNeighborhood(result.draft.neighborhood);
      setExtractionNotes(result.extraction.notes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not draft from these photos.");
    } finally {
      setBusy(undefined);
    }
  };

  const addPhotos = async (source: "camera" | "library") => {
    setError(undefined);
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError("Camera permission is required to photograph what you're giving.");
          return;
        }
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setError("Photo library permission is required to attach photos.");
          return;
        }
      }
      const result = source === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.8, base64: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 4, quality: 0.8, base64: false });
      if (result.canceled) return;
      setBusy("photos");
      const prepared: PreparedPhoto[] = [];
      for (const asset of result.assets.slice(0, 4 - photos.length)) {
        const photo = await toPreparedPhoto(asset.uri);
        if (photo) prepared.push(photo);
      }
      const uploaded = await uploadPrepared(prepared);
      const all = [...photos, ...uploaded].slice(0, 4);
      setPhotos(all);
      setBusy(undefined);
      if (uploaded.length > 0) {
        // Area hint — never blocking; approximate only.
        const area = await readApproximateArea().catch(() => undefined);
        if (area?.label && !neighborhood) setNeighborhood(area.label);
        await draftFrom(all, note, { ...(area?.label ? { neighborhood: area.label } : {}) });
      }
    } catch (cause) {
      setBusy(undefined);
      setError(cause instanceof Error ? cause.message : "Could not prepare photos.");
    }
  };

  const post = async () => {
    if (!draft || photos.length === 0) return;
    setBusy("post");
    setError(undefined);
    try {
      const area = await readApproximateArea().catch(() => undefined);
      await createListing({
        title: title.trim(),
        description: description.trim(),
        category: draft.canonicalCategory,
        ...(neighborhood.trim() ? { neighborhood: neighborhood.trim() } : {}),
        ...(area ? { latitude: area.latitude, longitude: area.longitude } : {}),
        photoIds: photos.map((photo) => photo.id),
        ...(draftId ? { draftId } : {}),
        attributesJson: {
          conditionGrade: draft.conditionGrade,
          canonicalCategory: draft.canonicalCategory,
          ...(draft.subcategory ? { subcategory: draft.subcategory } : {}),
          sizeClass: draft.sizeClass,
          carryCrew: draft.carryCrew,
          ...(draft.material ? { material: draft.material } : {})
        }
      });
      router.back();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not post the listing.");
      setBusy(undefined);
    }
  };

  return (
    <View style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.listContent}>
        {error ? <ErrorText>{error}</ErrorText> : null}

        {photos.length === 0 ? (
          <KeeperCard tone="surface" padding={5}>
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>📷</Text>
              <Text style={[styles.emptyTitle, { color: colorTokens.ink }]}>
                Snap it. Hoardr drafts the listing.
              </Text>
              <Text style={[styles.emptyBody, { color: colorTokens.inkMuted }]}>
                1–4 honest photos. The same judge battery that filters the pile extracts category, condition, and carry size — you edit anything before it goes live.
              </Text>
              <View style={styles.emptyActions}>
                <ActionButton label="Take photo" onPress={() => void addPhotos("camera")} tone="free" fullWidth={false} />
                <ActionButton label="Pick photos" onPress={() => void addPhotos("library")} tone="scan" variant="plain" fullWidth={false} />
              </View>
            </View>
          </KeeperCard>
        ) : (
          <>
            <View style={styles.photoRow}>
              {photos.map((photo) => (
                <Image key={photo.id} source={{ uri: photo.uri }} accessibilityLabel="Listing photo" style={[styles.photoThumb, { backgroundColor: colorTokens.surfaceRaised }]} resizeMode="cover" />
              ))}
              {photos.length < 4 ? (
                <Pressable onPress={() => void addPhotos("library")} accessibilityRole="button" accessibilityLabel="Add another photo" style={[styles.photoAdd, { borderColor: colorTokens.borderStrong }]}>
                  <Text style={[styles.photoAddGlyph, { color: colorTokens.scanCyan }]}>+</Text>
                </Pressable>
              ) : null}
            </View>

            {!draft ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colorTokens.scanCyan }]}>
                    Anything worth knowing? (optional)
                  </Text>
                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    multiline
                    placeholder="porch pickup till 6pm, slight scratch on left leg…"
                    placeholderTextColor={colorTokens.inkPlaceholder}
                    style={[styles.noteInput, { color: colorTokens.ink, backgroundColor: colorTokens.surfaceInputStart, borderColor: colorTokens.borderSubtle }]}
                  />
                </View>
                {busy === "draft" || busy === "photos" ? (
                  <View style={styles.busyRow}>
                    <ActivityIndicator color={colorTokens.scanCyan} />
                    <Text style={[styles.busyText, { color: colorTokens.scanCyan }]}>
                      judge battery reading your photos…
                    </Text>
                  </View>
                ) : (
                  <ActionButton label="Draft the listing" onPress={() => void draftFrom(photos, note)} tone="scan" />
                )}
              </>
            ) : (
              <KeeperCard tone="surface" padding={4}>
                <View style={styles.draftStack}>
                  <View style={styles.chipRow}>
                    <Chip label={labelize(draft.subcategory ?? draft.canonicalCategory)} tone="scan" />
                    {draft.conditionGrade !== "unknown" ? <Chip label={labelize(draft.conditionGrade)} tone="free" /> : null}
                    {draft.carryCrew !== "unknown" ? <Chip label={labelize(draft.carryCrew)} tone="muted" /> : null}
                    {draft.sizeClass !== "unknown" ? <Chip label={labelize(draft.sizeClass)} tone="muted" /> : null}
                  </View>
                  <DraftField label="Title" value={title} onChangeText={setTitle} />
                  <DraftField label="Description" value={description} onChangeText={setDescription} multiline />
                  <DraftField label="Neighborhood" value={neighborhood} onChangeText={setNeighborhood} placeholder="Mission, SF" />
                  {draft.caveats.length > 0 ? (
                    <View style={styles.fieldGroup}>
                      {draft.caveats.map((caveat) => (
                        <Text key={caveat} style={[styles.monoText, { color: colorTokens.inkMuted }]}>
                          · {caveat}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                  {extractionNotes ? (
                    <Text style={[styles.monoText, { color: colorTokens.inkMuted }]}>
                      {extractionNotes}
                    </Text>
                  ) : null}
                  <ActionButton
                    label={busy === "post" ? "Posting…" : "Post for free"}
                    onPress={() => void post()}
                    tone="free"
                    disabled={busy === "post" || title.trim().length < 2}
                  />
                  <Text style={[styles.footnote, { color: colorTokens.inkMuted }]}>
                    The model drafts — you confirm. Nothing goes live until this button.
                  </Text>
                </View>
              </KeeperCard>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listContent: { padding: 20, paddingTop: 12, paddingBottom: 40, maxWidth: 760, width: "100%", alignSelf: "center", gap: rhythmTokens.itemGap },
  fieldGroup: { gap: rhythmTokens.titleToBody },
  fieldLabel: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5
  },
  fieldInput: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size
  },
  emptyState: { gap: rhythmTokens.itemGap, alignItems: "center", paddingVertical: 18 },
  emptyIcon: { fontSize: typeScaleTokens.display.size },
  emptyTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    fontWeight: "800",
    textAlign: "center"
  },
  emptyBody: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight,
    textAlign: "center"
  },
  emptyActions: { flexDirection: "row", gap: rhythmTokens.rowGap },
  photoRow: { flexDirection: "row", gap: rhythmTokens.markerGap },
  photoThumb: { width: 72, height: 72, borderRadius: radiusTokens.control },
  photoAdd: {
    width: 72,
    height: 72,
    borderRadius: radiusTokens.control,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center"
  },
  photoAddGlyph: { fontSize: typeScaleTokens.headline.size },
  noteInput: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 72,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    textAlignVertical: "top"
  },
  busyRow: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.rowGap },
  busyText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  draftStack: { gap: rhythmTokens.cardGap },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: rhythmTokens.chipGap },
  monoText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  footnote: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight,
    textAlign: "center"
  }
});
