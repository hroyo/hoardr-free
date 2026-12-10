import type { Listing, Match, Want, WantBundle } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { DemandRepository, MatchWithContext, TasteProfileRow, UserListingStateRow } from "@hoardr/core/domains/demand/service";

type UserListingStateDbRow = {
  user_id: string;
  listing_id: string;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  seen_count: number;
  seen_ms: number;
  opened_at: Date | string | null;
  saved_at: Date | string | null;
  unsaved_at: Date | string | null;
  passed_at: Date | string | null;
  pass_reason: UserListingStateRow["passReason"];
  claimed_at: Date | string | null;
  suppressed_at: Date | string | null;
  suppressed_reason: string | null;
  last_served_at: Date | string | null;
  last_served_position: number | null;
  last_served_lens: UserListingStateRow["lastServedLens"];
  last_served_ranker: string | null;
  wildcard_impressions: number;
  wildcard_taps: number;
};

function asUserListingState(row: UserListingStateDbRow): UserListingStateRow {
  const t = (value: Date | string | null): string | null => (value == null ? null : value instanceof Date ? value.toISOString() : new Date(value).toISOString());
  return {
    userId: row.user_id,
    listingId: row.listing_id,
    firstSeenAt: t(row.first_seen_at) ?? new Date().toISOString(),
    lastSeenAt: t(row.last_seen_at) ?? new Date().toISOString(),
    seenCount: row.seen_count,
    seenMs: row.seen_ms,
    openedAt: t(row.opened_at),
    savedAt: t(row.saved_at),
    unsavedAt: t(row.unsaved_at),
    passedAt: t(row.passed_at),
    passReason: row.pass_reason,
    claimedAt: t(row.claimed_at),
    suppressedAt: t(row.suppressed_at),
    suppressedReason: row.suppressed_reason,
    lastServedAt: t(row.last_served_at),
    lastServedPosition: row.last_served_position,
    lastServedLens: row.last_served_lens,
    lastServedRanker: row.last_served_ranker,
    wildcardImpressions: row.wildcard_impressions,
    wildcardTaps: row.wildcard_taps
  };
}

type WantBundleRow = {
  id: string;
  user_id: string;
  title: string;
  goal_prompt: string;
  status: WantBundle["status"];
  area_label: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_km: number;
  strictness_tier: WantBundle["strictnessTier"];
  constraints_json: Record<string, unknown> | string;
  thread_id: string | null;
  created_at: Date;
  updated_at: Date;
};

function asWantBundle(row: WantBundleRow): WantBundle {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    goalPrompt: row.goal_prompt,
    status: row.status,
    ...(row.area_label ? { areaLabel: row.area_label } : {}),
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    radiusKm: row.radius_km,
    strictnessTier: row.strictness_tier,
    constraintsJson: jsonObject(row.constraints_json) as WantBundle["constraintsJson"],
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as WantBundle;
}

type WantRow = {
  id: string;
  user_id: string;
  query: string;
  category: string | null;
  status: Want["status"];
  strictness_tier: Want["strictnessTier"];
  max_price_cents: number;
  mandate_json: Record<string, unknown> | string;
  bundle_id: string | null;
  created_at: Date;
  updated_at: Date;
};

type MatchRow = {
  id: string;
  want_id: string;
  listing_id: string;
  status: Match["status"];
  score: number;
  worth_explanation: string;
  distance_meters: number | null;
  created_at: Date;
  updated_at: Date;
};

