import { colorTokensByScheme, type ColorSchemeName, type ColorTokens } from "@hoardr/brand";
import { useColorScheme } from "react-native";

export function useColorSchemeName(): ColorSchemeName {
  return useColorScheme() === "light" ? "light" : "dark";
}

export function useColorTokens(): ColorTokens {
  return colorTokensByScheme[useColorSchemeName()];
}
