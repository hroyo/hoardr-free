import { brandTokens, darkColorTokens, lightColorTokens, type ColorTokens } from "./tokens";

const kebab = (value: string) => value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const bezier = (points: readonly number[]) => `cubic-bezier(${points.join(", ")})`;

const colorCustomProperties = (tokens: ColorTokens, prefix = "") =>
  Object.entries(tokens)
    .map(([key, value]) => `  --hoardr-color-${prefix}${kebab(key)}: ${value};`)
    .join("\n");

const colorSchemeBlock = (selector: string, tokens: ColorTokens) =>
  `${selector} {\n${colorCustomProperties(tokens)}\n}\n`;

const sharedCustomProperties = `${Object.entries(brandTokens.spacing)
  .map(([key, value]) => `  --hoardr-space-${key}: ${value}px;`)
  .join("\n")}\n${Object.entries(brandTokens.rhythm)
    .map(([key, value]) => `  --hoardr-rhythm-${kebab(key)}: ${value}px;`)
    .join("\n")}\n${Object.entries(brandTokens.radii)
      .filter(([, value]) => typeof value === "number")
      .map(([key, value]) => `  --hoardr-radius-${kebab(key)}: ${value}px;`)
      .join("\n")}\n  --hoardr-motion-fast: ${brandTokens.motion.fastMs}ms;\n  --hoardr-motion-base: ${brandTokens.motion.baseMs}ms;\n  --hoardr-motion-slow: ${brandTokens.motion.slowMs}ms;\n  --hoardr-pressed-scale-card: ${brandTokens.motion.pressedScaleCard};\n  --hoardr-pressed-scale-control: ${brandTokens.motion.pressedScaleControl};\n  --hoardr-pressed-scale-link: ${brandTokens.motion.pressedScaleLink};\n  --hoardr-pressed-scale-chrome: ${brandTokens.motion.pressedScaleChrome};\n  --hoardr-shadow-float: ${brandTokens.motion.shadowFloat};\n  --hoardr-shadow-pill: ${brandTokens.motion.shadowPill};\n  --hoardr-ease-enter: ${bezier(brandTokens.easing.enter)};\n  --hoardr-ease-exit: ${bezier(brandTokens.easing.exit)};\n  --hoardr-ease-standard: ${bezier(brandTokens.easing.standard)};\n  --hoardr-grain-opacity: ${brandTokens.texture.grainOpacity};\n  --hoardr-type-display-fluid: ${brandTokens.typeScale.display.fluidSize};`;

export const brandCssCustomProperties = `:root {\n${colorCustomProperties(darkColorTokens)}\n${colorCustomProperties(darkColorTokens, "dark-")}\n${colorCustomProperties(lightColorTokens, "light-")}\n${sharedCustomProperties}\n}\n${colorSchemeBlock('[data-hoardr-theme="dark"]', darkColorTokens)}${colorSchemeBlock('[data-hoardr-theme="light"]', lightColorTokens)}`;