type ListingRow = {
  id: string;
  cluster_id: string;
  source_id: string;
  owner_user_id: string | null;
  title: string;
  description: string;
  category: string | null;
  pricing_mode: Listing["pricingMode"];
  ask_price_cents: number;
  quantity_total: number;
  quantity_remaining: number;
  status: Listing["status"];
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  image_keys: string[] | string;
  attributes_json: Record<string, unknown> | string;
  last_seen_at: Date;
  fresh_until: Date;
  verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function jsonArray(value: string[] | string): string[] {
  return typeof value === "string" ? JSON.parse(value) as string[] : value;
}

function asWant(row: WantRow): Want {
  return {
    id: row.id,
    userId: row.user_id,
    query: row.query,
    ...(row.category ? { category: row.category } : {}),
    status: row.status,
    strictnessTier: row.strictness_tier,
    maxPriceCents: row.max_price_cents,
    mandateJson: jsonObject(row.mandate_json),
    ...(row.bundle_id ? { bundleId: row.bundle_id } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as Want;
}

function asMatch(row: MatchRow): Match {
  return {
    id: row.id,
    wantId: row.want_id,
    listingId: row.listing_id,
    status: row.status,
    score: row.score,
    worthExplanation: row.worth_explanation,
    ...(row.distance_meters !== null ? { distanceMeters: row.distance_meters } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as Match;
}

function asListing(row: ListingRow): Listing {
  return {
    id: row.id,
    clusterId: row.cluster_id,
    sourceId: row.source_id,
    ...(row.owner_user_id ? { ownerUserId: row.owner_user_id } : {}),
    title: row.title,
    description: row.description,
    ...(row.category ? { category: row.category } : {}),
    pricingMode: row.pricing_mode,
    askPriceCents: row.ask_price_cents,
    quantityTotal: row.quantity_total,
    quantityRemaining: row.quantity_remaining,
    status: row.status,
    ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    imageKeys: jsonArray(row.image_keys),
    attributesJson: jsonObject(row.attributes_json),
    lastSeenAt: iso(row.last_seen_at),
    freshUntil: iso(row.fresh_until),
    ...(row.verified_at ? { verifiedAt: iso(row.verified_at) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as Listing;
}

export class SqlDemandRepository implements DemandRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async insertWant(want: Want): Promise<void> {
    await this.sql`
      insert into wants (id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at)
      values (${want.id}, ${want.userId}, ${want.query}, ${want.category ?? null}, ${want.status}, ${want.strictnessTier}, ${want.maxPriceCents},
        ${JSON.stringify(want.mandateJson)}::jsonb, ${want.bundleId ?? null}, ${want.createdAt}, ${want.updatedAt})
    `;
  }

  async findWant(id: string): Promise<Want | undefined> {
    const rows = await this.sql<WantRow[]>`select id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at from wants where id = ${id} limit 1`;
    return rows[0] ? asWant(rows[0]) : undefined;
  }

  async listWantsForUser(userId: string): Promise<Want[]> {
    const rows = await this.sql<WantRow[]>`select id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at from wants where user_id = ${userId} order by created_at desc limit 100`;
    return rows.map(asWant);
  }

  async listActiveWants(): Promise<Want[]> {
    const rows = await this.sql<WantRow[]>`select id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at from wants where status = 'ACTIVE' order by created_at asc limit 500`;
    return rows.map(asWant);
  }

  async listActiveListings(limit: number): Promise<Listing[]> {
    const rows = await this.sql<ListingRow[]>`
      select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
      where status = 'ACTIVE' and fresh_until > now() and takedown_requested_at is null
      order by created_at desc
      limit ${limit}
    `;
    return rows.map(asListing);
  }

  async insertMatchIgnore(match: Match): Promise<boolean> {
    const rows = await this.sql<{ id: string }[]>`
      insert into matches (id, want_id, listing_id, status, score, worth_explanation, distance_meters, created_at, updated_at)
      values (${match.id}, ${match.wantId}, ${match.listingId}, ${match.status}, ${match.score}, ${match.worthExplanation},
        ${match.distanceMeters ?? null}, ${match.createdAt}, ${match.updatedAt})
      on conflict (want_id, listing_id) do nothing
      returning id
    `;
    return rows.length > 0;
  }


  async findMatch(id: string): Promise<MatchWithContext | undefined> {
    const rows = await this.sql<MatchRow[]>`
      select id, want_id, listing_id, status, score, worth_explanation, distance_meters, created_at, updated_at from matches where id = ${id} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    const want = await this.findWant(row.want_id);
    const listingRows = await this.sql<ListingRow[]>`select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
      quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
      last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${row.listing_id} limit 1`;
    if (!want || !listingRows[0]) return undefined;
    return { match: asMatch(row), want, listing: asListing(listingRows[0]) };
  }

  async updateWantStatus(wantId: string, status: Want["status"], updatedAt: string): Promise<void> {
    await this.sql`update wants set status = ${status}, updated_at = ${updatedAt} where id = ${wantId}`;
  }

  async updateMatchStatus(matchId: string, status: Match["status"], updatedAt: string, input: { alertedAt?: string } = {}): Promise<void> {
    await this.sql`
      update matches
      set status = ${status}, updated_at = ${updatedAt}, alerted_at = coalesce(${input.alertedAt ?? null}, alerted_at)
      where id = ${matchId}
    `;
  }

  async listMatchesForUser(userId: string, limit: number): Promise<MatchWithContext[]> {
    const wants = await this.listWantsForUser(userId);
    const output: MatchWithContext[] = [];
    for (const want of wants) {
      const rows = await this.sql<MatchRow[]>`
        select id, want_id, listing_id, status, score, worth_explanation, distance_meters, created_at, updated_at from matches where want_id = ${want.id} order by score desc, created_at desc limit ${limit}
      `;
      for (const row of rows) {
        // Dead inventory must never be presented as an actionable match. The sweep
        // lifecycle runs asynchronously, so filter at read time rather than relying on
        // DROPPED_STALE/EXPIRED already having been written. PASSED and CLAIM_PENDING
        // are user-actioned history: they remain visible even after the underlying
        // listing dies because they explain a decision or an in-progress claim.
        // System-terminal EXPIRED/DROPPED_STALE rows are not inbox items and are excluded.
        const preserveAsHistory = row.status === "PASSED" || row.status === "CLAIM_PENDING";
        const actionableStatus = row.status === "CANDIDATE" || row.status === "REVALIDATING" || row.status === "ALERTED";
        if (!preserveAsHistory && !actionableStatus) continue;
        const listingRows = preserveAsHistory
          ? await this.sql<ListingRow[]>`select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
              quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
              last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${row.listing_id} limit 1`
          : await this.sql<ListingRow[]>`select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
              quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
              last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
            where id = ${row.listing_id}
              and status = 'ACTIVE'
              and quantity_remaining > 0
              and (fresh_until is null or fresh_until > now())
              and takedown_requested_at is null
            limit 1`;
        if (listingRows[0]) output.push({ match: asMatch(row), want, listing: asListing(listingRows[0]) });
      }
    }
    return output
      .sort((a, b) => b.match.score - a.match.score || b.match.createdAt.localeCompare(a.match.createdAt))
      .slice(0, limit);
  }
  async getTasteProfile(userId: string): Promise<TasteProfileRow | undefined> {
    const rows = await this.sql<Array<{
      user_id: string;
      physics_jsonb: Record<string, unknown> | string;
      tag_weights_jsonb: Record<string, TasteProfileRow["tagWeightsJson"][string]> | string;
      constitution_jsonb: Record<string, unknown> | string;
      signals_jsonb: Record<string, unknown>[] | string;
      updated_signal_cursor: string | null;
      updated_at: Date | string;
    }>>`
      select user_id, physics_jsonb, tag_weights_jsonb, constitution_jsonb, signals_jsonb, updated_signal_cursor, updated_at
      from taste_profiles where user_id = ${userId} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    const json = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);
    return {
      userId: row.user_id,
      physicsJson: json(row.physics_jsonb) ?? {},
      tagWeightsJson: json(row.tag_weights_jsonb) ?? {},
      constitutionJson: json(row.constitution_jsonb) ?? {},
      signalsJson: json(row.signals_jsonb) ?? [],
      updatedSignalCursor: row.updated_signal_cursor,
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : new Date(row.updated_at).toISOString()
    };
  }

  async upsertTasteProfile(profile: TasteProfileRow): Promise<void> {
    await this.sql`
      insert into taste_profiles (user_id, physics_jsonb, tag_weights_jsonb, constitution_jsonb, signals_jsonb, updated_signal_cursor, updated_at)
      values (${profile.userId}, ${JSON.stringify(profile.physicsJson)}::jsonb, ${JSON.stringify(profile.tagWeightsJson)}::jsonb,
        ${JSON.stringify(profile.constitutionJson)}::jsonb, ${JSON.stringify(profile.signalsJson)}::jsonb,
        ${profile.updatedSignalCursor}, ${profile.updatedAt})
      on conflict (user_id) do update set
        physics_jsonb = excluded.physics_jsonb,
        tag_weights_jsonb = excluded.tag_weights_jsonb,
        constitution_jsonb = excluded.constitution_jsonb,
        signals_jsonb = excluded.signals_jsonb,
        updated_signal_cursor = excluded.updated_signal_cursor,
        updated_at = excluded.updated_at
    `;
  }

  async getUserListingState(userId: string, listingId: string): Promise<UserListingStateRow | undefined> {
    const rows = await this.sql<UserListingStateDbRow[]>`
      select * from user_listing_state where user_id = ${userId} and listing_id = ${listingId} limit 1
    `;
    return rows[0] ? asUserListingState(rows[0]) : undefined;
  }

  async upsertUserListingState(row: UserListingStateRow): Promise<void> {
    await this.sql`
      insert into user_listing_state (
        user_id, listing_id, first_seen_at, last_seen_at, seen_count, seen_ms,
        opened_at, saved_at, unsaved_at, passed_at, pass_reason, claimed_at,
        suppressed_at, suppressed_reason,
        last_served_at, last_served_position, last_served_lens, last_served_ranker,
        wildcard_impressions, wildcard_taps
      ) values (
        ${row.userId}, ${row.listingId}, ${row.firstSeenAt}, ${row.lastSeenAt}, ${row.seenCount}, ${row.seenMs},
        ${row.openedAt}, ${row.savedAt}, ${row.unsavedAt}, ${row.passedAt}, ${row.passReason}, ${row.claimedAt},
        ${row.suppressedAt}, ${row.suppressedReason},
        ${row.lastServedAt}, ${row.lastServedPosition}, ${row.lastServedLens}, ${row.lastServedRanker},
        ${row.wildcardImpressions}, ${row.wildcardTaps}
      )
      on conflict (user_id, listing_id) do update set
        first_seen_at = excluded.first_seen_at,
        last_seen_at = excluded.last_seen_at,
        seen_count = excluded.seen_count,
        seen_ms = excluded.seen_ms,
        opened_at = excluded.opened_at,
        saved_at = excluded.saved_at,
        unsaved_at = excluded.unsaved_at,
        passed_at = excluded.passed_at,
        pass_reason = excluded.pass_reason,
        claimed_at = excluded.claimed_at,
        suppressed_at = excluded.suppressed_at,
        suppressed_reason = excluded.suppressed_reason,
        last_served_at = excluded.last_served_at,
        last_served_position = excluded.last_served_position,
        last_served_lens = excluded.last_served_lens,
        last_served_ranker = excluded.last_served_ranker,
        wildcard_impressions = excluded.wildcard_impressions,
        wildcard_taps = excluded.wildcard_taps
    `;
  }

  async listUserListingStatesForUser(userId: string, limit: number): Promise<UserListingStateRow[]> {
    const rows = await this.sql<UserListingStateDbRow[]>`
      select * from user_listing_state where user_id = ${userId}
      order by last_seen_at desc limit ${limit}
    `;
    return rows.map(asUserListingState);
  }

  async insertWantBundle(bundle: WantBundle): Promise<void> {
    await this.sql`
      insert into want_bundles (id, user_id, title, goal_prompt, status, area_label, latitude, longitude, radius_km, strictness_tier, constraints_json, thread_id, created_at, updated_at)
      values (${bundle.id}, ${bundle.userId}, ${bundle.title}, ${bundle.goalPrompt}, ${bundle.status}, ${bundle.areaLabel ?? null},
        ${bundle.latitude ?? null}, ${bundle.longitude ?? null}, ${bundle.radiusKm}, ${bundle.strictnessTier},
        ${JSON.stringify(bundle.constraintsJson)}::jsonb, ${bundle.threadId ?? null}, ${bundle.createdAt}, ${bundle.updatedAt})
    `;
  }

  async findWantBundle(id: string): Promise<WantBundle | undefined> {
    const rows = await this.sql<WantBundleRow[]>`select * from want_bundles where id = ${id} limit 1`;
    return rows[0] ? asWantBundle(rows[0]) : undefined;
  }

  async listWantBundlesForUser(userId: string): Promise<WantBundle[]> {
    const rows = await this.sql<WantBundleRow[]>`
      select * from want_bundles where user_id = ${userId} and status != 'ARCHIVED' order by updated_at desc limit 50
    `;
    return rows.map(asWantBundle);
  }

  async updateWantBundle(id: string, patch: Partial<Omit<WantBundle, "id" | "userId" | "createdAt">>): Promise<void> {
    await this.sql`
      update want_bundles set
        title = coalesce(${patch.title ?? null}, title),
        status = coalesce(${patch.status ?? null}, status),
        area_label = coalesce(${patch.areaLabel ?? null}, area_label),
        latitude = coalesce(${patch.latitude ?? null}, latitude),
        longitude = coalesce(${patch.longitude ?? null}, longitude),
        radius_km = coalesce(${patch.radiusKm ?? null}, radius_km),
        strictness_tier = coalesce(${patch.strictnessTier ?? null}, strictness_tier),
        constraints_json = coalesce(${patch.constraintsJson ? JSON.stringify(patch.constraintsJson) : null}::jsonb, constraints_json),
        updated_at = coalesce(${patch.updatedAt ?? null}, updated_at)
      where id = ${id}
    `;
  }

  async listWantsForBundle(bundleId: string): Promise<Want[]> {
    const rows = await this.sql<WantRow[]>`
      select id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at
      from wants where bundle_id = ${bundleId} order by created_at asc limit 100
    `;
    return rows.map(asWant);
  }

  async listMatchesForBundle(bundleId: string, limit: number): Promise<MatchWithContext[]> {
    const rows = await this.sql<Array<MatchRow & { want_id: string }>>`
      select m.id, m.want_id, m.listing_id, m.status, m.score, m.worth_explanation, m.distance_meters, m.created_at, m.updated_at
      from matches m
      inner join wants w on w.id = m.want_id
      where w.bundle_id = ${bundleId}
      order by m.score desc, m.created_at desc
      limit ${Math.min(200, limit)}
    `;
    const output: MatchWithContext[] = [];
    for (const row of rows) {
      const preserveAsHistory = row.status === "PASSED" || row.status === "CLAIM_PENDING";
      const actionableStatus = row.status === "CANDIDATE" || row.status === "REVALIDATING" || row.status === "ALERTED";
      if (!preserveAsHistory && !actionableStatus) continue;
      const want = await this.findWant(row.want_id);
      const listingRows = preserveAsHistory
        ? await this.sql<ListingRow[]>`select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
            quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
            last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${row.listing_id} limit 1`
        : await this.sql<ListingRow[]>`select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
            quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
            last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
          where id = ${row.listing_id}
            and status = 'ACTIVE'
            and quantity_remaining > 0
            and (fresh_until is null or fresh_until > now())
            and takedown_requested_at is null
          limit 1`;
      if (want && listingRows[0]) output.push({ match: asMatch(row), want, listing: asListing(listingRows[0]) });
    }
    return output;
  }
}
