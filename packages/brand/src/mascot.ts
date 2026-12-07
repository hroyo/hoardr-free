import { primitiveColorTokens } from "./tokens";

export const mascotAssetPipeline = {
  inputDirectory: "assets/mascot/character-sheet",
  edgeCleanedDirectory: "assets/mascot/edge-cleaned",
  keylinedDirectory: "assets/mascot/keylined",
  exportDirectory: "assets/mascot/exports",
  densities: ["1x", "2x", "3x"],
  exportFormat: "webp",
  keylineWidthRatio: { min: 0.03, max: 0.04 },
  namingConvention: "mascot/<pose>/<density>/raccoon-<pose>-<density>.webp",
  requiredPreviewBackgrounds: [primitiveColorTokens.blue600, primitiveColorTokens.black]
} as const;
