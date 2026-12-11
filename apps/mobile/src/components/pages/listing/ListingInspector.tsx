import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { ScaledTextInput as TextInput } from "@/components/ui/ScaledTextInput";
import { copyTextToClipboard } from "@/lib/agent-keys-clipboard";
import { flagListing, type ListingFlagReason } from "@/lib/api";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import type { ListingDebugView } from "@/lib/api";

/** Founder verification surface (plan 21): renders everything the pipeline
 * wrote about a listing — latest verdict, the tier-1 battery receipt
 * (typedAnswersJson incl. jevRaw), deterministic checks, veto reasons,
 * structured attrs, the Curator's desire_profile, verified requires tags,
 * and raw ingest attributesJson. Values are selectable so oddities can be
 * copy-pasted into the audit docs. Dev builds only — the fetch itself is
 * gated on __DEV__ upstream. */

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

function kvText(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function KV({ label, value }: { label: string; value: unknown }) {
  const colorTokens = useColorTokens();
  if (isEmpty(value)) return null;
  return (
    <View style={styles.kv}>
      <Text style={[styles.kvKey, { color: colorTokens.scanCyan }]}>{label}</Text>
      <Text selectable style={[styles.kvVal, { color: colorTokens.ink }]}>{kvText(value)}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colorTokens = useColorTokens();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colorTokens.brandOrange }]}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ObjectEntries({ record }: { record: Record<string, unknown> }) {
  return <>{Object.entries(record).map(([key, value]) => <KV key={key} label={key} value={value} />)}</>;
}

const FLAG_REASONS: Array<{ reason: ListingFlagReason; label: string }> = [
  { reason: "wrong_category", label: "wrong category" },
  { reason: "missing_canonical", label: "missing canonical" },
  { reason: "needs_audit", label: "needs audit" },
  { reason: "other", label: "other" }
];

