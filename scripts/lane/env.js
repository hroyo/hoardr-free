import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function parseEnvFile(path) {
  const values = {};
  if (!existsSync(path)) return values;
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const equals = line.indexOf("=");
    if (equals === -1) continue;
    const key = line.slice(0, equals).trim();
    let value = line.slice(equals + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function loadLaneEnv(root, lane) {
  const basePath = join(root, "env", `${lane}.env`);
  const localPath = join(root, "env", `${lane}.local.env`);
  const ciPath = join(root, "env", `${lane}.ci.env`);
  const values = {
    ...parseEnvFile(basePath),
    ...parseEnvFile(localPath),
    ...parseEnvFile(ciPath)
  };
  return { values, files: [basePath, localPath, ciPath].filter(existsSync) };
}

function isPlaceholder(value) {
  return !value || value.includes("replace-") || value.includes("user:password@host") || value.includes("host/hoardr");
}

export function validateRequiredKeys(values, keys) {
  const missing = keys.filter((key) => isPlaceholder(values[key]));
  if (missing.length > 0) {
    throw new Error(`Missing or placeholder lane keys: ${missing.join(", ")}. Fill env/<lane>.local.env or inject env/<lane>.ci.env explicitly.`);
  }
}

export function assertNoImplicitDotenv(root) {
  const offenders = [];
  const scanRoots = [root, join(root, "apps"), join(root, "packages")];
  for (const scanRoot of scanRoots) {
    if (!existsSync(scanRoot)) continue;
    const entries = scanRoot === root ? readdirSync(scanRoot, { withFileTypes: true }) : readdirSync(scanRoot, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isDirectory()) return [];
      const child = join(scanRoot, entry.name);
      return readdirSync(child, { withFileTypes: true }).map((nested) => ({
        name: `${entry.name}/${nested.name}`,
        isFile: () => nested.isFile()
      }));
    });
    for (const entry of entries) {
      if (entry.isFile() && /^\.env(\.|$)/.test(entry.name)) offenders.push(join(scanRoot, entry.name));
    }
  }
  if (offenders.length > 0) {
    throw new Error(`Implicit dotenv files are forbidden in this repo (ADR-2): ${offenders.join(", ")}. Move values into env/<lane>.local.env and invoke explicit :dev/:prod commands.`);
  }
}
