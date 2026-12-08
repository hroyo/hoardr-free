import type { HoardrDbClient } from "@hoardr/db/client";

/**
 * Read-only projections backing the agent-facing MCP surface.
 * Cross-domain read models only — all writes still flow through domain services.
 */

export type AgentScanStats = {
  ingestedTotal: number;
  ingestedLast24h: number;
  keepersTotal: number;
  rejectedTotal: number;
  latestIngestAt: string | undefined;
};

export async function scanStats(client: HoardrDbClient): Promise<AgentScanStats> {
  const rows = await client.sql<Array<{
    ingested_total: string | number;
    ingested_last_24h: string | number;
    keepers_total: string | number;
    rejected_total: string | number;
    latest_ingest_at: Date | null;
  }>>`
    select
      (select count(*) from listings) as ingested_total,
      (select count(*) from listings where created_at > now() - interval '24 hours') as ingested_last_24h,
      (select count(distinct listing_id) from verdicts where verdict = 'keeper') as keepers_total,
      (select count(distinct listing_id) from verdicts where verdict = 'reject') as rejected_total,
      (select max(created_at) from listings) as latest_ingest_at
  `;
  const row = rows[0];
  return {
    ingestedTotal: Number(row?.ingested_total ?? 0),
    ingestedLast24h: Number(row?.ingested_last_24h ?? 0),
    keepersTotal: Number(row?.keepers_total ?? 0),
    rejectedTotal: Number(row?.rejected_total ?? 0),
    latestIngestAt: row?.latest_ingest_at instanceof Date ? row.latest_ingest_at.toISOString() : undefined
  };
}

export type AgentVerdictSummary = {
  listingId: string;
  verdict: string;
  worthExplanation: string;
  fairValueLowCents: number;
  fairValueHighCents: number;
  conditionGrade: string;
};

/** Latest verdict per listing, batched — one query regardless of listing count. */
export async function latestVerdictsForListings(client: HoardrDbClient, listingIds: string[]): Promise<Map<string, AgentVerdictSummary>> {
  const result = new Map<string, AgentVerdictSummary>();
  if (listingIds.length === 0) return result;
  const rows = await client.sql<Array<{
    listing_id: string;
    verdict: string;
    worth_explanation: string;
    fair_value_low_cents: number;
    fair_value_high_cents: number;
    condition_grade: string;
  }>>`
    select distinct on (listing_id) listing_id, verdict, worth_explanation, fair_value_low_cents, fair_value_high_cents, condition_grade
    from verdicts
    where listing_id = any(${listingIds})
    order by listing_id, created_at desc
  `;
  for (const row of rows) {
    result.set(row.listing_id, {
      listingId: row.listing_id,
      verdict: row.verdict,
      worthExplanation: row.worth_explanation,
      fairValueLowCents: row.fair_value_low_cents,
      fairValueHighCents: row.fair_value_high_cents,
      conditionGrade: row.condition_grade
    });
  }
  return result;
}

/** Canonical product-web base URL for links handed to agents — env-driven, never hardcoded per lane. */
export function productWebBaseUrl(): string {
  const origins = (process.env.WEB_APP_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return (origins.find((origin) => origin.includes(".hoardr.free")) ?? origins[0] ?? "").replace(/\/+$/, "");
}

/**
 * Flattened catalog-spine fields for agent-facing inventory cards. These are
 * the same keys `catalog_projection`/`attrs` persist — enumerable facets the
 * taste ledger can count against — carried forward verbatim so /chat and MCP
 * stay identical.
 */
export function catalogCardFields(projection: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!projection || typeof projection !== "object") return {};
  const attrs = (projection.attrs ?? {}) as Record<string, unknown>;
  const value = (projection.value ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const copy = (key: string, source: Record<string, unknown>, sourceKey = key) => {
    const field = source[sourceKey];
    if (field !== undefined && field !== null && field !== "unknown") out[key] = field;
  };
  copy("canonicalCategory", projection);
  copy("subcategory", projection);
  copy("material", attrs);
  copy("eraStyle", attrs);
  copy("brand", attrs);
  copy("sizeClass", attrs);
  copy("pickupStyle", attrs);
  copy("stairs", attrs);
  copy("carryCrew", attrs);
  copy("mustGoByAt", attrs);
  copy("scarcityClass", value);
  copy("logisticsEffortScore", value);
  return out;
}

/** catalog_projection per listing, batched — one query regardless of count. */
export async function catalogProjectionsForListings(client: HoardrDbClient, listingIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (listingIds.length === 0) return result;
  const rows = await client.sql<Array<{ id: string; catalog_projection: Record<string, unknown> | string | null }>>`
    select id, catalog_projection from listings where id = any(${listingIds})
  `;
  for (const row of rows) {
    if (!row.catalog_projection) continue;
    result.set(row.id, typeof row.catalog_projection === "string" ? JSON.parse(row.catalog_projection) : row.catalog_projection);
  }
  return result;
}
