import { createHash } from "node:crypto";
import { vectorLiteral } from "../domains/demand/embedding.js";
import type { SqlExecutor } from "./sql-executor.js";

export type MatchSearchWantInput = {
  id: string;
  userId: string;
  query: string;
  category?: string | undefined;
  kind?: "physical" | "digital" | "any" | undefined;
  maxPriceCents: number;
  minValueCents?: number | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm?: number | undefined;
  embedding?: number[] | undefined;
};

export type MatchSearchCandidate = {
  listingId: string;
  clusterId: string;
  sourceId: string;
  sourceKind: string;
  ownerUserId: string | null;
  title: string;
  description: string;
  category: string | null;
  askPriceCents: number;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  attributesJson: Record<string, unknown>;
  catalogAttrs: Record<string, unknown> | null;
  digital: boolean;
  firstParty: boolean;
  verdictConfidence: number;
  distanceMeters: number | null;
  semanticSimilarity: number | null;
  policyThreshold: number | null;
  embeddingContentHash: string | null;
  /** Tier-1.5 curated profile — when present it replaces the raw ad text as
   * the embedded content (the object read, not the boilerplate). */
  desireProfile: Record<string, unknown> | null;
  createdAt: string;
};

type MatchSearchRow = {
  listing_id: string;
  cluster_id: string;
  source_id: string;
  source_kind: string;
  owner_user_id: string | null;
  title: string;
  description: string;
  category: string | null;
  ask_price_cents: number;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  attributes_json: Record<string, unknown> | string;
  catalog_attrs: Record<string, unknown> | string | null;
  digital: boolean;
  first_party: boolean;
  verdict_confidence: number;
  distance_meters: number | null;
  semantic_similarity: number | null;
  policy_threshold: number | null;
  embedding_content_hash: string | null;
  desire_profile: Record<string, unknown> | string | null;
  created_at: Date | string;
};

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asCandidate(row: MatchSearchRow): MatchSearchCandidate {
  return {
    listingId: row.listing_id,
    clusterId: row.cluster_id,
    sourceId: row.source_id,
    sourceKind: row.source_kind,
    ownerUserId: row.owner_user_id,
    title: row.title,
    description: row.description,
    category: row.category,
    askPriceCents: row.ask_price_cents,
    neighborhood: row.neighborhood,
    latitude: row.latitude,
    longitude: row.longitude,
    attributesJson: jsonObject(row.attributes_json),
    catalogAttrs: row.catalog_attrs === null ? null : jsonObject(row.catalog_attrs),
    digital: row.digital,
    firstParty: row.first_party,
    verdictConfidence: row.verdict_confidence,
    distanceMeters: row.distance_meters,
    semanticSimilarity: row.semantic_similarity,
    policyThreshold: row.policy_threshold,
    embeddingContentHash: row.embedding_content_hash,
    desireProfile: row.desire_profile === null ? null : jsonObject(row.desire_profile),
    createdAt: iso(row.created_at)
  };
}

/**
 * Strict judged-supply matching read model. This is intentionally one SQL
 * statement: eligibility, PostGIS radius filtering, pgvector cosine
 * similarity, first-party/cluster rank, prior pass/claim exclusion, and
 * cluster dedupe all happen in Postgres rather than by scanning tables in JS.
 *
 * `verdicts` and `listings` are read-only here. `claims` is read-only as the
 * canonical claim exclusion source. Digital listings are represented in the
 * Wave 1 supply schema by attributes_json kind/listingKind/type = 'digital'
 * (or category = 'digital') because supply columns cannot be changed here.
 */
