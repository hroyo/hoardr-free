import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { IngestListingInputSchema, type Listing } from "@hoardr/contracts";
import type { IngestExternalListingsResult } from "@hoardr/core";
import { supplyAutomationConfigFromEnv, ingestMaxPerHourForSource, type SupplyAutomationConfig } from "@hoardr/core/domains/supply/config.js";
import { evaluateIngestCircuit } from "@hoardr/core/domains/supply/circuit-breaker.js";
import { redactListingForPublic } from "@hoardr/core/domains/supply/pii.js";
import { fetchAndStoreExternalImages } from "@hoardr/core/domains/supply/external-images.js";
import { CRAIGSLIST_SFBAY_FREE_SOURCE_ID, CRAIGSLIST_SFBAY_FREE_URL, inferCraigslistCategory, parseCraigslistDetailHtml, parseCraigslistSearchHtml, selectCraigslistDetailFetches } from "@hoardr/core/domains/supply/craigslist-poll.js";
import type { ListingPhoto } from "@hoardr/core";
import { processListingImage } from "../realtime/image-processor.js";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;

const createFirstPartyListingSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(4_000).default(""),
  category: z.string().min(1).max(80).optional(),
  quantity: z.number().int().positive().max(100).default(1),
  neighborhood: z.string().min(1).max(120).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageKeys: z.array(z.string().min(1)).max(8).default([]),
  photoIds: z.array(z.string().min(1)).max(4).default([]),
  attributesJson: z.record(z.string(), z.unknown()).default({}),
  freshnessHours: z.number().positive().max(24 * 14).default(72)
});

const uploadPhotoSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]),
  dataBase64: z.string().min(16).max(12_000_000),
  position: z.number().int().min(0).max(7).default(0)
});

const ingestCandidateSchema = IngestListingInputSchema.extend({
  externalKey: z.string().min(1).max(240)
});

const ingestExternalListingsSchema = z.object({
  source: z.object({
    id: z.string().min(1).max(120),
    kind: z.enum(["first_party", "craigslist", "freecycle", "reddit", "agent_posted", "promoter_campaign", "other"]),
    externalKey: z.string().min(1).max(240).optional(),
    url: z.url().optional()
  }),
  freshnessHours: z.number().positive().max(24 * 14).optional(),
  listings: z.array(ingestCandidateSchema).min(1).max(50)
});

const takedownSchema = z.object({
  listingId: z.string().min(1).max(120),
  reason: z.string().max(1_000).optional()
});

const sweepSchema = z.object({
  limit: z.number().int().positive().max(500).optional()
}).optional();

type IngestExternalListingsBody = z.infer<typeof ingestExternalListingsSchema>;

function invalid(error: ZodError): Response {
  return Response.json({ type: "invalid_arguments", message: "Request body failed validation.", issues: error.issues }, { status: 400 });
}

async function parseBody<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    return schema.parse(await c.req.json());
  } catch (error) {
    if (error instanceof ZodError) return invalid(error);
    throw error;
  }
}

function hasScope(c: ApiContext, scope: string): boolean {
  const principal = c.get("principal");
  return principal.scopes.includes("*") || principal.scopes.includes(scope);
}

function forbidden(c: ApiContext, scope: string) {
  return c.json({ type: "untrusted_sender", message: `Missing required scope: ${scope}` }, 403);
}

function humanActorId(c: ApiContext): string | undefined {
  const principal = c.get("principal");
  return principal.actorType === "human" ? principal.actorId : undefined;
}


async function photoResponse(photo: ListingPhoto): Promise<Record<string, unknown>> {
  const variants: Record<string, unknown> = {};
  for (const [name, variant] of Object.entries(photo.variants)) {
    variants[name] = {
      ...variant,
      url: await getApiServices().storage.createSignedReadUrl(variant.key, 60 * 60 * 24 * 7)
    };
  }
  return {
    id: photo.id,
    listingId: photo.listingId,
    position: photo.position,
    width: photo.width,
    height: photo.height,
    aspectRatio: photo.width / photo.height,
    thumbhash: photo.thumbhash,
    dominantHex: photo.dominantHex,
    phash: photo.phash,
    dhash: photo.dhash,
    variants
  };
}

