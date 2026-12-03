import { brandTokens } from "./tokens";

const kebab = (value: string) => value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const bezier = (points: readonly number[]) => `cubic-bezier(${points.join(", ")})`;

export const brandCssCustomProperties = `:root {\n${Object.entries(brandTokens.colors)
  .map(([key, value]) => `  --hoardr-color-${kebab(key)}: ${value};`)
  .join("\n")}\n${Object.entries(brandTokens.spacing)
    .map(([key, value]) => `  --hoardr-space-${key}: ${value}px;`)
    .join("\n")}\n${Object.entries(brandTokens.radii)
      .filter(([, value]) => typeof value === "number")
      .map(([key, value]) => `  --hoardr-radius-${kebab(key)}: ${value}px;`)
      .join("\n")}\n  --hoardr-motion-fast: ${brandTokens.motion.fastMs}ms;\n  --hoardr-motion-base: ${brandTokens.motion.baseMs}ms;\n  --hoardr-motion-slow: ${brandTokens.motion.slowMs}ms;\n  --hoardr-shadow-float: ${brandTokens.motion.shadowFloat};\n  --hoardr-ease-enter: ${bezier(brandTokens.easing.enter)};\n  --hoardr-ease-exit: ${bezier(brandTokens.easing.exit)};\n  --hoardr-ease-standard: ${bezier(brandTokens.easing.standard)};\n  --hoardr-grain-opacity: ${brandTokens.texture.grainOpacity};\n  --hoardr-type-display-fluid: ${brandTokens.typeScale.display.fluidSize};\n}\n`;
