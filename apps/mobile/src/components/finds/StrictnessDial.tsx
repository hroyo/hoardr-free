import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useValue } from "@legendapp/state/react";
import { useColorTokens } from "@hoardr/ui";
import { fontFamilyTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { findsFeed$, type FeedStrictness } from "@/lib/finds-feed";
import { uiHaptics } from "@/lib/haptics";
import { STRICTNESS_TIERS } from "./strictness-tiers";

export { STRICTNESS_TIERS } from "./strictness-tiers";

/** Cross-platform fallback — three stepped rung buttons. iOS forks this file
 * (strictness-dial.ios.tsx) with the real SwiftUI slider. */
export function StrictnessDial() {
  const colorTokens = useColorTokens();
  const tier = useValue(findsFeed$.strictness);
  const active = STRICTNESS_TIERS[tier];
  return (
    <View style={styles.stack}>
      <View style={styles.rungs}>
        {STRICTNESS_TIERS.map((rung, index) => {
          const selected = index === tier;
          return (
            <Pressable
              key={rung.name}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`Strictness ${rung.name}`}
              onPress={() => {
                if (index === tier) return;
                findsFeed$.strictness.set(index as FeedStrictness);
                uiHaptics.selection();
              }}
              style={[
                styles.rung,
                {
                  borderColor: selected ? colorTokens.brandOrange : colorTokens.borderSubtle,
                  backgroundColor: selected ? colorTokens.surfaceRaised : "transparent"
                }
              ]}
            >
              <Text
                style={[
                  styles.rungLabel,
                  { color: selected ? colorTokens.brandOrange : colorTokens.inkMuted, fontWeight: selected ? "800" : "600" }
                ]}
              >
                {rung.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.blurb, { color: colorTokens.inkMuted }]}>
        {active.blurb}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: rhythmTokens.markerGap },
  rungs: { flexDirection: "row", gap: rhythmTokens.markerGap },
  rung: {
    flex: 1,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radiusTokens.chip,
    borderWidth: 1
  },
  rungLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  blurb: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  }
});
