import type { Want } from "@hoardr/contracts";
import type { MatchWithContext } from "@hoardr/core";
import type { AgentVerdictSummary } from "../realtime/agent-reads.js";

type WantWithMatchingDetails = Want & {
  minValueCents?: number;
  kind?: "physical" | "digital" | "any";
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  embedding?: number[];
};

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Agent-safe want projection: no embeddings or internal matching vectors. */
export function projectWantForAgent(input: Want) {
  const want = input as WantWithMatchingDetails;
  const mandateMaxValue = numberValue((want.mandateJson as Record<string, unknown>).maxValueCents);
  return {
    id: want.id,
    query: want.query,
    ...(want.category ? { category: want.category } : {}),
    status: want.status,
    strictnessTier: want.strictnessTier,
    maxPriceCents: want.maxPriceCents,
    ...(mandateMaxValue !== undefined ? { maxValueCents: mandateMaxValue } : {}),
    ...(want.minValueCents !== undefined ? { minValueCents: want.minValueCents } : {}),
    kind: want.kind ?? "any",
    ...(want.latitude !== undefined ? { latitude: want.latitude } : {}),
    ...(want.longitude !== undefined ? { longitude: want.longitude } : {}),
    ...(want.latitude !== undefined && want.longitude !== undefined && want.radiusKm !== undefined ? { radiusMeters: Math.round(want.radiusKm * 1000) } : {}),
    createdAt: want.createdAt,
    updatedAt: want.updatedAt
  };
}

export type AgentMatchProjection = {
  matchId: string;
  wantId: string;
  wantQuery: string;
  listingId: string;
  title: string;
  url: string;
  verdict: string;
  status: string;
  score: number;
  worthExplanation: string;
  fairValueCents?: { low: number; high: number };
  dealMarginCents?: number;
  distanceMeters?: number;
  category?: string;
  neighborhood?: string;
  createdAt: string;
};

/** Sorts highest-worth matches first and projects canonical public listing links. */
export function projectMatchesForAgent(
  contexts: MatchWithContext[],
  verdicts: ReadonlyMap<string, AgentVerdictSummary>,
  webBaseUrl: string,
  cap: number
): AgentMatchProjection[] {
  const base = webBaseUrl.replace(/\/+$/, "");
  return [...contexts]
    .sort((left, right) =>
      right.match.score - left.match.score
      || right.match.createdAt.localeCompare(left.match.createdAt)
    )
    .slice(0, cap)
    .map(({ match, want, listing }) => {
      const details = match as typeof match & { dealMarginCents?: number };
      const verdict = verdicts.get(listing.id);
      return {
        matchId: match.id,
        wantId: want.id,
        wantQuery: want.query,
        listingId: listing.id,
        title: listing.title,
        url: `${base}/listing/${listing.id}`,
        verdict: verdict?.verdict ?? "unjudged",
        status: match.status,
        score: match.score,
        worthExplanation: match.worthExplanation,
        ...(verdict && verdict.fairValueHighCents > 0
          ? { fairValueCents: { low: verdict.fairValueLowCents, high: verdict.fairValueHighCents } }
          : {}),
        ...(details.dealMarginCents !== undefined ? { dealMarginCents: details.dealMarginCents } : {}),
        ...(match.distanceMeters !== undefined ? { distanceMeters: match.distanceMeters } : {}),
        ...(listing.category ? { category: listing.category } : {}),
        ...(listing.neighborhood ? { neighborhood: listing.neighborhood } : {}),
        createdAt: match.createdAt
      };
    });
}
