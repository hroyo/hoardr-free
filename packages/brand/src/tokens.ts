// Two-layer model: primitives hold raw values; semantic tokens name the intent.
// App code consumes semantic tokens only — primitives stay inside this package's
// boundary by convention (they are exported for tooling, not for screens).
//
// Renderer-neutral rule: every canonical token value must be consumable by all
// three renderers — CSS custom properties, RN StyleSheet, and Skia props — and
// legible to a model composing UI (OpenUI). Store numbers, hex/rgba strings,
// and numeric tuples here; renderer-specific formats (cubic-bezier() strings,
// clamp(), box-shadow) are derived by adapters like css.ts, never stored.

export const primitiveColorTokens = {
  black: "#000000",
  white: "#FFFFFF",
  neutral50: "#F6F5F0",
  neutral100: "#EFEDE6",
  neutral150: "#E4E2D9",
  neutral900: "#1A1A1A",
  neutral850: "#232323",
  neutral825: "#222222",
  neutral700: "#343434",
  warm600: "#6D6860",
  neutral500: "#8A8A8A",
  neutral400: "#9B9B9B",
  warm900: "#171510",
  blue600: "#0B35F1",
  paper300: "#D7D5CA",
  orange500: "#FF5800",
  pink700: "#C81E4F",
  pink400: "#FF6B87",
  green700: "#157A3C",
  green400: "#54EE7A",
  cyan800: "#006C84",
  cyan400: "#38D6F6",
  red700: "#C52228",
  red400: "#FF6568",
  blackAlpha08: "rgba(23,21,16,0.08)",
  blackAlpha14: "rgba(23,21,16,0.14)",
  blackAlpha62: "rgba(23,21,16,0.62)",
  whiteAlpha10: "rgba(255,255,255,0.10)",
  whiteAlpha15: "rgba(255,255,255,0.15)",
  whiteAlpha60: "rgba(255,255,255,0.60)"
} as const;

type SemanticColorTokens = {
  background: string;
  surface: string;
  surfaceRaised: string;
  surfaceInputStart: string;
  surfaceInputEnd: string;
  borderSubtle: string;
  borderStrong: string;
  ink: string;
  inkMuted: string;
  inkPlaceholder: string;
  inkInverse: string;
  brandBlue: string;
  brandPaper: string;
  brandOrange: string;
  onBrandBlue: string;
  onBrandPaper: string;
  onBrandOrange: string;
  keeperPink: string;
  freeGreen: string;
  scanCyan: string;
  raccoonGray: string;
  dangerRed: string;
  keeperPinkText: string;
  freeGreenText: string;
  scanCyanText: string;
  dangerRedText: string;
};

const fixedBrandAndStatusTokens = {
  brandBlue: primitiveColorTokens.blue600,
  brandPaper: primitiveColorTokens.paper300,
  brandOrange: primitiveColorTokens.orange500,
  // Foregrounds locked by the on-fill pairing rules: white on blue,
  // warm black on paper, black on orange. Fixed because the fills are fixed.
  onBrandBlue: "#FFFFFF",
  onBrandPaper: "#171510",
  onBrandOrange: primitiveColorTokens.black,
  keeperPink: primitiveColorTokens.pink400,
  freeGreen: primitiveColorTokens.green400,
  scanCyan: primitiveColorTokens.cyan400,
  dangerRed: primitiveColorTokens.red400
} as const;

export const darkColorTokens = {
  background: primitiveColorTokens.black,
  surface: primitiveColorTokens.neutral900,
  surfaceRaised: primitiveColorTokens.neutral850,
  surfaceInputStart: primitiveColorTokens.neutral825,
  surfaceInputEnd: primitiveColorTokens.neutral700,
  borderSubtle: primitiveColorTokens.whiteAlpha10,
  borderStrong: primitiveColorTokens.whiteAlpha15,
  ink: primitiveColorTokens.white,
  inkMuted: primitiveColorTokens.whiteAlpha60,
  inkPlaceholder: primitiveColorTokens.neutral500,
  inkInverse: primitiveColorTokens.black,
  ...fixedBrandAndStatusTokens,
  raccoonGray: primitiveColorTokens.neutral400,
  keeperPinkText: primitiveColorTokens.pink400,
  freeGreenText: primitiveColorTokens.green400,
  scanCyanText: primitiveColorTokens.cyan400,
  dangerRedText: primitiveColorTokens.red400
} as const satisfies SemanticColorTokens;