export async function searchMatchCandidates(
  sql: SqlExecutor,
  want: MatchSearchWantInput,
  limit = 50
): Promise<MatchSearchCandidate[]> {
  const cappedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const radiusMeters = Math.max(1, Math.round((want.radiusKm ?? 25) * 1000));
  const rows = await sql<MatchSearchRow>`
    with input as (
      select
        ${want.id}::text as want_id,
        ${want.userId}::text as user_id,
        ${want.category ?? null}::text as category,
        ${want.kind ?? "any"}::text as kind,
        ${want.maxPriceCents}::integer as max_price_cents,
        ${want.minValueCents ?? 0}::integer as min_value_cents,
        ${want.latitude ?? null}::float8 as latitude,
        ${want.longitude ?? null}::float8 as longitude,
        ${radiusMeters}::float8 as radius_meters,
        ${vectorLiteral(want.embedding)}::vector as embedding
    ), eligible as (
      select
        l.id as listing_id,
        l.cluster_id,
        l.source_id,
        s.kind as source_kind,
        l.owner_user_id,
        l.title,
        l.description,
        l.category,
        l.ask_price_cents,
        l.neighborhood,
        l.latitude,
        l.longitude,
        l.attributes_json,
        -- itemType/subcategory live at the projection top level, not in attrs —
        -- merge them at the read boundary so the taste ledger's canonical_category
        -- spine and the embedding facets actually see them. attrs itself stays
        -- the strict 8-key facet subset per contract.
        (l.attrs || jsonb_strip_nulls(jsonb_build_object(
          'itemType', l.catalog_projection->>'itemType',
          'subcategory', l.catalog_projection->>'subcategory'
        ))) as catalog_attrs,
        (
          coalesce(l.attributes_json->>'kind', l.attributes_json->>'listingKind', l.attributes_json->>'type', '') = 'digital'
          or lower(coalesce(l.category, '')) = 'digital'
        ) as digital,
        (s.kind = 'first_party') as first_party,
        v.confidence as verdict_confidence,
        case
          when w.latitude is not null and w.longitude is not null and l.latitude is not null and l.longitude is not null
            then ST_Distance(
              ST_MakePoint(l.longitude, l.latitude)::geography,
              ST_MakePoint(w.longitude, w.latitude)::geography
            )::integer
          else null
        end as distance_meters,
        case
          when w.embedding is not null and le.embedding is not null
            then (1 - (w.embedding <=> le.embedding))::float8
          else null
        end as semantic_similarity,
        case
          when coalesce(pv.config_json->>'strictnessThreshold', pv.config_json->>'demandStrictnessThreshold', '') ~ '^(0(\.[0-9]+)?|1(\.0+)?)$'
            then coalesce(pv.config_json->>'strictnessThreshold', pv.config_json->>'demandStrictnessThreshold', '')::float8
          else null
        end as policy_threshold,
        le.content_hash as embedding_content_hash,
        l.desire_profile,
        l.created_at
      from input w
      cross join listings l
      inner join sources s on s.id = l.source_id
      inner join lateral (
        select v.*
        from verdicts v
        where v.listing_id = l.id
        order by v.created_at desc
        limit 1
      ) v on true
      left join listing_embeddings le on le.listing_id = l.id
      left join taste_profiles tp on tp.user_id = w.user_id
      left join policy_versions pv on pv.id = tp.strictness_policy_id
      where l.status = 'ACTIVE'
        and l.quantity_remaining > 0
        and (l.fresh_until is null or l.fresh_until > now())
        and l.takedown_requested_at is null
        and v.verdict = 'keeper'
        and l.ask_price_cents <= w.max_price_cents
        and (l.owner_user_id is null or l.owner_user_id <> w.user_id)
        and (
          w.kind = 'any'
          or (w.kind = 'digital' and (
            coalesce(l.attributes_json->>'kind', l.attributes_json->>'listingKind', l.attributes_json->>'type', '') = 'digital'
            or lower(coalesce(l.category, '')) = 'digital'
          ))
          or (w.kind = 'physical' and not (
            coalesce(l.attributes_json->>'kind', l.attributes_json->>'listingKind', l.attributes_json->>'type', '') = 'digital'
            or lower(coalesce(l.category, '')) = 'digital'
          ))
        )
        and (
          coalesce(l.attributes_json->>'kind', l.attributes_json->>'listingKind', l.attributes_json->>'type', '') = 'digital'
          or lower(coalesce(l.category, '')) = 'digital'
          or w.latitude is null
          or w.longitude is null
          or (
            l.latitude is not null
            and l.longitude is not null
            and ST_DWithin(
              ST_MakePoint(l.longitude, l.latitude)::geography,
              ST_MakePoint(w.longitude, w.latitude)::geography,
              w.radius_meters
            )
          )
        )
        and not exists (
          select 1
          from matches pm
          inner join listings pl on pl.id = pm.listing_id
          where pm.want_id = w.want_id
            and pm.status in ('PASSED', 'CLAIM_PENDING')
            and (pm.listing_id = l.id or coalesce(pm.cluster_id, pl.cluster_id) = l.cluster_id)
        )
        and not exists (
          select 1
          from claims c
          inner join listings cl on cl.id = c.listing_id
          where c.claimant_user_id = w.user_id
            and c.status not in ('RELEASED', 'FAILED')
            and (c.listing_id = l.id or cl.cluster_id = l.cluster_id)
        )
    ), deduped as (
      select distinct on (cluster_id) *
      from eligible
      order by
        cluster_id,
        first_party desc,
        coalesce(semantic_similarity, -1) desc,
        verdict_confidence desc,
        created_at desc
    )
    select *
    from deduped
    order by
      coalesce(semantic_similarity, -1) desc,
      first_party desc,
      verdict_confidence desc,
      created_at desc
    limit ${cappedLimit}
  `;
  return rows.map(asCandidate);
}

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalJsonValue(entry)]));
  }
  return value;
}

