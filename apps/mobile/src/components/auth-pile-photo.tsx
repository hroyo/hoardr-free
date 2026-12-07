import { Image } from "expo-image";

export function PilePhoto({ uri }: { uri: string }) {
  return <Image source={uri} style={{ width: "100%", height: "100%" }} contentFit="cover" recyclingKey={uri} />;
}
