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
  neutral900: "#1A1A1A",
  neutral850: "#232323",
  neutral825: "#222222",
  neutral700: "#343434",
  neutral500: "#8A8A8A",
  neutral400: "#9B9B9B",
  blue600: "#0B35F1",
  pink400: "#FF6B87",
  green400: "#54EE7A",
  cyan400: "#38D6F6",
  red400: "#FF6568",
  whiteAlpha10: "rgba(255,255,255,0.10)",
  whiteAlpha15: "rgba(255,255,255,0.15)",
  whiteAlpha60: "rgba(255,255,255,0.60)"
} as const;

export const colorTokens = {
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
  brandBlue: primitiveColorTokens.blue600,
  keeperPink: primitiveColorTokens.pink400,
  freeGreen: primitiveColorTokens.green400,
  scanCyan: primitiveColorTokens.cyan400,
  raccoonGray: primitiveColorTokens.neutral400,
  dangerRed: primitiveColorTokens.red400
} as const;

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
  chip: 999,
  control: 12,
  card: 20,
  cardCompact: 16,
  sheet: 30,
  icon: "platform-squircle"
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

export const typeScaleTokens = {
  display: { size: 40, lineHeight: 44, mobileSize: 34, mobileLineHeight: 40, weight: 800, tracking: "-0.015em", fluidSize: "clamp(2.125rem, 1.969rem + 0.66vw, 2.5rem)" },
  title: { size: 28, lineHeight: 34, weight: 600, tracking: "-0.015em" },
  headline: { size: 22, lineHeight: 28, weight: 600, tracking: "0" },
  body: { size: 17, lineHeight: 24, weight: 400, tracking: "0" },
  label: { size: 15, lineHeight: 20, weight: 600, tracking: "0" },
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
  spacing: spacingTokens,
  radii: radiusTokens,
  motion: motionTokens,
  easing: easingTokens,
  texture: textureTokens,
  typeScale: typeScaleTokens,
  fontFamilies: fontFamilyTokens
} as const;

export type BrandTokens = typeof brandTokens;
