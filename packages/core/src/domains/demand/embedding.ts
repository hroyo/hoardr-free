import { MODEL_ROLES } from "../../ports/llm/models.js";
export type EmbeddingPort = {
  readonly model: string;
  readonly dimensions: number;
  embedText(text: string): Promise<number[] | undefined>;
};

export const DEMAND_EMBEDDING_DIMENSIONS = 1536;
export const DEFAULT_DEMAND_EMBEDDING_MODEL = MODEL_ROLES.demandEmbedding.model;

export function vectorLiteral(embedding: number[] | undefined): string | null {
  if (!embedding || embedding.length === 0) return null;
  return `[${embedding.map((value) => Number.isFinite(value) ? Number(value.toFixed(8)) : 0).join(",")}]`;
}

export function cosineSimilarity(left: number[] | undefined, right: number[] | undefined): number | undefined {
  if (!left || !right || left.length === 0 || left.length !== right.length) return undefined;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) return undefined;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}
