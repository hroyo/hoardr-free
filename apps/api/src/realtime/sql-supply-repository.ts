import type { CatalogProjection, Claim, Listing } from "@hoardr/contracts";
import { HoardrDomainError } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { ListingPhoto, SupplyRepository } from "@hoardr/core/domains/supply/service";

type ListingRow = {
  id: string;
  cluster_id: string;
  source_id: string;
  external_key: string | null;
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


type ListingPhotoRow = {
  id: string;
  listing_id: string | null;
  owner_user_id: string | null;
  position: number;
  status: ListingPhoto["status"];
  width: number;
  height: number;
  thumbhash: string;
  dominant_hex: string;
  phash: string;
  dhash: string;
  variants_json: ListingPhoto["variants"] | string;
  source_hash: string;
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


function asListingPhoto(row: ListingPhotoRow): ListingPhoto {
  return {
    id: row.id,
    ...(row.listing_id ? { listingId: row.listing_id } : {}),
    ...(row.owner_user_id ? { ownerUserId: row.owner_user_id } : {}),
    position: row.position,
    status: row.status,
    width: row.width,
    height: row.height,
    thumbhash: row.thumbhash,
    dominantHex: row.dominant_hex,
    phash: row.phash,
    dhash: row.dhash,
    variants: typeof row.variants_json === "string" ? JSON.parse(row.variants_json) as ListingPhoto["variants"] : row.variants_json,
    sourceHash: row.source_hash,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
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
    return this.ensureSource({ id: "src_first_party", kind: "first_party", externalKey: "first_party" });
  }

  async ensureSource(input: { id: string; kind: string; externalKey?: string | undefined; url?: string | undefined }): Promise<string> {
    const rows = await this.sql<Array<{ id: string }>>`
      insert into sources (id, kind, external_key, url, enabled)
      values (${input.id}, ${input.kind}, ${input.externalKey ?? null}, ${input.url ?? null}, true)
      on conflict (id) do update
      set kind = excluded.kind,
          external_key = coalesce(excluded.external_key, sources.external_key),
          url = coalesce(excluded.url, sources.url),
          enabled = true
      returning id
    `;
    return rows[0]?.id ?? input.id;
  }

  async insertListingPhoto(photo: ListingPhoto): Promise<void> {
    await this.sql`
      insert into listing_photos (
        id, listing_id, owner_user_id, position, status, width, height, thumbhash, dominant_hex, phash, dhash,
        variants_json, source_hash, created_at, updated_at
      ) values (
        ${photo.id}, ${photo.listingId ?? null}, ${photo.ownerUserId ?? null}, ${photo.position}, ${photo.status}, ${photo.width}, ${photo.height},
        ${photo.thumbhash}, ${photo.dominantHex}, ${photo.phash}, ${photo.dhash}, ${JSON.stringify(photo.variants)}::jsonb,
        ${photo.sourceHash}, ${photo.createdAt}, ${photo.updatedAt}
      )
    `;
  }

  async findListingPhoto(id: string): Promise<ListingPhoto | undefined> {
    const rows = await this.sql<ListingPhotoRow[]>`
      select id, listing_id, owner_user_id, position, status, width, height, thumbhash, dominant_hex, phash, dhash,
        variants_json, source_hash, created_at, updated_at
      from listing_photos
      where id = ${id}
      limit 1
    `;
    return rows[0] ? asListingPhoto(rows[0]) : undefined;
  }

  async attachListingPhoto(input: { photoId: string; listingId: string; ownerUserId?: string | undefined; position: number }): Promise<ListingPhoto | undefined> {
    const rows = input.ownerUserId
      ? await this.sql<ListingPhotoRow[]>`
          update listing_photos
          set listing_id = ${input.listingId}, position = ${input.position}, updated_at = now()
          where id = ${input.photoId} and listing_id is null and owner_user_id = ${input.ownerUserId} and status = 'ready'
          returning id, listing_id, owner_user_id, position, status, width, height, thumbhash, dominant_hex, phash, dhash,
            variants_json, source_hash, created_at, updated_at
        `
      : await this.sql<ListingPhotoRow[]>`
          update listing_photos
          set listing_id = ${input.listingId}, position = ${input.position}, updated_at = now()
          where id = ${input.photoId} and listing_id is null and status = 'ready'
          returning id, listing_id, owner_user_id, position, status, width, height, thumbhash, dominant_hex, phash, dhash,
            variants_json, source_hash, created_at, updated_at
        `;
    return rows[0] ? asListingPhoto(rows[0]) : undefined;
  }

  async listPhotosForListings(listingIds: string[]): Promise<ListingPhoto[]> {
    if (listingIds.length === 0) return [];
    const rows = await this.sql<ListingPhotoRow[]>`
      select id, listing_id, owner_user_id, position, status, width, height, thumbhash, dominant_hex, phash, dhash,
        variants_json, source_hash, created_at, updated_at
      from listing_photos
      where listing_id = any(${listingIds})
      order by listing_id asc, position asc, created_at asc
    `;
    return rows.map(asListingPhoto);
  }

  async updateCatalogProjection(listingId: string, projection: CatalogProjection | undefined): Promise<void> {
    await this.sql`
      update listings
      set canonical_category = ${projection?.canonicalCategory ?? null},
        subcategory = ${projection?.subcategory ?? null},
        attrs = ${JSON.stringify(projection?.attrs ?? {})}::jsonb,
        catalog_projection = ${projection ? JSON.stringify(projection) : null}::jsonb,
        updated_at = now()
      where id = ${listingId}
    `;
  }

  async updateListingImageKeys(listingId: string, imageKeys: string[]): Promise<void> {
    await this.sql`
      update listings
      set image_keys = ${JSON.stringify(imageKeys)}::jsonb, updated_at = now()
      where id = ${listingId}
    `;
  }

  async insertRawCapture(input: {
    id: string;
    sourceId: string;
    externalKey?: string | undefined;
    objectKey?: string | undefined;
    payloadHash?: string | undefined;
    capturedAt?: string | undefined;
  }): Promise<void> {
    await this.sql`
      insert into raw_captures (id, source_id, external_key, object_key, payload_hash, captured_at)
      values (${input.id}, ${input.sourceId}, ${input.externalKey ?? null}, ${input.objectKey ?? null}, ${input.payloadHash ?? null}, ${input.capturedAt ?? new Date().toISOString()})
      on conflict (id) do nothing
    `;
  }

  async insertListingWithCluster(input: { listing: Listing; clusterId: string; sourceId: string; version: number }): Promise<void> {
    const listing = input.listing;
    await this.sql.begin(async (sql) => {
      await sql`
        insert into listing_clusters (id, canonical_listing_id, dedupe_keys_json)
        values (${input.clusterId}, ${listing.id}, ${JSON.stringify({
        exactSourceExternalKey: typeof listing.attributesJson.externalKey === "string" ? `${input.sourceId}:${listing.attributesJson.externalKey}` : undefined,
        firstParty: input.sourceId === "src_first_party"
      })}::jsonb)
      `;
      await sql`
        insert into listings (
          id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
        ) values (
          ${listing.id}, ${input.clusterId}, ${input.sourceId}, ${typeof listing.attributesJson.externalKey === "string" ? listing.attributesJson.externalKey : null}, ${listing.ownerUserId ?? null}, ${listing.title}, ${listing.description}, ${listing.category ?? null},
          ${listing.pricingMode}, ${listing.askPriceCents}, ${listing.quantityTotal}, ${listing.quantityRemaining}, ${listing.status}, ${listing.neighborhood ?? null},
          ${listing.latitude ?? null}, ${listing.longitude ?? null}, ${JSON.stringify(listing.imageKeys)}::jsonb, ${JSON.stringify(listing.attributesJson)}::jsonb,
          ${input.version}, ${listing.lastSeenAt}, ${listing.freshUntil}, ${listing.verifiedAt ?? null}, ${listing.createdAt}, ${listing.updatedAt}
        )
      `;
    });
  }

  async insertListingInExistingCluster(input: { listing: Listing; clusterId: string; sourceId: string; version: number }): Promise<void> {
    const listing = input.listing;
    await this.sql.begin(async (sql) => {
      // Lock the cluster row so concurrent Tier-2 attachments to the same canonical
      // cluster serialize with each other. The canonical listing and dedupe keys stay
      // owned by the original cluster creation path; this path only attaches the copy.
      const clusters = await sql<Array<{ id: string }>>`
        select id from listing_clusters where id = ${input.clusterId} for update
      `;
      if (!clusters[0]) {
        throw new HoardrDomainError("LISTING_GONE", "The dedupe cluster disappeared before the listing could be attached.");
      }
      await sql`
        insert into listings (
          id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
        ) values (
          ${listing.id}, ${input.clusterId}, ${input.sourceId}, ${typeof listing.attributesJson.externalKey === "string" ? listing.attributesJson.externalKey : null}, ${listing.ownerUserId ?? null}, ${listing.title}, ${listing.description}, ${listing.category ?? null},
          ${listing.pricingMode}, ${listing.askPriceCents}, ${listing.quantityTotal}, ${listing.quantityRemaining}, ${listing.status}, ${listing.neighborhood ?? null},
          ${listing.latitude ?? null}, ${listing.longitude ?? null}, ${JSON.stringify(listing.imageKeys)}::jsonb, ${JSON.stringify(listing.attributesJson)}::jsonb,
          ${input.version}, ${listing.lastSeenAt}, ${listing.freshUntil}, ${listing.verifiedAt ?? null}, ${listing.createdAt}, ${listing.updatedAt}
        )
      `;
      // A fresh post attaching to an existing cluster is the giver re-asserting
      // that the item is still available, so ACTIVE siblings inherit the new
      // observation's freshness window. STALE and terminal members are left
      // alone: a repost proves the item lives, not that an older post's URL is
      // still up — post-level liveness is the revalidation sweep's job.
      await sql`
        update listings
        set last_seen_at = greatest(last_seen_at, ${listing.lastSeenAt}::timestamptz),
            fresh_until = greatest(fresh_until, ${listing.freshUntil}::timestamptz),
            version = version + 1,
            updated_at = now()
        where cluster_id = ${input.clusterId}
          and id <> ${listing.id}
          and status = 'ACTIVE'
      `;
      await sql`
        update listing_clusters
        set updated_at = now()
        where id = ${input.clusterId}
      `;
    });
  }

  async findListing(id: string): Promise<(Listing & { version: number }) | undefined> {
    const rows = await this.sql<ListingRow[]>`
      select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${id} limit 1
    `;
    return rows[0] ? asListing(rows[0]) : undefined;
  }

  async findListingBySourceExternalKey(sourceId: string, externalKey: string): Promise<(Listing & { version: number }) | undefined> {
    const rows = await this.sql<ListingRow[]>`
      select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
      from listings
      where source_id = ${sourceId} and external_key = ${externalKey}
      limit 1
    `;
    return rows[0] ? asListing(rows[0]) : undefined;
  }

  async updateExternalListing(input: {
    listingId: string;
    title: string;
    description: string;
    category?: string | undefined;
    neighborhood?: string | undefined;
    latitude?: number | undefined;
    longitude?: number | undefined;
    attributesJson: Record<string, unknown>;
    lastSeenAt: string;
    freshUntil: string;
  }): Promise<(Listing & { version: number }) | undefined> {
    const rows = await this.sql<ListingRow[]>`
      update listings
      set title = ${input.title},
          description = ${input.description},
          category = ${input.category ?? null},
          neighborhood = ${input.neighborhood ?? null},
          latitude = ${input.latitude ?? null},
          longitude = ${input.longitude ?? null},
          attributes_json = ${JSON.stringify(input.attributesJson)}::jsonb,
          last_seen_at = ${input.lastSeenAt},
          fresh_until = ${input.freshUntil},
          version = version + 1,
          updated_at = now()
      where id = ${input.listingId}
        and status in ('INGESTED', 'ACTIVE', 'STALE')
      returning id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
    `;
    return rows[0] ? asListing(rows[0]) : undefined;
  }

  async searchListings(input: { query?: string; limit: number }): Promise<Listing[]> {
    const pattern = input.query ? `%${input.query}%` : undefined;
    const rows = pattern
      ? await this.sql<ListingRow[]>`
          select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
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
          select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings
          where status = 'ACTIVE' and fresh_until > now() and takedown_requested_at is null
          order by created_at desc
          limit ${input.limit}
        `;
    return rows.map((row) => asListing(row));
  }

  async updateListingStatus(listingId: string, status: Listing["status"], input: { verifiedAt?: string; takedownRequestedAt?: string } = {}): Promise<(Listing & { version: number }) | undefined> {
    const rows = await this.sql<ListingRow[]>`
      update listings
      set status = ${status},
          verified_at = coalesce(${input.verifiedAt ?? null}, verified_at),
          takedown_requested_at = coalesce(${input.takedownRequestedAt ?? null}, takedown_requested_at),
          version = version + 1,
          updated_at = now()
      where id = ${listingId}
      returning id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
    `;
    return rows[0] ? asListing(rows[0]) : undefined;
  }

  async claimListingAtomic(input: {
    claim: Claim;
    listingId: string;
    quantity: number;
    expectedListingVersion?: number;
  }): Promise<{ claim: Claim; listing: Listing & { version: number } }> {
    return this.sql.begin(async (sql) => {
      const rows = await sql<ListingRow[]>`
        select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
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
        returning id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
      `;
      return { claim: input.claim, listing: asListing(updated[0]!) };
    });
  }

  async findExpiredClaim(beforeIso: string): Promise<Claim | undefined> {
    const rows = await this.sql<ClaimRow[]>`
      select id, listing_id, claimant_user_id, want_id, settlement_id, status, quantity, lease_expires_at, approved_at, created_at, updated_at
      from claims
      where status in ('RESERVED', 'CONTACTING') and lease_expires_at is not null and lease_expires_at <= ${beforeIso}
      order by lease_expires_at asc
      limit 1
    `;
    return rows[0] ? asClaim(rows[0]) : undefined;
  }

  async releaseClaimAtomic(input: {
    claimId: string;
    actorUserId?: string;
    requireExpiredLease?: boolean;
    releasedAt: string;
  }): Promise<{ claim: Claim; listing: Listing & { version: number } }> {
    return this.sql.begin(async (sql) => {
      const claimRows = await sql<ClaimRow[]>`
        select id, listing_id, claimant_user_id, want_id, settlement_id, status, quantity, lease_expires_at, approved_at, created_at, updated_at
        from claims where id = ${input.claimId} for update
      `;
      const claimRow = claimRows[0];
      if (!claimRow) throw new HoardrDomainError("POLICY_BLOCKED", "Claim not found.");
      if (!["RESERVED", "CONTACTING"].includes(claimRow.status)) throw new HoardrDomainError("POLICY_BLOCKED", "This claim is already closed.");
      if (input.actorUserId && claimRow.claimant_user_id !== input.actorUserId) throw new HoardrDomainError("POLICY_BLOCKED", "Only the claimant can cancel this reservation.");
      if (input.requireExpiredLease && (!claimRow.lease_expires_at || claimRow.lease_expires_at.getTime() > Date.now())) {
        throw new HoardrDomainError("POLICY_BLOCKED", "This claim lease has not expired.");
      }
      const listingRows = await sql<ListingRow[]>`
        select id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at from listings where id = ${claimRow.listing_id} for update
      `;
      const listingRow = listingRows[0];
      if (!listingRow) throw new HoardrDomainError("LISTING_GONE", "The listing for this claim no longer exists.");
      await sql`update claims set status = 'RELEASED', updated_at = ${input.releasedAt} where id = ${input.claimId}`;
      const nextQuantity = Math.min(listingRow.quantity_total, listingRow.quantity_remaining + claimRow.quantity);
      const nextStatus = listingRow.status === "CLAIMED" && nextQuantity > 0 ? "ACTIVE" : listingRow.status;
      const updated = await sql<ListingRow[]>`
        update listings
        set quantity_remaining = ${nextQuantity}, status = ${nextStatus}, version = version + 1, updated_at = now()
        where id = ${claimRow.listing_id}
        returning id, cluster_id, source_id, external_key, owner_user_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json,
          version, last_seen_at, fresh_until, verified_at, created_at, updated_at
      `;
      return { claim: { ...asClaim(claimRow), status: "RELEASED", updatedAt: input.releasedAt } as Claim, listing: asListing(updated[0]!) };
    });
  }

}
