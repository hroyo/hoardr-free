import type { Claim, ExchangeTurn, ExchangeTurnPayload, Listing } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { ClaimContext, ContactThread, TransactionsRepository } from "@hoardr/core/domains/transactions/service";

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

type ThreadRow = {
  id: string;
  claim_id: string;
  listing_id: string;
  claimant_user_id: string;
  owner_user_id: string | null;
  status: ContactThread["status"];
  created_at: Date;
  updated_at: Date;
};

type MessageRow = {
  id: string;
  thread_id: string;
  claim_id: string;
  sender_actor_id: string;
  payload_json: ExchangeTurnPayload | string;
  created_at: Date;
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

function asThread(row: ThreadRow): ContactThread {
  return {
    id: row.id,
    claimId: row.claim_id,
    listingId: row.listing_id,
    claimantUserId: row.claimant_user_id,
    ...(row.owner_user_id ? { ownerUserId: row.owner_user_id } : {}),
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function asTurn(row: MessageRow): ExchangeTurn {
  const payload = typeof row.payload_json === "string" ? JSON.parse(row.payload_json) as ExchangeTurnPayload : row.payload_json;
  return {
    id: row.id,
    threadId: row.thread_id,
    claimId: row.claim_id,
    actorId: row.sender_actor_id,
    payload,
    createdAt: iso(row.created_at)
  } as ExchangeTurn;
}

export class SqlTransactionsRepository implements TransactionsRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async ensureThread(thread: ContactThread): Promise<ContactThread> {
    await this.sql`
      insert into contact_threads (id, claim_id, listing_id, claimant_user_id, owner_user_id, status, created_at, updated_at)
      values (${thread.id}, ${thread.claimId}, ${thread.listingId}, ${thread.claimantUserId}, ${thread.ownerUserId ?? null}, ${thread.status}, ${thread.createdAt}, ${thread.updatedAt})
      on conflict (claim_id) do nothing
    `;
    const existing = await this.findThreadByClaimId(thread.claimId);
    return existing ?? thread;
  }

  async findThreadByClaimId(claimId: string): Promise<ContactThread | undefined> {
    const rows = await this.sql<ThreadRow[]>`
      select id, claim_id, listing_id, claimant_user_id, owner_user_id, status, created_at, updated_at
      from contact_threads where claim_id = ${claimId} limit 1
    `;
    return rows[0] ? asThread(rows[0]) : undefined;
  }

  async findClaimContext(claimId: string): Promise<ClaimContext | undefined> {
    const claimRows = await this.sql<ClaimRow[]>`
      select id, listing_id, claimant_user_id, want_id, settlement_id, status, quantity, lease_expires_at, approved_at, created_at, updated_at
      from claims where id = ${claimId} limit 1
      for update
    `;
    const claimRow = claimRows[0];
    if (!claimRow) return undefined;
    const listingRows = await this.sql<ListingRow[]>`
      select id, cluster_id, source_id, owner_user_id, title, description, category, pricing_mode, ask_price_cents, quantity_total,
        quantity_remaining, status, neighborhood, latitude, longitude, image_keys, attributes_json, last_seen_at, fresh_until, verified_at, created_at, updated_at
      from listings where id = ${claimRow.listing_id} limit 1
    `;
    const listingRow = listingRows[0];
    if (!listingRow) return undefined;
    return { claim: asClaim(claimRow), listing: asListing(listingRow) };
  }

  async listParticipantClaims(userId: string, limit: number): Promise<Array<ClaimContext & { threadId?: string }>> {
    const rows = await this.sql<Array<{ claim_id: string }>>`
      select c.id as claim_id
      from claims c
      join listings l on l.id = c.listing_id
      where c.claimant_user_id = ${userId} or l.owner_user_id = ${userId}
      order by c.created_at desc
      limit ${limit}
    `;
    const output: Array<ClaimContext & { threadId?: string }> = [];
    for (const row of rows) {
      const context = await this.findClaimContext(row.claim_id);
      if (!context) continue;
      const thread = await this.findThreadByClaimId(row.claim_id);
      output.push({ ...context, ...(thread ? { threadId: thread.id } : {}) });
    }
    return output;
  }

  async insertTurn(turn: ExchangeTurn): Promise<void> {
    await this.sql`
      insert into contact_messages (id, thread_id, claim_id, sender_actor_type, sender_actor_id, kind, payload_json, created_at)
      values (${turn.id}, ${turn.threadId}, ${turn.claimId}, 'human', ${turn.actorId}, ${turn.payload.type}, ${JSON.stringify(turn.payload)}::jsonb, ${turn.createdAt})
    `;
  }

  async listTurns(threadId: string): Promise<ExchangeTurn[]> {
    const rows = await this.sql<MessageRow[]>`
      select id, thread_id, claim_id, sender_actor_id, payload_json, created_at
      from contact_messages
      where thread_id = ${threadId}
      order by created_at asc, id asc
      limit 200
    `;
    return rows.map(asTurn);
  }

  async updateClaimStatus(claimId: string, status: Claim["status"], updatedAt: string): Promise<void> {
    await this.sql`update claims set status = ${status}, updated_at = ${updatedAt} where id = ${claimId}`;
  }

  async updateThreadStatus(threadId: string, status: ContactThread["status"], updatedAt: string): Promise<void> {
    await this.sql`update contact_threads set status = ${status}, updated_at = ${updatedAt} where id = ${threadId}`;
  }
}
