export const colorTokens = {
  background: "#000000",
  surface: "#1A1A1A",
  surfaceRaised: "#232323",
  surfaceInputStart: "#222222",
  surfaceInputEnd: "#343434",
  borderSubtle: "rgba(255,255,255,0.10)",
  borderStrong: "rgba(255,255,255,0.15)",
  ink: "#FFFFFF",
  inkMuted: "rgba(255,255,255,0.60)",
  inkPlaceholder: "#8A8A8A",
  brandBlue: "#0B35F1",
  keeperPink: "#FF6B87",
  freeGreen: "#54EE7A",
  scanCyan: "#38D6F6",
  raccoonGray: "#9B9B9B",
  dangerRed: "#FF6568"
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

export const typeScaleTokens = {
  display: { size: 40, lineHeight: 44, mobileSize: 34, mobileLineHeight: 40, weight: 800, tracking: "-0.015em" },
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
  colors: colorTokens,
  spacing: spacingTokens,
  radii: radiusTokens,
  motion: motionTokens,
  typeScale: typeScaleTokens,
  fontFamilies: fontFamilyTokens
} as const;

export type BrandTokens = typeof brandTokens;

export const tailwindThemeTokens = {
  colors: colorTokens,
  spacing: Object.fromEntries(Object.entries(spacingTokens).map(([key, value]) => [key, `${value}px`])),
  borderRadius: {
    chip: `${radiusTokens.chip}px`,
    control: `${radiusTokens.control}px`,
    card: `${radiusTokens.card}px`,
    "card-compact": `${radiusTokens.cardCompact}px`,
    sheet: `${radiusTokens.sheet}px`
  },
  fontFamily: {
    sans: [fontFamilyTokens.brandSans, "system-ui", "sans-serif"],
    mono: [fontFamilyTokens.functionalMono, "ui-monospace", "monospace"],
    pixel: [fontFamilyTokens.displayPixel, "monospace"]
  }
} as const;
