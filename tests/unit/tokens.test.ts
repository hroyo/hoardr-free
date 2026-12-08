// DS-7 (docs/DESIGN_RESEARCH.md): flag hardcoded design values that should come
// from @hoardr/brand tokens. Canonical rule: UI_GUIDELINES.md §12 Never list —
// "No hardcoded colors/radii/durations in app code."
//
// To exempt a line that is legitimately not a design token (test fixture,
// platform constant, transparency math), end it with: tokens:allow

import { describe, expect, it } from "vitest";
import {
  brandCssCustomProperties,
  colorTokens,
  colorTokensByScheme,
  darkColorTokens,
  lightColorTokens,
  resolveColorTokens,
  resolveThemePreference,
  type ColorTokens
} from "@hoardr/brand";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const repoRoot = new URL("../../", import.meta.url).pathname;
const scanRoots = ["apps/web/src", "apps/mobile/src"];
const scannedExtensions = new Set([".ts", ".tsx", ".css", ".js", ".jsx", ".mjs"]);
const allowMarker = "tokens:allow";
// Procedural marketing-machine files are artwork/physical-material illustration,
// not product UI tokens. Keep this exemption caged to the machine directory and
// its full-page collage stylesheet; page chrome, forms, copy, and product screens
// still use brand tokens.
const artworkExemptPrefixes = ["apps/web/src/components/machine/", "apps/web/src/app/(marketing)/marketing-v2.css"];

const rules: { name: string; re: RegExp; hint: string }[] = [
  {
    name: "hex-color",
    re: /#[0-9a-fA-F]{3,8}\b/,
    hint: "hardcoded hex color — use colorTokens from @hoardr/brand"
  },
  {
    name: "rgb-color",
    re: /\brgba?\(\s*\d/,
    hint: "hardcoded rgb()/rgba() color — use colorTokens"
  },
  {
    name: "ms-duration",
    re: /\b\d{2,4}ms\b/,
    hint: "hardcoded millisecond duration — use motionTokens"
  },
  {
    name: "radius-literal",
    re: /borderRadius:\s*\d+|border-radius:\s*\d+px/,
    hint: "hardcoded radius — use radiusTokens"
  },
  {
    name: "easing-literal",
    re: /cubic-bezier\(/,
    hint: "hardcoded easing curve — use easingTokens"
  },
  {
    name: "font-size-literal",
    re: /fontSize:\s*\d+|font-size:\s*\d+px/,
    hint: "hardcoded font size — use typeScaleTokens",
    skipPrefixes: ["apps/web/src/app/(marketing)/", "apps/web/src/components/machine/"]
  },
  {
    name: "font-family-literal",
    re: /fontFamily:\s*"[^"]+"/,
    hint: "hardcoded font family — use fontFamilyTokens (Geist Mono for facts, never system monospace)"
  }
];

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      yield* walk(path);
    } else if (scannedExtensions.has(path.slice(path.lastIndexOf(".")))) {
      yield path;
    }
  }
}

function isSelfOrTest(path: string) {
  return /\.(test|spec)\.[tj]sx?$/.test(path) || path.includes("__tests__") || path.endsWith("tokens.test.ts");
}

type ParsedColor = { r: number; g: number; b: number; a: number };

function parseColor(value: string): ParsedColor {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex?.[1]) {
    return {
      r: parseInt(hex[1].slice(0, 2), 16),
      g: parseInt(hex[1].slice(2, 4), 16),
      b: parseInt(hex[1].slice(4, 6), 16),
      a: 1
    };
  }
  const rgba = value.match(/^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/i);
  if (!rgba) throw new Error(`Unsupported test color: ${value}`);
  return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: rgba[4] ? Number(rgba[4]) : 1 };
}