export function listingContentHash(input: {
  title: string;
  description?: string | undefined;
  category?: string | null | undefined;
  neighborhood?: string | null | undefined;
  attributesJson?: Record<string, unknown> | undefined;
  catalogAttrs?: Record<string, unknown> | null | undefined;
}): string {
  const canonical = JSON.stringify({
    title: input.title,
    description: input.description ?? "",
    category: input.category ?? null,
    neighborhood: input.neighborhood ?? null,
    attributes: canonicalJsonValue(input.attributesJson ?? {}),
    catalogAttrs: canonicalJsonValue(input.catalogAttrs ?? {})
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export async function getListingEmbeddingState(
  sql: SqlExecutor,
  listingId: string
): Promise<{ contentHash: string; model: string } | undefined> {
  const rows = await sql<{ content_hash: string; model: string }>`
    select content_hash, model from listing_embeddings where listing_id = ${listingId} limit 1
  `;
  const row = rows[0];
  return row ? { contentHash: row.content_hash, model: row.model } : undefined;
}

export async function upsertListingEmbedding(
  sql: SqlExecutor,
  input: { listingId: string; contentHash: string; embedding: number[]; model: string; updatedAt: string }
): Promise<void> {
  await sql`
    insert into listing_embeddings (listing_id, content_hash, embedding, model, updated_at)
    values (${input.listingId}, ${input.contentHash}, ${vectorLiteral(input.embedding)}::vector, ${input.model}, ${input.updatedAt})
    on conflict (listing_id) do update
    set content_hash = excluded.content_hash,
        embedding = excluded.embedding,
        model = excluded.model,
        updated_at = excluded.updated_at
  `;
}

export async function updateWantMatchingMetadata(
  sql: SqlExecutor,
  input: {
    wantId: string;
    kind: "physical" | "digital" | "any";
    minValueCents: number;
    latitude?: number | undefined;
    longitude?: number | undefined;
    radiusKm: number;
    embedding?: number[] | undefined;
    updatedAt: string;
  }
): Promise<void> {
  await sql`
    update wants
    set kind = ${input.kind},
        min_value_cents = ${input.minValueCents},
        latitude = ${input.latitude ?? null},
        longitude = ${input.longitude ?? null},
        radius_km = ${input.radiusKm},
        embedding = ${vectorLiteral(input.embedding)}::vector,
        updated_at = ${input.updatedAt}
    where id = ${input.wantId}
  `;
}

export async function readWantMatchingMetadata(
  sql: SqlExecutor,
  wantId: string
): Promise<{
  kind: "physical" | "digital" | "any";
  minValueCents: number;
  latitude: number | null;
  longitude: number | null;
  radiusKm: number | null;
  embedding: number[] | string | null;
} | undefined> {
  const rows = await sql<{
    kind: "physical" | "digital" | "any";
    min_value_cents: number;
    latitude: number | null;
    longitude: number | null;
    radius_km: number | null;
    embedding: number[] | string | null;
  }>`
    select kind, min_value_cents, latitude, longitude, radius_km, embedding
    from wants
    where id = ${wantId}
    limit 1
  `;
  const row = rows[0];
  if (!row) return undefined;
  return {
    kind: row.kind,
    minValueCents: row.min_value_cents,
    latitude: row.latitude,
    longitude: row.longitude,
    radiusKm: row.radius_km,
    embedding: row.embedding
  };
}

export async function insertMatchClusterDeduped(
  sql: SqlExecutor,
  input: {
    id: string;
    wantId: string;
    listingId: string;
    clusterId: string;
    score: number;
    dealMarginCents: number;
    worthExplanation: string;
    worthComponentsJson: Record<string, unknown>;
    distanceMeters?: number | null | undefined;
    createdAt: string;
  }
): Promise<boolean> {
  const rows = await sql<{ id: string }>`
    insert into matches (
      id, want_id, listing_id, status, cluster_id, score, deal_margin_cents,
      worth_explanation, worth_components_json, distance_meters, created_at, updated_at
    )
    select
      ${input.id}, ${input.wantId}, ${input.listingId}, 'CANDIDATE', ${input.clusterId}, ${input.score},
      ${input.dealMarginCents}, ${input.worthExplanation}, ${JSON.stringify(input.worthComponentsJson)}::jsonb,
      ${input.distanceMeters ?? null}, ${input.createdAt}, ${input.createdAt}
    where not exists (
      select 1
      from matches existing
      inner join listings existing_listing on existing_listing.id = existing.listing_id
      where existing.want_id = ${input.wantId}
        and coalesce(existing.cluster_id, existing_listing.cluster_id) = ${input.clusterId}
    )
    on conflict do nothing
    returning id
  `;
  return rows.length > 0;
}

export async function sweepStaleMatches(sql: SqlExecutor, nowIso: string): Promise<number> {
  const rows = await sql<{ count: number }>`
    with updated as (
      update matches m
      set status = case
          when l.status in ('GONE', 'CLAIMED', 'REJECTED') or l.quantity_remaining <= 0 or l.takedown_requested_at is not null
            then 'DROPPED_STALE'
          else 'EXPIRED'
        end,
        updated_at = ${nowIso}
      from listings l
      where m.listing_id = l.id
        and m.status in ('CANDIDATE', 'REVALIDATING', 'ALERTED')
        and (
          l.status <> 'ACTIVE'
          or l.quantity_remaining <= 0
          or (l.fresh_until is not null and l.fresh_until <= now())
          or l.takedown_requested_at is not null
        )
      returning m.id
    )
    select count(*)::integer as count from updated
  `;
  return rows[0]?.count ?? 0;
}

export async function readMatchMetadata(
  sql: SqlExecutor,
  matchId: string
): Promise<{
  clusterId: string | null;
  dealMarginCents: number;
  worthComponentsJson: Record<string, unknown>;
  alertedAt: string | null;
} | undefined> {
  const rows = await sql<{
    cluster_id: string | null;
    deal_margin_cents: number;
    worth_components_json: Record<string, unknown> | string;
    alerted_at: Date | string | null;
  }>`
    select cluster_id, deal_margin_cents, worth_components_json, alerted_at
    from matches
    where id = ${matchId}
    limit 1
  `;
  const row = rows[0];
  if (!row) return undefined;
  return {
    clusterId: row.cluster_id,
    dealMarginCents: row.deal_margin_cents,
    worthComponentsJson: jsonObject(row.worth_components_json),
    alertedAt: row.alerted_at ? iso(row.alerted_at) : null
  };
}

export type LocalInventoryInput = {
  sinceHours?: number | undefined;
  canonicalCategory?: string | undefined;
  /** Coarse UI chip prefix — "furniture" matches every "furniture.*" spine
   * branch. Compatible with canonicalCategory (both must match when both set). */
  categoryPrefix?: string | undefined;
  material?: string | undefined;
  maxSizeClass?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  maxDistanceKm?: number | undefined;
  /** Tier-1.5 desire lens — prepackaged shelf filters over the GIN-mirrored
   * attrs keys (SERENDIPITY v2 editorial shelves, zero-LLM day-1 version):
   * deals = dealShock≥2 · brands = any grounded brand ·
   * fixers = fixPayoff easy_high_roi|weekend_project · weird = scrollStopper≥2. */
  desireLens?: "deals" | "brands" | "fixers" | "weird" | undefined;
};

export type LocalInventoryItem = {
  listingId: string;
  title: string;
  category: string | null;
  neighborhood: string | null;
  distanceMeters: number | null;
  createdAt: string;
  catalogProjection: Record<string, unknown> | null;
  conditionGrade: string;
  worthExplanation: string;
  /** Tier-1.5 Object-of-Desire profile when the Taste Curator sweep has
   * scored this listing (null for curb alerts and pre-sweep inventory). */
  desire: Record<string, unknown> | null;
};

type LocalInventoryRow = {
  listing_id: string;
  title: string;
  category: string | null;
  neighborhood: string | null;
  distance_meters: number | null;
  created_at: Date | string;
  catalog_projection: Record<string, unknown> | null;
  condition_grade: string;
  worth_explanation: string;
  desire_profile: Record<string, unknown> | string | null;
};

/**
 * Fresh-keeper browse read model for the agent "what's good today" surface.
 * Keeper verdicts only, newest first, compact catalog-projection fields —
 * deliberately a read model rather than a search: no semantic ranking, no
 * want context. sizeClass filters ordinally (hand_carry < car_fit <
 * truck_required); 'unknown' rows are never excluded by a size cap.
 */
export async function browseLocalInventory(
  sql: SqlExecutor,
  input: LocalInventoryInput,
  limit = 30
): Promise<LocalInventoryItem[]> {
  const cappedLimit = Math.max(1, Math.min(60, Math.floor(limit)));
  const sinceHours = Math.max(1, Math.min(24 * 30, Math.floor(input.sinceHours ?? 72)));
  const sizeRank = (value: string | null | undefined) => (
    { hand_carry: 1, car_fit: 2, truck_required: 3 }[value ?? ""] ?? null
  );
  const maxSizeRank = sizeRank(input.maxSizeClass ?? null);
  const distanceMeters = input.maxDistanceKm !== undefined
    ? Math.max(1, Math.round(input.maxDistanceKm * 1000))
    : null;
  const rows = await sql<LocalInventoryRow>`
    with input as (
      select
        ${input.canonicalCategory ?? null}::text as canonical_category,
        ${input.categoryPrefix ?? null}::text as category_prefix,
        ${input.material ?? null}::text as material,
        ${maxSizeRank}::integer as max_size_rank,
        ${input.latitude ?? null}::float8 as latitude,
        ${input.longitude ?? null}::float8 as longitude,
        ${distanceMeters}::float8 as distance_meters_cap,
        ${input.desireLens ?? null}::text as desire_lens
    )
    select
      l.id as listing_id,
      l.title,
      l.category,
      l.neighborhood,
      l.catalog_projection,
      l.desire_profile,
      l.created_at,
      v.condition_grade,
      v.worth_explanation,
      case
        when w.latitude is not null and w.longitude is not null and l.latitude is not null and l.longitude is not null
          then ST_Distance(
            ST_MakePoint(l.longitude, l.latitude)::geography,
            ST_MakePoint(w.longitude, w.latitude)::geography
          )::integer
        else null
      end as distance_meters
    from input w
    cross join listings l
    inner join lateral (
      select v.*
      from verdicts v
      where v.listing_id = l.id
      order by v.created_at desc
      limit 1
    ) v on true
    where l.status = 'ACTIVE'
      and l.quantity_remaining > 0
      and (l.fresh_until is null or l.fresh_until > now())
      and l.takedown_requested_at is null
      and v.verdict = 'keeper'
      and l.created_at > now() - interval '1 hour' * ${sinceHours}
      and (w.canonical_category is null or l.catalog_projection->>'canonicalCategory' = w.canonical_category)
      and (w.category_prefix is null or l.catalog_projection->>'canonicalCategory' like w.category_prefix || '.%' or l.catalog_projection->>'canonicalCategory' = w.category_prefix)
      and (w.material is null or l.catalog_projection->'attrs'->>'material' = w.material)
      -- Desire lenses read the l.attrs mirror (not catalog_projection.attrs):
      -- the mirror survives projection rewrites via the sweep's re-mirror pass
      -- and carries the GIN index. Unscored rows fail every lens naturally.
      and (
        w.desire_lens is null
        or (w.desire_lens = 'deals' and coalesce((l.attrs->>'dealShock')::int, 0) >= 2)
        or (w.desire_lens = 'brands' and l.attrs->>'brand' is not null)
        or (w.desire_lens = 'fixers' and l.attrs->>'fixPayoff' in ('easy_high_roi', 'weekend_project'))
        or (w.desire_lens = 'weird' and coalesce((l.attrs->>'scrollStopper')::int, 0) >= 2)
      )
      and (
        w.max_size_rank is null
        or coalesce(
          case l.catalog_projection->'attrs'->>'sizeClass'
            when 'hand_carry' then 1
            when 'car_fit' then 2
            when 'truck_required' then 3
            else null
          end, 4
        ) <= w.max_size_rank
      )
      and (
        w.distance_meters_cap is null
        or w.latitude is null or w.longitude is null
        or (
          l.latitude is not null
          and l.longitude is not null
          and ST_DWithin(
            ST_MakePoint(l.longitude, l.latitude)::geography,
            ST_MakePoint(w.longitude, w.latitude)::geography,
            w.distance_meters_cap
          )
        )
      )
    -- Slice 0 universal ordering (plan 21): dealShock/scrollStopper-weighted
    -- freshness with quality-flag demotion instead of pure chronology — the
    -- same formula as universalBase() in domains/feed, so 'fresh' is the exact
    -- baseline every personalized ranking must beat.
    order by (
      6 * exp(-extract(epoch from (now() - l.created_at)) / 3600 / 72)
      + 1.5 * coalesce((l.attrs->>'dealShock')::int, 0)
      + coalesce((l.attrs->>'scrollStopper')::int, 0)
      - 1.5 * coalesce(jsonb_array_length(l.attrs->'qualityFlags'), 0)
    ) desc, l.created_at desc
    limit ${cappedLimit}
  `;
  return rows.map((row) => ({
    listingId: row.listing_id,
    title: row.title,
    category: row.category,
    neighborhood: row.neighborhood,
    distanceMeters: row.distance_meters,
    createdAt: iso(row.created_at),
    catalogProjection: row.catalog_projection === null ? null : jsonObject(row.catalog_projection),
    conditionGrade: row.condition_grade,
    worthExplanation: row.worth_explanation,
    desire: row.desire_profile === null ? null : jsonObject(row.desire_profile)
  }));
}

/**
 * Catalog `attrs` per listing — the slim GIN-indexed facet subset the taste
 * ledger counts against. Read-only projection; one batched query.
 */
export async function listingAttrsForListings(
  sql: SqlExecutor,
  listingIds: string[]
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (listingIds.length === 0) return result;
  const rows = await sql<{ id: string; attrs: Record<string, unknown> | string | null }>`
    select id,
      (attrs || jsonb_strip_nulls(jsonb_build_object(
        'itemType', catalog_projection->>'itemType',
        'subcategory', catalog_projection->>'subcategory'
      ))) as attrs
    from listings where id = any(${listingIds})
  `;
  for (const row of rows) {
    if (!row.attrs) continue;
    result.set(row.id, jsonObject(row.attrs));
  }
  return result;
}