export const lightColorTokens = {
  background: primitiveColorTokens.neutral50,
  surface: primitiveColorTokens.neutral100,
  surfaceRaised: primitiveColorTokens.white,
  surfaceInputStart: primitiveColorTokens.white,
  surfaceInputEnd: primitiveColorTokens.neutral150,
  borderSubtle: primitiveColorTokens.blackAlpha08,
  borderStrong: primitiveColorTokens.blackAlpha14,
  ink: primitiveColorTokens.warm900,
  inkMuted: primitiveColorTokens.blackAlpha62,
  inkPlaceholder: primitiveColorTokens.warm600,
  inkInverse: primitiveColorTokens.black,
  ...fixedBrandAndStatusTokens,
  raccoonGray: primitiveColorTokens.warm600,
  keeperPinkText: primitiveColorTokens.pink700,
  freeGreenText: primitiveColorTokens.green700,
  scanCyanText: primitiveColorTokens.cyan800,
  dangerRedText: primitiveColorTokens.red700
} as const satisfies SemanticColorTokens;

export const colorTokensByScheme = {
  light: lightColorTokens,
  dark: darkColorTokens
} as const;

export const colorTokens = darkColorTokens;

export type ColorSchemeName = keyof typeof colorTokensByScheme;
export type ThemePreference = ColorSchemeName | "system";
export type ColorTokens = Readonly<SemanticColorTokens>;

export const resolveColorTokens = (scheme: ColorSchemeName | null | undefined): ColorTokens =>
  colorTokensByScheme[scheme === "light" ? "light" : "dark"];

export const resolveThemePreference = (
  preference: ThemePreference,
  systemScheme: ColorSchemeName | null | undefined
): ColorSchemeName => (preference === "system" ? (systemScheme === "light" ? "light" : "dark") : preference);

export const spacingTokens = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  14: 56,
  18: 72
} as const;

export const radiusTokens = {
  sharp: 0,
  chip: 999,
  control: 2,
  card: 8,
  cardCompact: 6,
  sheet: 30,
  icon: "platform-squircle"
} as const;

export const sizeTokens = {
  touchTarget: 44
} as const;

export const motionTokens = {
  fastMs: 150,
  baseMs: 200,
  slowMs: 250,
  marketingMinMs: 450,
  marketingMaxMs: 700,
  shadowFloat: "0 8px 15px rgba(0,0,0,0.18)"
} as const;

// Bezier control points as tuples: spread into Reanimated's Easing.bezier()
// and Skia; css.ts derives the cubic-bezier() strings for web.
export const easingTokens = {
  enter: [0.0, 0.0, 0.2, 1],
  exit: [0.4, 0.0, 1.0, 1.0],
  standard: [0.4, 0.0, 0.2, 1],
  linear: [0, 0, 1, 1],
  springGentle: { damping: 20, stiffness: 180, mass: 1 }
} as const;

export const textureTokens = {
  grainOpacity: 0.06
} as const;

// Fixed elevation shadow ink — pure black at low opacity, independent of
// scheme. Shadows are not brand color; they are the absence of light.
export const shadowInkToken = "#000000";

export const typeScaleTokens = {
  display: { size: 40, lineHeight: 44, mobileSize: 34, mobileLineHeight: 40, weight: 800, tracking: "-0.015em", fluidSize: "clamp(2.125rem, 1.969rem + 0.66vw, 2.5rem)" },
  title: { size: 28, lineHeight: 34, weight: 800, tracking: "-0.015em" },
  headline: { size: 20, lineHeight: 26, weight: 700, tracking: "0" },
  body: { size: 17, lineHeight: 24, weight: 400, tracking: "0" },
  label: { size: 15, lineHeight: 20, weight: 700, tracking: "0" },
  caption: { size: 13, lineHeight: 18, weight: 400, tracking: "0" },
  pixelMinimumSize: 18
} as const;

export const fontFamilyTokens = {
  brandSans: "Onest",
  functionalMono: "Geist Mono",
  displayPixel: "VT323",
  iosSystem: "System"
} as const;

export const brandTokens = {
  primitives: primitiveColorTokens,
  colors: colorTokens,
  colorSchemes: colorTokensByScheme,
  spacing: spacingTokens,
  radii: radiusTokens,
  sizes: sizeTokens,
  shadowInk: shadowInkToken,
  motion: motionTokens,
  easing: easingTokens,
  texture: textureTokens,
  typeScale: typeScaleTokens,
  fontFamilies: fontFamilyTokens
} as const;

export type BrandTokens = typeof brandTokens;
