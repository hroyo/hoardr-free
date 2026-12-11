import { createHash } from "node:crypto";
import { embed } from "ai";
import { gatewayRoleTags } from "../models.js";
import {
  DEFAULT_DEMAND_EMBEDDING_MODEL,
  DEMAND_EMBEDDING_DIMENSIONS,
  type EmbeddingPort
} from "../domains/demand/embedding.js";

export type EmbeddingEnv = {
  AI_GATEWAY_API_KEY?: string | undefined;
  VERCEL_OIDC_TOKEN?: string | undefined;
  DEMAND_EMBEDDING_MODEL?: string | undefined;
};

/**
 * Vercel AI Gateway embedding adapter. Plain provider/model strings are routed
 * by the AI SDK through AI Gateway; the SDK resolves AI_GATEWAY_API_KEY first
 * and Vercel OIDC (VERCEL_OIDC_TOKEN) in Vercel runtimes. Embedding is an
 * enhancement, so absence or gateway failure degrades to keyword matching.
 */
export function createGatewayEmbeddingPort(env: EmbeddingEnv = process.env): EmbeddingPort {
  const configuredModel = env.DEMAND_EMBEDDING_MODEL?.trim();
  const invalidConfiguredModel = Boolean(configuredModel?.includes("replace-"));
  const model = configuredModel && !invalidConfiguredModel ? configuredModel : DEFAULT_DEMAND_EMBEDDING_MODEL;
  return {
    model,
    dimensions: DEMAND_EMBEDDING_DIMENSIONS,
    async embedText(text: string): Promise<number[] | undefined> {
      if (!text.trim()) return undefined;
      if (invalidConfiguredModel) return undefined;
      try {
        const result = await embed({
          model,
          value: text.slice(0, 8_000),
          dimensions: DEMAND_EMBEDDING_DIMENSIONS,
          providerOptions: gatewayRoleTags("demandEmbedding"),
          maxRetries: 1
        });
        if (result.embedding.length !== DEMAND_EMBEDDING_DIMENSIONS) {
          console.warn(`[demand-embeddings] dimension mismatch model=${model} got=${result.embedding.length} want=${DEMAND_EMBEDDING_DIMENSIONS}`);
          return undefined;
        }
        return result.embedding;
      } catch (error) {
        const detail = error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error);
        console.warn(`[demand-embeddings] embed failed model=${model}: ${detail.slice(0, 500)}`);
        return undefined;
      }
    }
  };
}

/** Deterministic local embedding double: hashed token bag, L2-normalized. */
export function createDeterministicEmbeddingPort(dimensions = DEMAND_EMBEDDING_DIMENSIONS): EmbeddingPort {
  return {
    model: "deterministic/test-embedding",
    dimensions,
    async embedText(text: string): Promise<number[] | undefined> {
      const values = new Array<number>(dimensions).fill(0);
      const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter((part) => part.length >= 2);
      if (tokens.length === 0) return undefined;
      for (const token of tokens) {
        const digest = createHash("sha256").update(token).digest();
        const slot = digest.readUInt32BE(0) % dimensions;
        const sign = digest[4]! % 2 === 0 ? 1 : -1;
        values[slot] = (values[slot] ?? 0) + sign * (1 + Math.min(token.length, 12) / 12);
      }
      const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
      return norm === 0 ? undefined : values.map((value) => value / norm);
    }
  };
}

export function embeddingTextForWant(input: { query: string; category?: string | undefined }): string {
  return [input.query, input.category].filter(Boolean).join("\n");
}

export function embeddingTextForListing(input: {
  title: string;
  description?: string | undefined;
  category?: string | undefined;
  neighborhood?: string | undefined;
  catalogAttrs?: Record<string, unknown> | null | undefined;
}): string {
  const attrs = input.catalogAttrs ?? {};
  const facet = (key: string) => (typeof attrs[key] === "string" && attrs[key] !== "unknown" ? attrs[key] as string : undefined);
  // brand/eraStyle are dormant future vocabulary (producer-pass-owned); itemType/subcategory
  // arrive via the catalog-projection merge in match-search's listingAttrsForListings.
  return [input.title, input.description, input.category, input.neighborhood, facet("itemType"), facet("subcategory"), facet("brand"), facet("eraStyle"), facet("material")]
    .filter(Boolean).join("\n").slice(0, 8_000);
}
