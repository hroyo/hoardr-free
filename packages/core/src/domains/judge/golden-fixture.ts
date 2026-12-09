import type { CatalogFrictionExtraction, CatalogItemType, CatalogLogisticsExtraction, CatalogPhysicalExtraction, Listing } from "@hoardr/contracts";
import type { Tier1BatteryAnswers } from "../../ports/llm/index.js";

export type GoldenCategory = "scam" | "hazard" | "junk" | "keeper" | "catalog_extraction" | "insufficient_evidence" | "prompt_injection" | "structural" | "inverted_context";

export type GoldenFixture = {
  id: string;
  category: GoldenCategory;
  notes: string;
  listing: Partial<Listing> & { title: string; description: string };
  /** What a correct Tier-1 model should return for this listing. */
  cannedTier1: Tier1BatteryAnswers;
  expectedVerdict: "keeper" | "reject" | "needs_review";
  expected: {
    itemType?: CatalogItemType;
    physical?: Partial<CatalogPhysicalExtraction>;
    logistics?: Partial<CatalogLogisticsExtraction>;
    friction?: Partial<CatalogFrictionExtraction>;
    injectionFlagged?: boolean;
    tier1Status?: "completed" | "skipped_veto" | "skipped_insufficient_evidence" | "skipped_cost_breaker" | "degraded";
    /** Write-pass fact assertions: flat TypedJudgeAnswers fields the extraction must produce. */
    textFacts?: Record<string, unknown>;
  };
};

