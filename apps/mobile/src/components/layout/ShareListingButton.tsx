import { StyleSheet } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { Ionicons } from "@expo/vector-icons";
import { SymbolView } from "expo-symbols";
import { useLocalSearchParams } from "expo-router";
import { radiusTokens, sizeTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { readPrimedListing } from "@/lib/listing-handoff";
import { useShareListing } from "@/lib/use-share-listing";

/** Round chrome button that opens the system share sheet for a listing. The
 * glyph flips to a check when the web clipboard fallback copied the link —
 * native never reaches that state (the OS sheet is its own confirmation). */
export function ShareListingButton({ id, title }: { id: string; title?: string }) {
  const colorTokens = useColorTokens();
  const { copied, share } = useShareListing();
  const tint = copied ? colorTokens.freeGreen : colorTokens.brandOrange;
  return (
    <Pressable
      onPress={() => void share({ id, title })}
      accessibilityRole="button"
      accessibilityLabel={copied ? "Link copied" : "Share this find"}
      hitSlop={8}
      style={[
        styles.button,
        { backgroundColor: colorTokens.surfaceRaised }
      ]}
    >
      <SymbolView
        name={{ ios: copied ? "checkmark" : "square.and.arrow.up", android: copied ? "check" : "share" }}
        size={22}
        tintColor={tint as string}
        fallback={<Ionicons name={copied ? "checkmark" : "share-outline"} size={20} color={tint} />}
      />
    </Pressable>
  );
}

/** Header chrome variant — reads the listing id from the route and the title
 * from the primed handoff cache when a feed row warmed it. */
export function ShareListingHeaderButton() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) return null;
  return <ShareListingButton id={id} title={readPrimedListing(id)?.title} />;
}

const styles = StyleSheet.create({
  button: {
    width: sizeTokens.touchTarget,
    height: sizeTokens.touchTarget,
    borderRadius: radiusTokens.chip,
    alignItems: "center",
    justifyContent: "center"
  }
});
