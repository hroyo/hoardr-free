#!/usr/bin/env node
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mobileSrc = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(repoRoot, "apps", "mobile", "src");

if (!existsSync(mobileSrc)) {
  console.log(`platform variant check skipped missing ${relative(repoRoot, mobileSrc)}`);
  process.exit(0);
}

const files = [];
function visit(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", ".expo", "dist", "build"].includes(entry.name)) visit(path);
    } else if (entry.isFile() && /\.tsx?$/.test(entry.name)) {
      files.push(path);
    }
  }
}
visit(mobileSrc);

const variantBases = new Set();
const baseTsFiles = new Set();
for (const file of files) {
  const platformVariant = file.match(/^(.*)\.(ios|android|web|native)\.tsx?$/);
  if (platformVariant) {
    variantBases.add(platformVariant[1]);
    continue;
  }
  if (file.endsWith(".ts")) baseTsFiles.add(file.slice(0, -3));
}

const offenders = [...variantBases].filter((base) => baseTsFiles.has(base)).sort();
if (offenders.length > 0) {
  console.error("Platform variant fallback shims must be .tsx, never .ts (Metro can silently shadow .web.tsx resolution):");
  for (const base of offenders) console.error(`- ${relative(repoRoot, `${base}.ts`)}`);
  process.exit(1);
}

console.log(`platform variant check passed files=${files.length}`);