function composite(foreground: ParsedColor, background: ParsedColor) {
  return {
    r: foreground.a * foreground.r + (1 - foreground.a) * background.r,
    g: foreground.a * foreground.g + (1 - foreground.a) * background.g,
    b: foreground.a * foreground.b + (1 - foreground.a) * background.b
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }) {
  const channel = (value: number) => {
    const scaled = value / 255;
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foregroundValue: string, backgroundValue: string) {
  const background = parseColor(backgroundValue);
  const foreground = composite(parseColor(foregroundValue), background);
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

const legacyMobileStaticColorTokenUsage = {
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/exchange/[claimId].tsx": 87,
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/index.tsx": 19,
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/notifications.tsx": 7,
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/pickups.tsx": 6,
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/post.tsx": 1,
  "apps/mobile/src/app/(authed)/(tabs)/(index,wants,pickups,notifications)/wants.tsx": 14,
  "apps/mobile/src/app/(authed)/agent-keys.tsx": 43,
  "apps/mobile/src/app/(authed)/chat.tsx": 56,
  "apps/mobile/src/app/(guest)/listing/[id].tsx": 20,
  "apps/mobile/src/app/(guest)/onboarding.tsx": 31,
  "apps/mobile/src/app/(guest)/sign-in.tsx": 5,
  "apps/mobile/src/components/auth-chooser.tsx": 11,
  "apps/mobile/src/components/controls.tsx": 17,
  "apps/mobile/src/components/native-empty-state.ios.tsx": 2,
  "apps/mobile/src/components/native-empty-state.tsx": 2,
  "apps/mobile/src/components/post-form.tsx": 2,
  "apps/mobile/src/components/sign-in-form.ios.tsx": 6
} as const;


describe("design token discipline (DS-7)", () => {
  const findings: string[] = [];
  const trackedFiles = new Set(
    execFileSync("git", ["ls-files", ...scanRoots], { cwd: repoRoot, encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
  );

  for (const scanRoot of scanRoots) {
    const absRoot = join(repoRoot, scanRoot);
    for (const file of walk(absRoot)) {
      if (isSelfOrTest(file)) continue;
      const rel = relative(repoRoot, file);
      if (!trackedFiles.has(rel)) continue;
      if (artworkExemptPrefixes.some((prefix) => rel.startsWith(prefix))) continue;
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        const nextLine = lines[index + 1]?.trim() ?? "";
        const hasFollowingStandaloneAllow = nextLine.startsWith("/*") && nextLine.endsWith("*/") && nextLine.includes(allowMarker);
        if (line.includes(allowMarker) || hasFollowingStandaloneAllow) return;
        for (const rule of rules) {
          if ("skipPrefixes" in rule && rule.skipPrefixes?.some((prefix: string) => rel.startsWith(prefix))) continue;
          if (rule.re.test(line)) {
            findings.push(`${rel}:${index + 1} [${rule.name}] ${rule.hint}\n    ${line.trim()}`);
          }
        }
      });
    }
  }

  it("app and brand source contain no hardcoded colors, radii, durations, or easing curves", () => {
    expect(findings, findings.join("\n")).toEqual([]);
  });

  it("defines the simplified three-color brand palette once and exports it as CSS variables", () => {
    expect(colorTokens.brandBlue).toBe("#0B35F1");
    expect(colorTokens.brandPaper).toBe("#D7D5CA");
    expect(colorTokens.brandOrange).toBe("#FF5800");
    expect(brandCssCustomProperties).toContain("--hoardr-color-brand-blue: #0B35F1;");
    expect(brandCssCustomProperties).toContain("--hoardr-color-brand-paper: #D7D5CA;");
    expect(brandCssCustomProperties).toContain("--hoardr-color-brand-orange: #FF5800;");
  });

  it("keeps light and dark semantic color maps in exact key parity", () => {
    expect(Object.keys(lightColorTokens).sort()).toEqual(Object.keys(darkColorTokens).sort());
    expect(colorTokens).toBe(darkColorTokens);
    expect(colorTokensByScheme.light).toBe(lightColorTokens);
    expect(colorTokensByScheme.dark).toBe(darkColorTokens);
  });

  it("keeps brand and filled status colors fixed across schemes", () => {
    for (const key of ["brandBlue", "brandPaper", "brandOrange", "keeperPink", "freeGreen", "scanCyan", "dangerRed"] as const) {
      expect(lightColorTokens[key]).toBe(darkColorTokens[key]);
    }
    expect(lightColorTokens.inkInverse).toBe("#000000");
    expect(darkColorTokens.inkInverse).toBe("#000000");
  });

  it("resolves schemes and theme preferences without creating another token source", () => {
    expect(resolveColorTokens("light")).toBe(lightColorTokens);
    expect(resolveColorTokens("dark")).toBe(darkColorTokens);
    expect(resolveColorTokens(undefined)).toBe(darkColorTokens);
    expect(resolveThemePreference("system", "light")).toBe("light");
    expect(resolveThemePreference("system", "dark")).toBe("dark");
    expect(resolveThemePreference("light", "dark")).toBe("light");
    expect(resolveThemePreference("dark", "light")).toBe("dark");
  });

  it("exports scheme-specific CSS variables and explicit opt-in theme blocks", () => {
    expect(brandCssCustomProperties).toContain(`--hoardr-color-light-background: ${lightColorTokens.background};`);
    expect(brandCssCustomProperties).toContain(`--hoardr-color-dark-background: ${darkColorTokens.background};`);
    expect(brandCssCustomProperties).toContain('[data-hoardr-theme="light"]');
    expect(brandCssCustomProperties).toContain('[data-hoardr-theme="dark"]');
    expect(brandCssCustomProperties).not.toContain("prefers-color-scheme");
  });

  it("keeps required text and action pairs legible in both schemes", () => {
    const assertPairs = (tokens: ColorTokens) => {
      const pairs: [string, string, number][] = [
        [tokens.ink, tokens.background, 7],
        [tokens.ink, tokens.surface, 7],
        [tokens.inkMuted, tokens.surface, 4.5],
        [tokens.inkPlaceholder, tokens.surfaceInputStart, 4.5],
        [tokens.keeperPinkText, tokens.background, 4.5],
        [tokens.freeGreenText, tokens.background, 4.5],
        [tokens.scanCyanText, tokens.background, 4.5],
        [tokens.dangerRedText, tokens.background, 4.5],
        [tokens.inkInverse, tokens.brandOrange, 4.5]
      ];
      for (const [foreground, background, minimum] of pairs) {
        expect(contrastRatio(foreground, background), `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
      }
    };
    assertPairs(darkColorTokens);
    assertPairs(lightColorTokens);
  });

  it("does not allow new or increased static dark colorTokens usage in mobile", () => {
    const mobileRoot = join(repoRoot, "apps/mobile/src");
    const offenders: string[] = [];
    const brandImports = /import\s*\{[\s\S]*?\}\s*from\s*["']@hoardr\/brand["']/g;
    for (const file of walk(mobileRoot)) {
      if (isSelfOrTest(file)) continue;
      const rel = relative(repoRoot, file);
      if (!/\.tsx?$/.test(rel)) continue;
      const imports = readFileSync(file, "utf8").match(brandImports) ?? [];
      if (!imports.some((statement) => /\bcolorTokens\b/.test(statement))) continue;
      const baseline = legacyMobileStaticColorTokenUsage[rel as keyof typeof legacyMobileStaticColorTokenUsage];
      const usages = readFileSync(file, "utf8").split("colorTokens.").length - 1;
      if (baseline === undefined) offenders.push(`${rel} imports static colorTokens`);
      else if (usages > baseline) offenders.push(`${rel} increased static colorTokens usage from ${baseline} to ${usages}`);
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });
});
