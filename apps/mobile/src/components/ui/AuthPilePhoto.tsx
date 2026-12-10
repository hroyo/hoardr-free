import { StyleSheet } from "react-native";
import { Image } from "expo-image";

export function PilePhoto({ uri }: { uri: string }) {
  return <Image source={uri} style={styles.photo} contentFit="cover" recyclingKey={uri} />;
}

const styles = StyleSheet.create({
  photo: { width: "100%", height: "100%" }
});
