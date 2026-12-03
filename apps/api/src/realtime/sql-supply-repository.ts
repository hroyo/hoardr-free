import type { Claim, Listing } from "@hoardr/contracts";
import { HoardrDomainError } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { SupplyRepository } from "@hoardr/core/domains/supply/service";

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
  version: number;
  last_seen_at: Date;
  fresh_until: Date;
  verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

type ClaimRow = {
  id: string;
  listing_id: string;
  claimant_user_id: string;
  want_id: string | null;
  settlement_id: string | null;
  status: Claim["status"];
  quantity: number;
  lease_expires_at: Date | null;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function jsonArray(value: string[] | string): string[] {
  return typeof value === "string" ? JSON.parse(value) as string[] : value;
}

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function asListing(row: ListingRow): Listing & { version: number } {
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
    updatedAt: iso(row.updated_at),
    version: row.version
  } as Listing & { version: number };
}

function asClaim(row: ClaimRow): Claim {
  return {
    id: row.id,
    listingId: row.listing_id,
    claimantUserId: row.claimant_user_id,
    ...(row.want_id ? { wantId: row.want_id } : {}),
    ...(row.settlement_id ? { settlementId: row.settlement_id } : {}),
    status: row.status,
    quantity: row.quantity,
    ...(row.lease_expires_at ? { leaseExpiresAt: iso(row.lease_expires_at) } : {}),
    ...(row.approved_at ? { approvedAt: iso(row.approved_at) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as Claim;
}

export class SqlSupplyRepository implements SupplyRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async ensureFirstPartySource(): Promise<string> {
    const id = "src_first_party";
    await this.sql`
      insert into sources (id, kind, external_key, enabled)
      values (${id}, 'first_party', 'first_party', true)
      on conflict (id) do nothing
    `;
    return id;
  }

  async insertListingWithCluster(input: { listing: Listing; clusterId: string; sourceId: string; version: number }): Promise<void> {
    const listing = input.listing;
    await this.sql.begin(async (sql) => {
      await sql`
        insert into listing_clusters (id, canonical_listing_id, dedupe_keys_json)
        values (${input.clusterId}, ${listing.id}, ${JSON.stringify({ firstParty: true })}::jsonb)
      `;
      await sql`
        insert into listings (
          id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
        ) values (
          ${listing.id}, ${input.clusterId}, ${input.sourceId}, ${listing.ownerUserId ?? null}, ${listing.title}, ${listing.description}, ${listing.category ?? null},
          ${listing.pricingMode}, ${listing.askPriceCents}, ${listing.quantityTotal}, ${listing.quantityRemaining}, ${listing.status}, ${listing.neighborhood ?? null},
          ${listing.latitude ?? null}, ${listing.longitude ?? null}, ${JSON.stringify(listing.imageKeys)}::jsonb, ${JSON.stringify(listing.attributesJson)}::jsonb,
          ${input.version}, ${listing.lastSeenAt}, ${listing.freshUntil}, ${listing.verifiedAt ?? null}, ${listing.createdAt}, ${listing.updatedAt}
        )
      `;
    });
  }

  async findListing(id: string): Promise<(Listing & { version: number }) | undefined> {
    const rows = await this.sql<ListingRow[]>`
      select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${id} limit 1
    `;
    return rows[0] ? asListing(rows[0]) : undefined;
  }

  async searchListings(input: { query?: string; limit: number }): Promise<Listing[]> {
    const pattern = input.query ? `%${input.query}%` : undefined;
    const rows = pattern
      ? await this.sql<ListingRow[]>`
          select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
          where status = 'ACTIVE'
            and fresh_until > now()
            and takedown_requested_at is null
            and (title ilike ${pattern} or description ilike ${pattern} or coalesce(category, '') ilike ${pattern} or coalesce(neighborhood, '') ilike ${pattern})
          order by created_at desc
          limit ${input.limit}
        `
      : await this.sql<ListingRow[]>`
          select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
          where status = 'ACTIVE' and fresh_until > now() and takedown_requested_at is null
          order by created_at desc
          limit ${input.limit}
        `;
    return rows.map((row) => asListing(row));
  }

  async claimListingAtomic(input: {
    claim: Claim;
    listingId: string;
    quantity: number;
    expectedListingVersion?: number;
  }): Promise<{ claim: Claim; listing: Listing & { version: number } }> {
    return this.sql.begin(async (sql) => {
      const rows = await sql<ListingRow[]>`
        select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${input.listingId} for update
      `;
      const row = rows[0];
      if (!row) throw new HoardrDomainError("LISTING_GONE", "This listing is no longer available.");
      const listing = asListing(row);
      if (input.expectedListingVersion !== undefined && listing.version !== input.expectedListingVersion) {
        throw new HoardrDomainError("ALREADY_CLAIMED", "This listing changed before the claim could be reserved.");
      }
      if (listing.status !== "ACTIVE") throw new HoardrDomainError("ALREADY_CLAIMED", "This listing has already been claimed.");
      if (listing.quantityRemaining < input.quantity) throw new HoardrDomainError("ALREADY_CLAIMED", "The remaining quantity is no longer available.");
      const nextQuantity = listing.quantityRemaining - input.quantity;
      const nextStatus = nextQuantity === 0 ? "CLAIMED" : "ACTIVE";
      await sql`
        insert into claims (id, listing_id, claimant_user_id, status, quantity, lease_expires_at, approved_at, created_at, updated_at)
        values (${input.claim.id}, ${input.claim.listingId}, ${input.claim.claimantUserId}, ${input.claim.status}, ${input.claim.quantity},
          ${input.claim.leaseExpiresAt ?? null}, ${input.claim.approvedAt ?? null}, ${input.claim.createdAt}, ${input.claim.updatedAt})
      `;
      const updated = await sql<ListingRow[]>`
        update listings
        set quantity_remaining = ${nextQuantity}, status = ${nextStatus}, version = version + 1, updated_at = now()
        where id = ${input.listingId}
        returning id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
      `;
      return { claim: input.claim, listing: asListing(updated[0]!) };
    });
  }
}
