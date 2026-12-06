import { createHash } from "node:crypto";
import { GOLDEN_FIXTURES } from "./golden-corpus.js";

/**
 * Canonical serialization used by immutable golden artifacts. This intentionally
 * preserves the M2 artifact serialization semantics exactly, including how
 * undefined entries serialize, because artifact hashes already exist in data.
 */
export function stableGoldenJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableGoldenJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableGoldenJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function stableGoldenSha256(value: unknown): string {
  return createHash("sha256").update(stableGoldenJson(value)).digest("hex");
}

export function judgeGoldenCorpusHash(): string {
  return stableGoldenSha256(GOLDEN_FIXTURES).slice(0, 16);
}

export function asGoldenArtifactRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function readGoldenArtifactForCorpus(metricsJson: Record<string, unknown>, corpusHash: string): Record<string, unknown> | undefined {
  const byCorpus = asGoldenArtifactRecord(metricsJson.goldenByCorpus);
  const keyed = byCorpus ? asGoldenArtifactRecord(byCorpus[corpusHash]) : undefined;
  if (keyed) return keyed;
  const legacy = asGoldenArtifactRecord(metricsJson.golden);
  return legacy?.corpusHash === corpusHash ? legacy : undefined;
}
