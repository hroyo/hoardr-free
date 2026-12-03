import { Text, View } from "react-native";
import { colorTokens, typeScaleTokens } from "@hoardr/brand";

export default function Wave0Home() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colorTokens.background, padding: 24 }}>
      <Text style={{ color: colorTokens.freeGreen, fontSize: typeScaleTokens.display.mobileSize, fontWeight: "700" }}>hoardr</Text>
      <Text style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size, textAlign: "center" }}>
        Wave 0 mobile shell. Product surfaces arrive in Wave 1.
      </Text>
    </View>
  );
}
