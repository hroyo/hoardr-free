#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const input = join(root, "assets/mascot/character-sheet");
const output = join(root, "assets/mascot/exports");
for (const density of ["1x", "2x", "3x"]) mkdirSync(join(output, density), { recursive: true });

const sourceFiles = existsSync(input) ? readdirSync(input).filter((file) => /\.(png|webp)$/i.test(file)) : [];
if (sourceFiles.length === 0) {
  console.log("Mascot pipeline scaffold is installed. Add approved character-sheet PNG/WebP input before generating exports.");
  process.exit(0);
}

console.error(`Found ${sourceFiles.length} source file(s), but automated edge cleanup/keyline generation is intentionally deferred to the approved asset pipeline owner.`);
process.exit(2);