async function photosByListingId(listingIds: string[]): Promise<Map<string, Array<Record<string, unknown>>>> {
  const photos = await getApiServices().supply.listPhotosForListings(listingIds);
  const grouped = new Map<string, Array<Record<string, unknown>>>();
  for (const photo of photos) {
    if (!photo.listingId) continue;
    const list = grouped.get(photo.listingId) ?? [];
    list.push(await photoResponse(photo));
    grouped.set(photo.listingId, list);
  }
  return grouped;
}

function withPhotos<T extends { id: string }>(listing: T, grouped: Map<string, Array<Record<string, unknown>>>): T & { photos: Array<Record<string, unknown>> } {
  return { ...listing, photos: grouped.get(listing.id) ?? [] };
}

function automationConfig(): SupplyAutomationConfig {
  return supplyAutomationConfigFromEnv(process.env);
}

function internalWorkerOnly(c: ApiContext): Response | undefined {
  if (c.get("credentialKind") !== "internal_worker") {
    return c.json({ type: "untrusted_sender", message: "This operation requires the internal worker credential." }, 403);
  }
  return undefined;
}

function minuteIdempotency(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 16)}`;
}

async function guardIngestCircuit(c: ApiContext, input: IngestExternalListingsBody, config: SupplyAutomationConfig): Promise<Response | undefined> {
  const nowIso = new Date().toISOString();
  const maxPerHour = ingestMaxPerHourForSource(config, input.source.kind);
  const client = getApiServices().client;
  const decision = await client.sql.begin(async (sql) => {
    await sql`
      insert into sources (id, kind, external_key, url, enabled)
      values (${input.source.id}, ${input.source.kind}, ${input.source.externalKey ?? null}, ${input.source.url ?? null}, true)
      on conflict (id) do nothing
    `;
    const rows = await sql<Array<{
      ingest_window_started_at: Date | null;
      ingest_count_in_window: number;
      ingest_circuit_opened_at: Date | null;
    }>>`
      select ingest_window_started_at, ingest_count_in_window, ingest_circuit_opened_at
      from sources where id = ${input.source.id} for update
    `;
    const row = rows[0];
    const state = row
      ? {
          windowStartedAt: (row.ingest_window_started_at ?? new Date(nowIso)).toISOString(),
          ingestCount: row.ingest_count_in_window,
          open: row.ingest_circuit_opened_at !== null
        }
      : undefined;
    const next = evaluateIngestCircuit({ state, nowIso, batchSize: input.listings.length, maxIngestsPerHour: maxPerHour });
    if (next.action !== "reject_open") {
      await sql`
        update sources
        set ingest_window_started_at = ${next.state.windowStartedAt},
            ingest_count_in_window = ${next.state.ingestCount},
            ingest_circuit_opened_at = ${next.state.open ? nowIso : null}
        where id = ${input.source.id}
      `;
    }
    return next;
  });

  if (decision.action === "allow") return undefined;
  const reason = decision.reason;
  console.error(JSON.stringify({ level: "error", message: "supply ingest circuit open", sourceId: input.source.id, sourceKind: input.source.kind, reason, batchSize: input.listings.length, maxPerHour }));
  await getApiServices().runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "supply.ingestCircuitOpen",
    idempotencyKey: `supply-ingest-circuit-open-${input.source.id}`,
    commandInput: { sourceId: input.source.id, sourceKind: input.source.kind, batchSize: input.listings.length, maxPerHour, reason },
    eventType: "ops.ingest_circuit_opened",
    eventPayload: (response) => ({ ...response, occurredAt: new Date().toISOString() }),
    execute: async () => ({ sourceId: input.source.id, sourceKind: input.source.kind, batchSize: input.listings.length, maxPerHour, reason })
  });
  return c.json({ type: "rate_limited", code: "INGEST_CIRCUIT_OPEN", message: reason, sourceId: input.source.id }, 429);
}

async function prepareExternalListingImages(input: IngestExternalListingsBody, config: SupplyAutomationConfig) {
  const photosByExternalKey = new Map<string, ListingPhoto[]>();
  const pipelineErrors: Array<{ externalKey: string; url: string; reason: string }> = [];
  const prepared = await Promise.all(input.listings.map(async (candidate) => {
    const attributesJson = { ...(candidate.attributesJson ?? {}) } as Record<string, unknown>;
    const rawUrls = attributesJson.externalImageUrls;
    const imageUrls = Array.isArray(rawUrls) ? rawUrls.filter((url): url is string => typeof url === "string") : [];
    if (imageUrls.length === 0) return candidate;
    const result = await fetchAndStoreExternalImages({
      sourceKind: input.source.kind,
      sourceId: input.source.id,
      imageUrls,
      config,
      processImage: processListingImage,
      storage: getApiServices().storage
    });
    photosByExternalKey.set(candidate.externalKey, result.photos);
    for (const error of result.errors) pipelineErrors.push({ externalKey: candidate.externalKey, ...error });
    if (result.photos[0]) {
      attributesJson.imagePhash = result.photos[0].phash;
      attributesJson.imageDhash = result.photos[0].dhash;
    }
    attributesJson.externalImageIngestion = {
      attemptedCount: result.attemptedCount,
      storedCount: result.photos.length,
      skippedCount: result.skippedCount,
      errorCount: result.errors.length,
      errors: result.errors.slice(0, 4)
    };
    return { ...candidate, attributesJson };
  }));
  return { input: { ...input, listings: prepared }, photosByExternalKey, pipelineErrors };
}

async function runExternalIngestionCommand(c: ApiContext, input: IngestExternalListingsBody, idempotencyKey: string, prepared?: Awaited<ReturnType<typeof prepareExternalListingImages>>) {
  const principal = c.get("principal");
  const imageData = prepared ?? await prepareExternalListingImages(input, automationConfig());
  return getApiServices().runDomainCommand({
    callerScope: principal.actorId,
    commandName: "supply.ingestExternalListings",
    idempotencyKey,
    commandInput: imageData.input,
    eventType: "supply.external_listings_ingested",
    eventPayload: (response) => {
      const ingestion = (response as { ingestion: IngestExternalListingsResult }).ingestion;
      return {
        sourceId: ingestion.sourceId,
        insertedCount: ingestion.insertedCount,
        updatedCount: ingestion.updatedCount,
        skippedCount: ingestion.skippedCount,
        matchCount: (response as { matchCount: number }).matchCount,
        listingIds: ingestion.newListings.map((listing) => listing.id),
        imagePipelineErrorCount: imageData.pipelineErrors.length,
        occurredAt: new Date().toISOString()
      };
    },
    execute: async (tx) => {
      const ingestion = await tx.supply.ingestExternalListings(imageData.input);
      const imageAttachmentErrors: Array<{ listingId: string; reason: string }> = [];
      for (const listing of ingestion.newListings) {
        const externalKey = typeof listing.attributesJson.externalKey === "string" ? listing.attributesJson.externalKey : undefined;
        const photos = externalKey ? imageData.photosByExternalKey.get(externalKey) ?? [] : [];
        if (photos.length === 0) continue;
        try {
          for (const [position, photo] of photos.entries()) await tx.supply.insertListingPhoto({ ...photo, position });
          await tx.supply.attachListingPhotos({ photoIds: photos.map((photo) => photo.id), listingId: listing.id });
        } catch (error) {
          imageAttachmentErrors.push({ listingId: listing.id, reason: error instanceof Error ? error.message : String(error) });
        }
      }
      let matchCount = 0;
      const judgeResults = [];
      for (const listing of ingestion.newListings) {
        const judged = await tx.judge.judgeListing(listing);
        judgeResults.push({ listingId: listing.id, verdict: judged.verdict.verdict, confidence: judged.verdict.confidence });
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          continue;
        }
        const matches = await tx.demand.matchListingAgainstWants(listing);
        matchCount += matches.length;
      }
      return { ingestion, matchCount, judgeResults, imageAttachmentErrors, imagePipelineErrors: imageData.pipelineErrors };
    }
  });
}

async function expiredActiveListingIds(limit: number): Promise<string[]> {
  const rows = await getApiServices().client.sql<Array<{ id: string }>>`
    select id from listings
    where status = 'ACTIVE' and fresh_until <= now() and takedown_requested_at is null
    order by fresh_until asc
    limit ${limit}
  `;
  return rows.map((row) => row.id);
}

async function dueRevalidationListingIds(limit: number, intervalHours: number): Promise<string[]> {
  const cutoff = new Date(Date.now() - intervalHours * 60 * 60 * 1000).toISOString();
  const rows = await getApiServices().client.sql<Array<{ id: string }>>`
    select l.id
    from listings l inner join sources s on s.id = l.source_id
    where l.status in ('ACTIVE', 'STALE')
      and l.owner_user_id is null
      and s.kind <> 'first_party'
      and l.takedown_requested_at is null
      and coalesce(l.verified_at, l.last_seen_at) <= ${cutoff}
    order by coalesce(l.verified_at, l.last_seen_at) asc
    limit ${limit}
  `;
  return rows.map((row) => row.id);
}

function publicListing<T extends Pick<Listing, "description" | "ownerUserId" | "attributesJson">>(listing: T): T {
  return redactListingForPublic(listing);
}

function publiclyVisible(listing: Listing): boolean {
  return listing.status === "ACTIVE" && new Date(listing.freshUntil).getTime() > Date.now();
}

function numericLimit(c: ApiContext, fallback: number, max: number): number {
  const raw = c.req.query("limit");
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? Math.min(max, value) : fallback;
}

async function staleSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const config = automationConfig();
  const limit = numericLimit(c, config.staleSweepBatchLimit, 500);
  const listingIds = await expiredActiveListingIds(limit);
  const result = await getApiServices().runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "supply.sweepStaleListings",
    idempotencyKey: c.req.header("idempotency-key") ?? minuteIdempotency("stale-sweep"),
    commandInput: { listingIds, limit },
    eventType: "supply.stale_sweep_completed",
    eventPayload: (response) => ({ ...response, occurredAt: new Date().toISOString() }),
    execute: async (tx) => {
      const staleListingIds: string[] = [];
      for (const listingId of listingIds) {
        const updated = await tx.supply.markListingStaleIfExpired(listingId);
        if (updated) staleListingIds.push(listingId);
      }
      return { scannedCount: listingIds.length, staleCount: staleListingIds.length, staleListingIds };
    }
  });
  return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
}

async function revalidationSweepHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const config = automationConfig();
  const limit = numericLimit(c, config.revalidationBatchLimit, 100);
  const listingIds = await dueRevalidationListingIds(limit, config.revalidationIntervalHours);
  const result = await getApiServices().runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "supply.revalidateDueListings",
    idempotencyKey: c.req.header("idempotency-key") ?? minuteIdempotency("revalidation-sweep"),
    commandInput: { listingIds, limit, intervalHours: config.revalidationIntervalHours },
    eventType: "supply.revalidation_sweep_completed",
    eventPayload: (response) => ({ ...response, occurredAt: new Date().toISOString() }),
    execute: async (tx) => {
      const results: Array<{ listingId: string; status: string; verifiedAt?: string; freshUntil: string }> = [];
      for (const listingId of listingIds) {
        const listing = await tx.supply.revalidateListing(listingId);
        results.push({ listingId, status: listing.status, ...(listing.verifiedAt ? { verifiedAt: listing.verifiedAt } : {}), freshUntil: listing.freshUntil });
      }
      return {
        scannedCount: listingIds.length,
        liveCount: results.filter((entry) => entry.status === "ACTIVE").length,
        goneCount: results.filter((entry) => entry.status === "GONE").length,
        unchangedCount: results.filter((entry) => entry.status !== "ACTIVE" && entry.status !== "GONE").length,
        results
      };
    }
  });
  return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
}

export const supplyRoutes = new Hono<{ Variables: Variables }>()
  .get("/listings", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const query = c.req.query("query") ?? undefined;
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));
    const listings = await getApiServices().supply.searchListings({ ...(query ? { query } : {}), limit });
    const grouped = await photosByListingId(listings.map((listing) => listing.id));
    const withPhotoMetadata = listings.map((listing) => withPhotos(publicListing(listing), grouped));
    return c.json({ listings: withPhotoMetadata, count: withPhotoMetadata.length }, 200);
  })
  .get("/listings/:id", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const listing = await getApiServices().supply.getListing(c.req.param("id"));
    if (!listing || !publiclyVisible(listing)) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    const grouped = await photosByListingId([listing.id]);
    return c.json({ listing: withPhotos(publicListing(listing), grouped) }, 200);
  })
  .post("/commands/upload-photo", async (c) => {
    if (!hasScope(c, "supply:write")) return forbidden(c, "supply:write");
    const ownerUserId = humanActorId(c);
    if (!ownerUserId) return c.json({ type: "untrusted_sender", message: "Photo upload requires a human session." }, 403);
    const input = await parseBody(c, uploadPhotoSchema);
    if (input instanceof Response) return input;

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(Buffer.from(input.dataBase64, "base64"));
    } catch {
      return c.json({ type: "invalid_arguments", message: "Photo dataBase64 was not valid base64." }, 400);
    }

    let processed;
    try {
      processed = await processListingImage(bytes);
    } catch (error) {
      return c.json({ type: "invalid_arguments", message: error instanceof Error ? error.message : String(error) }, 400);
    }

    const photoId = `pho_${randomUUID()}`;
    const variants: ListingPhoto["variants"] = {};
    for (const variant of processed.variants) {
      const key = `photos/${ownerUserId}/${photoId}/${variant.variant}.webp`;
      await getApiServices().storage.putObject({
        key,
        body: variant.bytes,
        contentType: variant.contentType,
        metadata: {
          ownerUserId,
          photoId,
          variant: variant.variant,
          exifStripped: "true"
        }
      });
      variants[variant.variant] = {
        key,
        width: variant.width,
        height: variant.height,
        bytes: variant.bytes.byteLength,
        contentType: variant.contentType
      };
    }

    const now = new Date().toISOString();
    const photo: ListingPhoto = {
      id: photoId,
      ownerUserId,
      position: input.position,
      status: "ready",
      width: processed.width,
      height: processed.height,
      thumbhash: processed.thumbhash,
      dominantHex: processed.dominantHex,
      phash: processed.phash,
      dhash: processed.dhash,
      variants,
      sourceHash: createHash("sha256").update(bytes).digest("hex"),
      createdAt: now,
      updatedAt: now
    };

    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: ownerUserId,
      commandName: "supply.uploadPhoto",
      idempotencyKey,
      commandInput: { photoId, position: input.position, sourceHash: photo.sourceHash },
      eventType: "supply.photo_uploaded",
      eventPayload: () => ({
        photoId,
        ownerUserId,
        width: photo.width,
        height: photo.height,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => ({ photo: await tx.supply.insertListingPhoto(photo) })
    });
    const storedPhoto = (result.response as { photo: ListingPhoto }).photo;
    return c.json({ status: "completed", photo: await photoResponse(storedPhoto), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/ingest-external-listings", async (c) => {
    if (!hasScope(c, "supply:ingest")) return forbidden(c, "supply:ingest");
    const input = await parseBody(c, ingestExternalListingsSchema);
    if (input instanceof Response) return input;
    const config = automationConfig();
    const circuitResponse = await guardIngestCircuit(c, input, config);
    if (circuitResponse) return circuitResponse;
    const idempotencyKey = c.req.header("idempotency-key") ?? minuteIdempotency(`ingest-${input.source.id}`);
    const prepared = await prepareExternalListingImages(input, config);
    const result = await runExternalIngestionCommand(c, input, idempotencyKey, prepared);
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/commands/request-takedown", async (c) => {
    if (!hasScope(c, "supply:write")) return forbidden(c, "supply:write");
    const input = await parseBody(c, takedownSchema);
    if (input instanceof Response) return input;
    const principal = c.get("principal");
    const listing = await getApiServices().supply.getListing(input.listingId);
    if (!listing) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    const isInternalWorker = c.get("credentialKind") === "internal_worker";
    const isOwner = principal.actorType === "human" && listing.ownerUserId === principal.actorId;
    if (!isInternalWorker && !isOwner) {
      return c.json({ type: "untrusted_sender", message: "Only the listing owner or an internal worker can request takedown." }, 403);
    }
    const result = await getApiServices().runDomainCommand({
      callerScope: principal.actorId,
      commandName: "supply.requestTakedown",
      idempotencyKey: c.req.header("idempotency-key") ?? `takedown-${input.listingId}-${principal.actorId}`,
      commandInput: { ...input, requesterActorId: principal.actorId, internal: isInternalWorker },
      eventType: "supply.takedown_requested",
      eventPayload: () => ({
        listingId: input.listingId,
        requesterActorId: principal.actorId,
        requesterType: isInternalWorker ? "internal_worker" : "owner",
        ...(input.reason ? { reason: input.reason } : {}),
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => ({ listing: await tx.supply.requestTakedown(input.listingId) })
    });
    return c.json({ status: "completed", listing: (result.response as { listing: unknown }).listing, verifiedAt: new Date().toISOString() }, 200);
  })
  .post("/internal/stale-sweep", staleSweepHandler)
  .get("/internal/stale-sweep", staleSweepHandler)
  .post("/internal/revalidation-sweep", revalidationSweepHandler)
  .get("/internal/revalidation-sweep", revalidationSweepHandler)
  .post("/commands/create-first-party-listing", async (c) => {
    if (!hasScope(c, "supply:write")) return forbidden(c, "supply:write");
    const ownerUserId = humanActorId(c);
    if (!ownerUserId) return c.json({ type: "untrusted_sender", message: "First-party listing creation requires a human session." }, 403);
    const input = await parseBody(c, createFirstPartyListingSchema);
    if (input instanceof Response) return input;
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: ownerUserId,
      commandName: "supply.createFirstPartyListing",
      idempotencyKey,
      commandInput: input,
      eventType: "supply.listing_created",
      eventPayload: (response) => ({
        listingId: (response.listing as { id: string }).id,
        ownerUserId,
        matchCount: response.matchCount,
        judgeVerdict: (response.judgeVerdict as { verdict?: string } | undefined)?.verdict,
        occurredAt: new Date().toISOString()
      }),
      execute: async (tx) => {
        const created = await tx.supply.createFirstPartyListing(ownerUserId, input);
        const photos = input.photoIds.length > 0
          ? await tx.supply.attachListingPhotos({ photoIds: input.photoIds, listingId: created.id, ownerUserId })
          : [];
        const listing = (await tx.supply.getListing(created.id)) ?? created;
        const judged = await tx.judge.judgeListing(listing);
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          return { listing, photos, matchCount: 0, judgeVerdict: judged.verdict };
        }
        const matches = await tx.demand.matchListingAgainstWants(listing);
        return { listing, photos, matchCount: matches.length, judgeVerdict: judged.verdict };
      }
    });
    return c.json({ status: "completed", ...(result.response as { listing: unknown }), verifiedAt: new Date().toISOString() }, 200);
  });
