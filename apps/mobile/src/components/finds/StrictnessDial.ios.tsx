import { StyleSheet, View } from "react-native";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { Host } from "@expo/ui";
import { Slider } from "@expo/ui/swift-ui";
import { accessibilityLabel } from "@expo/ui/swift-ui/modifiers";
import { useValue } from "@legendapp/state/react";
import { useColorSchemeName, useColorTokens } from "@hoardr/ui";
import { fontFamilyTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { findsFeed$, type FeedStrictness } from "@/lib/finds-feed";
import { uiHaptics } from "@/lib/haptics";
import { STRICTNESS_TIERS } from "./strictness-tiers";

export { STRICTNESS_TIERS } from "./strictness-tiers";

/** iOS strictness dial — a real SwiftUI Slider with three snapped rungs
 * (Chill / Picky / Full Raccoon). onValueChange sets the feed atom directly:
 * the filtered selector re-derives per snap, mid-drag, no fetch. */
export function StrictnessDial() {
  const scheme = useColorSchemeName();
  const colorTokens = useColorTokens();
  const tier = useValue(findsFeed$.strictness);
  const active = STRICTNESS_TIERS[tier];
  return (
    <View style={styles.stack}>
      <Host colorScheme={scheme} seedColor={colorTokens.brandOrange} style={styles.host}>
        <Slider
          value={tier}
          min={0}
          max={2}
          step={1}
          onValueChange={(value) => {
            // Fires mid-drag; tick only when the rounded rung actually changes.
            const next = Math.round(value) as FeedStrictness;
            if (next === findsFeed$.strictness.peek()) return;
            findsFeed$.strictness.set(next);
            uiHaptics.selection();
          }}
          modifiers={[accessibilityLabel(`Strictness: ${active.name}`)]}
        />
      </Host>
      <View style={styles.rungs}>
        {STRICTNESS_TIERS.map((rung, index) => (
          <Text
            key={rung.name}
            style={[
              styles.rungLabel,
              {
                textAlign: index === 0 ? "left" : index === 1 ? "center" : "right",
                color: index === tier ? colorTokens.brandOrange : colorTokens.inkMuted,
                fontWeight: index === tier ? "800" : "600"
              }
            ]}
          >
            {rung.name}
          </Text>
        ))}
      </View>
      <Text style={[styles.blurb, { color: colorTokens.inkMuted }]}>
        {active.blurb}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: rhythmTokens.chipGap },
  host: { height: 36 },
  rungs: { flexDirection: "row" },
  rungLabel: {
    flex: 1,
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  blurb: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  }
});
