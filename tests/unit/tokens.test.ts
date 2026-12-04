// DS-7 (docs/DESIGN_RESEARCH.md): flag hardcoded design values that should come
// from @hoardr/brand tokens. Canonical rule: UI_GUIDELINES.md §12 Never list —
// "No hardcoded colors/radii/durations in app code."
//
// To exempt a line that is legitimately not a design token (test fixture,
// platform constant, transparency math), end it with: tokens:allow

import { describe, expect, it } from "vitest";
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
});
