#!/usr/bin/env node
// Pull a screenshot off the Metro-connected dev client and save it as a PNG.
//
// Requires a dev build that ships react-native-view-shot (any build after the
// dep landed) — the app registers `globalThis.__captureScreen` under __DEV__
// (src/app/_layout.tsx), which this calls via `agent-cli runtime:eval`.
//
// Usage:
//   node scripts/capture-screen.mjs [output.png]
//   # default: <repo>/artifacts/phone-screens/phone-<timestamp>.png
//
// The phone must be foregrounded on the app and connected to Metro — the same
// precondition as every other runtime:* command.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobileDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(mobileDir, "../..");

const outPath =
  process.argv[2] ??
  join(repoRoot, "artifacts", "phone-screens", `phone-${new Date().toISOString().replace(/[:.]/g, "-")}.png`);

const evalExpr = `(() => {
  if (typeof globalThis.__captureScreen !== "function") {
    return "NO_HOOK";
  }
  return globalThis.__captureScreen().catch((e) => "CAPTURE_ERROR:" + ((e && e.message) || String(e)));
})()`;

let output;
try {
  output = execFileSync("npx", ["@expo/agent-cli", "runtime:eval", evalExpr], {
    cwd: mobileDir,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch (cause) {
  console.error("runtime:eval failed — is the app connected to Metro?\n" + (cause.stderr || ""));
  process.exit(1);
}

const match = output.match(/--- BEGIN UNTRUSTED APP OUTPUT ---\r?\n([\s\S]*?)\r?\n--- END UNTRUSTED APP OUTPUT ---/);
if (!match) {
  console.error("Could not find eval output markers in agent-cli output.");
  process.exit(1);
}

const raw = match[1].trim().replace(/^"|"$/g, "");
if (raw === "NO_HOOK") {
  console.error(
    "__captureScreen is not registered — the app bundle predates the hook, or this is a non-dev build. " +
    "Reload the app (or rebuild if the bundle is older than the _layout.tsx change)."
  );
  process.exit(1);
}
if (raw.startsWith("CAPTURE_ERROR:")) {
  console.error(
    "Screen capture failed: " + raw.slice("CAPTURE_ERROR:".length) + "\n" +
    "On a build without the react-native-view-shot native module this is " +
    "expected — rebuild the dev client to enable captures."
  );
  process.exit(1);
}
if (!/^[A-Za-z0-9+/=\r\n]+$/.test(raw) || raw.length < 1000) {
  console.error(
    "Hook ran but did not return a base64 image — on a build without the " +
    "react-native-view-shot native module this fails loudly instead. " +
    `Got ${raw.length} chars: ${raw.slice(0, 200)}`
  );
  process.exit(1);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, Buffer.from(raw.replace(/\s/g, ""), "base64"));
console.log(outPath);
