import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useColorTokens } from "@hoardr/ui";
import { spacingTokens } from "@hoardr/brand";
import { ActionButton, ScreenIntro } from "@/components/ui/Controls";

/** Unmatched-route fallback. Any deep link that doesn't resolve lands here;
 * the only way out is back to the finds feed. */
export default function NotFoundPage() {
  const router = useRouter();
  const colorTokens = useColorTokens();
  return (
    <View style={[styles.wrap, { backgroundColor: colorTokens.background }]}>
      <ScreenIntro title="Nothing here" body="This find may have been claimed, expired, or the link is stale." />
      <ActionButton label="Back to finds" onPress={() => router.replace("/")} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: spacingTokens[5], gap: 24 }
});
