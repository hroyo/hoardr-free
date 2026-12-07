import { Image } from "react-native";

// Web uses a plain <img>: signed R2 URLs display fine cross-origin, but the
// fetch-based expo-image path hits the bucket's missing CORS policy.
export function PilePhoto({ uri }: { uri: string }) {
  return <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />;
}