export function ListingInspector({ debug, listingId }: { debug?: ListingDebugView; listingId?: string }) {
  const colorTokens = useColorTokens();
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [flagReason, setFlagReason] = useState<ListingFlagReason | null>(null);
  const [flagNote, setFlagNote] = useState("");
  const [flagState, setFlagState] = useState<"idle" | "sending" | "flagged" | "error">("idle");
  const [flagMessage, setFlagMessage] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const verdict = debug?.verdict;
  const receipt = verdict?.receipt;
  if (!debug || (!verdict && isEmpty(debug.desire) && isEmpty(debug.attributesJson))) return null;

  const copyAll = async () => {
    await copyTextToClipboard(JSON.stringify(debug, null, 2));
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    setCopied(true);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  const submitFlag = async () => {
    if (!flagReason || !listingId || flagState === "sending") return;
    setFlagState("sending");
    setFlagMessage(null);
    try {
      const note = flagNote.trim();
      const result = await flagListing(listingId, { reason: flagReason, ...(note ? { note } : {}) });
      setFlagState("flagged");
      setFlagMessage(result.deduped ? `flag updated — ${result.flag.reason}` : `flagged — ${result.flag.reason} · ${result.flag.status}`);
    } catch (error) {
      setFlagState("error");
      // Server gate failures are honest feedback — render verbatim.
      setFlagMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Classification inspector"
        onPress={() => setOpen(!open)}
        style={styles.header}
      >
        <Text style={[styles.headerText, { color: colorTokens.inkMuted }]}>inspector · judge + curator</Text>
        <View style={styles.headerRight}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy inspector data to clipboard"
            onPress={copyAll}
            hitSlop={8}
          >
            <Text style={[styles.copyText, { color: copied ? colorTokens.freeGreen : colorTokens.inkMuted }]}>
              {copied ? "copied ✓" : "⧉ copy"}
            </Text>
          </Pressable>
          <Text style={[styles.headerGlyph, { color: colorTokens.inkMuted }]}>{open ? "−" : "+"}</Text>
        </View>
      </Pressable>
      {open ? (
        <View style={styles.body}>
          {verdict ? (
            <Section title="verdict">
              <KV label="verdict" value={verdict.verdict} />
              <KV label="confidence" value={verdict.confidence} />
              <KV label="conditionGrade" value={verdict.conditionGrade} />
              <KV label="scamRisk" value={verdict.scamRisk} />
              <KV label="policyVersionId" value={verdict.policyVersionId} />
              <KV label="modelCostMicros" value={verdict.modelCostMicros} />
              <KV label="createdAt" value={verdict.createdAt} />
              <KV label="worthExplanation" value={verdict.worthExplanation} />
            </Section>
          ) : (
            <Text style={[styles.none, { color: colorTokens.inkMuted }]}>no verdict on record (never judged / unjudged listing)</Text>
          )}

          {listingId ? (
            <View style={styles.flagBlock}>
              <View style={styles.flagChips}>
                {FLAG_REASONS.map(({ reason, label }) => (
                  <Pressable
                    key={reason}
                    accessibilityRole="button"
                    accessibilityLabel={`Flag as ${label}`}
                    onPress={() => setFlagReason(flagReason === reason ? null : reason)}
                    style={[styles.flagChip, { borderColor: flagReason === reason ? colorTokens.brandOrange : colorTokens.borderSubtle }]}
                  >
                    <Text style={[styles.flagChipText, { color: flagReason === reason ? colorTokens.brandOrange : colorTokens.inkMuted }]}>
                      🚩 {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {flagReason ? (
                <View style={styles.flagForm}>
                  <TextInput
                    value={flagNote}
                    onChangeText={setFlagNote}
                    placeholder="note (optional) — what looks wrong?"
                    placeholderTextColor={colorTokens.inkMuted}
                    style={[styles.flagNote, { color: colorTokens.ink, borderColor: colorTokens.borderSubtle }]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Send flag"
                    onPress={submitFlag}
                    style={[styles.flagSend, { borderColor: colorTokens.brandOrange }]}
                  >
                    <Text style={[styles.flagChipText, { color: colorTokens.brandOrange }]}>
                      {flagState === "sending" ? "flagging…" : "flag it"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {flagMessage ? (
                <Text style={[styles.flagMsg, { color: flagState === "error" ? colorTokens.brandOrange : colorTokens.freeGreen }]}>{flagMessage}</Text>
              ) : null}
            </View>
          ) : null}

          {receipt?.deterministicChecks?.length ? (
            <Section title="deterministic checks">
              {receipt.deterministicChecks.map((check) => (
                <View key={check.key} style={styles.kv}>
                  <Text style={[styles.kvKey, { color: check.passed ? colorTokens.freeGreen : colorTokens.inkMuted }]}>
                    {check.passed ? "✓" : "✗"} {check.key}
                  </Text>
                  {check.detail ? <Text selectable style={[styles.kvVal, { color: colorTokens.inkMuted }]}>{check.detail}</Text> : null}
                </View>
              ))}
            </Section>
          ) : null}

          {receipt?.vetoReasons?.length ? (
            <Section title="veto reasons">
              {receipt.vetoReasons.map((reason, index) => (
                <Text key={index} selectable style={[styles.kvVal, { color: colorTokens.ink }]}>· {reason}</Text>
              ))}
            </Section>
          ) : null}

          {!isEmpty(receipt?.typedAnswersJson) ? (
            <Section title="battery answers (typedAnswersJson)">
              <ObjectEntries record={receipt!.typedAnswersJson!} />
            </Section>
          ) : null}

          {!isEmpty(verdict?.structuredAttributesJson) ? (
            <Section title="structured attributes">
              <ObjectEntries record={verdict!.structuredAttributesJson!} />
            </Section>
          ) : null}

          {!isEmpty(debug.desire) ? (
            <Section title="curator (desire_profile)">
              <ObjectEntries record={debug.desire!} />
            </Section>
          ) : (
            <Text style={[styles.none, { color: colorTokens.inkMuted }]}>no desire profile — listing predates or skipped the sweep</Text>
          )}

          {!isEmpty(debug.requires) ? (
            <Section title="requires (verified)">
              <ObjectEntries record={debug.requires!} />
            </Section>
          ) : null}

          {!isEmpty(receipt?.evidenceRefs) ? (
            <Section title="evidence refs">
              {receipt!.evidenceRefs!.map((ref, index) => (
                <Text key={index} selectable style={[styles.kvVal, { color: colorTokens.inkMuted }]}>· {ref}</Text>
              ))}
            </Section>
          ) : null}

          {!isEmpty(debug.attributesJson) ? (
            <Section title="attributesJson (raw ingest)">
              <ObjectEntries record={debug.attributesJson!} />
            </Section>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radiusTokens.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: "dashed",
    padding: 14,
    gap: rhythmTokens.rowGap
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 },
  headerText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    letterSpacing: 0.5,
    textTransform: "uppercase"
  },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  copyText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    letterSpacing: 0.3
  },
  headerGlyph: { fontSize: typeScaleTokens.headline.size, fontWeight: "700" },
  body: { gap: rhythmTokens.itemGap },
  section: { gap: rhythmTokens.titleToBody },
  sectionTitle: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700",
    letterSpacing: 0.4
  },
  sectionBody: { gap: rhythmTokens.markerGap },
  kv: { gap: 2 },
  kvKey: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size - 1
  },
  kvVal: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size - 1,
    lineHeight: typeScaleTokens.caption.lineHeight - 1
  },
  none: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size,
    fontStyle: "italic"
  },
  flagBlock: { gap: rhythmTokens.markerGap },
  flagChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  flagChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  flagChipText: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size - 1
  },
  flagForm: { flexDirection: "row", gap: 8, alignItems: "center" },
  flagNote: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size - 1
  },
  flagSend: {
    borderWidth: 1,
    borderRadius: radiusTokens.control,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  flagMsg: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size - 1
  }
});
