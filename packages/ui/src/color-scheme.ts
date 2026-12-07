import { colorTokensByScheme, type ColorSchemeName, type ColorTokens } from "@hoardr/brand";

export function useColorSchemeName(): ColorSchemeName {
  return "dark";
}

export function useColorTokens(): ColorTokens {
  return colorTokensByScheme.dark;
}
