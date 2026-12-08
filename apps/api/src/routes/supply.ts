import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { IngestListingInputSchema, type Listing } from "@hoardr/contracts";
import {
  CRAIGSLIST_SFBAY_FREE_SOURCE_ID,
  CRAIGSLIST_SFBAY_FREE_URL,
  catalogProjectionFromVerdict,
  detectSourceGoneReason,
  evaluateIngestCircuit,
  fetchAndStoreExternalImages,
  inferCraigslistCategory,
  ingestMaxPerHourForSource,
  parseCraigslistDetailHtml,
  parseCraigslistSearchHtml,
  redactListingForPublic,
  selectCraigslistDetailFetches,
  supplyAutomationConfigFromEnv,
  type IngestExternalListingsResult,
  type SupplyAutomationConfig
} from "@hoardr/core";
import type { ListingPhoto } from "@hoardr/core";
import { processListingImage } from "../realtime/image-processor.js";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";
import { latestVerdictsForListings } from "../realtime/agent-reads.js";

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
    if (name === "model") continue;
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

function timestampIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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
      ingest_window_started_at: Date | string | null;
      ingest_count_in_window: number;
      ingest_circuit_opened_at: Date | null;
    }>>`
      select ingest_window_started_at, ingest_count_in_window, ingest_circuit_opened_at
      from sources where id = ${input.source.id} for update
    `;
    const row = rows[0];
    const state = row
      ? {
        windowStartedAt: timestampIso(row.ingest_window_started_at ?? nowIso),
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
    idempotencyKey: `supply-ingest-circuit-open-${input.source.id}-${decision.state.windowStartedAt}`,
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
        await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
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
      and coalesce(l.verified_at, l.created_at) <= ${cutoff}
    order by coalesce(l.verified_at, l.created_at) asc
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

type CraigslistExistingRow = {
  id: string;
  external_key: string;
  title: string;
  description: string;
  category: string | null;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  attributes_json: Record<string, unknown> | string;
};

type CraigslistPollCandidate = IngestExternalListingsBody["listings"][number];

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

async function fetchCraigslistText(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "user-agent": "HoardrSupplyCron/1.0", accept: "text/html,application/xhtml+xml" }
    });
    if (!response.ok) throw new Error(`Craigslist fetch returned ${response.status} for ${url}`);
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function existingCraigslistRows(keys: string[]): Promise<Map<string, CraigslistExistingRow & { attributes: Record<string, unknown> }>> {
  const indexed = new Map<string, CraigslistExistingRow & { attributes: Record<string, unknown> }>();
  if (keys.length === 0) return indexed;
  const rows = await getApiServices().client.sql<CraigslistExistingRow[]>`
    select id, external_key, title, description, category, neighborhood, latitude, longitude, attributes_json
    from listings
    where source_id = ${CRAIGSLIST_SFBAY_FREE_SOURCE_ID}
      and (
        external_key = any(${keys})
        or attributes_json->>'sourceToken' = any(${keys})
        or attributes_json->>'craigslistPostId' = any(${keys})
      )
  `;
  for (const row of rows) {
    const attributes = jsonObject(row.attributes_json);
    const indexedRow = { ...row, attributes };
    if (row.external_key) indexed.set(row.external_key, indexedRow);
    if (typeof attributes.sourceToken === "string") indexed.set(attributes.sourceToken, indexedRow);
    if (typeof attributes.craigslistPostId === "string") indexed.set(attributes.craigslistPostId, indexedRow);
  }
  return indexed;
}

async function craigslistIngestPollHandler(c: ApiContext): Promise<Response> {
  const denied = internalWorkerOnly(c);
  if (denied) return denied;
  const config = automationConfig();
  const maxListings = numericLimit(c, config.craigslistPollBatchLimit, 50);
  const now = new Date();
  const nowIso = now.toISOString();
  const searchHtml = await fetchCraigslistText(CRAIGSLIST_SFBAY_FREE_URL);
  const searchHash = sha256(searchHtml);
  const prefix = `raw/craigslist/sfbay-free/${nowIso.slice(0, 10)}`;
  const searchObjectKey = `${prefix}/${searchHash}-search.html`;
  await getApiServices().storage.putObject({
    key: searchObjectKey,
    body: searchHtml,
    contentType: "text/html; charset=utf-8",
    metadata: { source: "craigslist", surface: "sfbay-free", kind: "search" }
  });

  const summaries = parseCraigslistSearchHtml(searchHtml).slice(0, maxListings);
  if (summaries.length === 0) {
    console.error(JSON.stringify({ level: "error", message: "Craigslist poll parsed zero listings; refusing ingestion", searchObjectKey, searchHash }));
    return c.json({ type: "source_parse_failure", code: "CRAWL_PARSE_EMPTY", message: "Craigslist search page parsed zero listings; ingestion refused closed." }, 502);
  }

  const existing = await existingCraigslistRows(summaries.map((summary) => summary.externalKey));
  const entries = [...new Map(existing).values()].map((row) => ({
    externalKey: row.external_key,
    ...(typeof row.attributes.sourceToken === "string" ? { sourceToken: row.attributes.sourceToken } : {}),
    ...(typeof row.attributes.searchSummaryHash === "string" ? { summaryHash: row.attributes.searchSummaryHash } : {})
  }));
  const diff = selectCraigslistDetailFetches(summaries, entries);
  const fetchKeys = new Set(diff.fetchDetails.map((summary) => summary.externalKey));
  const candidates: CraigslistPollCandidate[] = [];
  const tombstoned: Array<{ listingId: string; reason: string }> = [];
  let detailFetchFailureCount = 0;

  for (const [index, summary] of summaries.entries()) {
    const existingRow = existing.get(summary.externalKey);
    const summaryHash = diff.summaryHashes.get(summary.externalKey)!;
    let detail: ReturnType<typeof parseCraigslistDetailHtml> = { imageUrls: [] };
    let detailObjectKey: string | undefined;
    let detailHash: string | undefined;
    if (fetchKeys.has(summary.externalKey)) {
      try {
        if (index > 0) await delay(125);
        const detailHtml = await fetchCraigslistText(summary.url);
        detailHash = sha256(detailHtml);
        detailObjectKey = `${prefix}/${detailHash}-detail-${summary.externalKey}.html`;
        await getApiServices().storage.putObject({
          key: detailObjectKey,
          body: detailHtml,
          contentType: "text/html; charset=utf-8",
          metadata: { source: "craigslist", surface: "sfbay-free", kind: "detail", externalkey: summary.externalKey }
        });
        const goneReason = detectSourceGoneReason(detailHtml);
        if (goneReason) {
          console.warn(JSON.stringify({ level: "warn", message: "Craigslist detail page is a tombstone; skipping ingest", url: summary.url, externalKey: summary.externalKey, reason: goneReason }));
          if (existingRow) tombstoned.push({ listingId: existingRow.id, reason: goneReason });
          continue;
        }
        detail = parseCraigslistDetailHtml(detailHtml);
      } catch (error) {
        detailFetchFailureCount += 1;
        console.warn(JSON.stringify({ level: "warn", message: "Craigslist detail fetch failed during poll", url: summary.url, error: error instanceof Error ? error.message : String(error) }));
      }
    }

    const externalKey = existingRow?.external_key ?? detail.postId ?? summary.externalKey;
    const description = detail.description ?? existingRow?.description ?? "";
    const category = inferCraigslistCategory(summary.title, description) ?? existingRow?.category ?? undefined;
    const existingImageUrls = existingRow && Array.isArray(existingRow.attributes.externalImageUrls)
      ? existingRow.attributes.externalImageUrls.filter((url): url is string => typeof url === "string")
      : [];
    const imageUrls = detail.imageUrls.length > 0 ? detail.imageUrls : existingImageUrls;
    const detailWasRefetched = fetchKeys.has(summary.externalKey);
    candidates.push({
      idempotencyKey: `craigslist-poll-${externalKey}`.slice(0, 240) as CraigslistPollCandidate["idempotencyKey"],
      sourceId: CRAIGSLIST_SFBAY_FREE_SOURCE_ID,
      externalKey,
      url: summary.url as CraigslistPollCandidate["url"],
      title: summary.title.slice(0, 160),
      description,
      ...(category ? { category } : {}),
      pricingMode: "free",
      askPriceCents: 0,
      quantity: 1,
      ...(summary.location ? { neighborhood: summary.location.slice(0, 120) } : existingRow?.neighborhood ? { neighborhood: existingRow.neighborhood } : {}),
      ...(detail.latitude !== undefined ? { latitude: detail.latitude } : existingRow?.latitude !== null && existingRow?.latitude !== undefined ? { latitude: existingRow.latitude } : {}),
      ...(detail.longitude !== undefined ? { longitude: detail.longitude } : existingRow?.longitude !== null && existingRow?.longitude !== undefined ? { longitude: existingRow.longitude } : {}),
      imageKeys: [],
      attributesJson: {
        sourceName: "Craigslist SF Bay free",
        sourcePostedAt: detail.postedAt ?? (typeof existingRow?.attributes.sourcePostedAt === "string" ? existingRow.attributes.sourcePostedAt : nowIso),
        sourceToken: summary.externalKey,
        searchSummaryHash: summaryHash,
        ...(detail.postId ? { craigslistPostId: detail.postId } : {}),
        ...(detail.mapAddress ? { mapAddress: detail.mapAddress } : {}),
        ...(imageUrls.length > 0 && detailWasRefetched ? { externalImageUrls: imageUrls } : {}),
        // Page-declared photo count (imgList length) — uncapped, unlike
        // externalImageUrls. Carried forward on unchanged summaries like phash.
        ...(detail.photoCount !== undefined
          ? { sourcePhotoCount: detail.photoCount }
          : typeof existingRow?.attributes.sourcePhotoCount === "number" ? { sourcePhotoCount: existingRow.attributes.sourcePhotoCount } : {}),
        ...(typeof existingRow?.attributes.imagePhash === "string" ? { imagePhash: existingRow.attributes.imagePhash } : {}),
        ...(typeof existingRow?.attributes.imageDhash === "string" ? { imageDhash: existingRow.attributes.imageDhash } : {}),
        searchCaptureObjectKey: searchObjectKey,
        searchCapturePayloadHash: searchHash,
        rawCaptureObjectKey: detailObjectKey ?? (typeof existingRow?.attributes.rawCaptureObjectKey === "string" ? existingRow.attributes.rawCaptureObjectKey : searchObjectKey),
        rawCapturePayloadHash: detailHash ?? (typeof existingRow?.attributes.rawCapturePayloadHash === "string" ? existingRow.attributes.rawCapturePayloadHash : searchHash),
        rawCaptureCapturedAt: detailObjectKey ? nowIso : (typeof existingRow?.attributes.rawCaptureCapturedAt === "string" ? existingRow.attributes.rawCaptureCapturedAt : nowIso),
        pollDiff: detailWasRefetched ? "detail_refetched" : "summary_unchanged"
      },
      observedAt: nowIso
    });
  }

  const input: IngestExternalListingsBody = {
    source: { id: CRAIGSLIST_SFBAY_FREE_SOURCE_ID, kind: "craigslist", externalKey: "sfbay-free", url: CRAIGSLIST_SFBAY_FREE_URL },
    listings: candidates
  };
  const circuitResponse = await guardIngestCircuit(c, input, config);
  if (circuitResponse) return circuitResponse;
  const idempotencyKey = c.req.header("idempotency-key") ?? `craigslist-poll-${searchHash}-${nowIso.slice(0, 16)}`;
  const result = await runExternalIngestionCommand(c, input, idempotencyKey);
  let tombstonedCount = 0;
  if (tombstoned.length > 0) {
    const tombstoneResult = await getApiServices().runDomainCommand({
      callerScope: c.get("principal").actorId,
      commandName: "supply.markSourceTombstoned",
      idempotencyKey: `${idempotencyKey}-tombstoned-${tombstoned.length}`,
      commandInput: { tombstoned },
      eventType: "supply.source_tombstoned",
      eventPayload: (response) => ({ ...response, occurredAt: new Date().toISOString() }),
      execute: async (tx) => {
        const markedGoneIds: string[] = [];
        for (const entry of tombstoned) {
          const listing = await tx.supply.getListing(entry.listingId);
          if (!listing || !["INGESTED", "JUDGING", "ACTIVE", "STALE"].includes(listing.status)) continue;
          await tx.supply.setListingStatus(entry.listingId, "GONE", { verifiedAt: nowIso });
          markedGoneIds.push(entry.listingId);
        }
        return { markedGoneIds };
      }
    });
    tombstonedCount = ((tombstoneResult.response as { markedGoneIds?: string[] }).markedGoneIds ?? []).length;
  }
  return c.json({
    status: "completed",
    poll: {
      searchedCount: summaries.length,
      detailFetchCount: diff.fetchDetails.length,
      unchangedSummaryCount: diff.unchanged.length,
      detailFetchFailureCount,
      tombstonedCount,
      searchCaptureObjectKey: searchObjectKey,
      searchCapturePayloadHash: searchHash
    },
    ...(result.response as Record<string, unknown>),
    verifiedAt: new Date().toISOString()
  }, 200);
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
  .get("/public/listings/:id", async (c) => {
    // Deliberately unauthenticated: the public read shape behind agent-handed URLs.
    // Curated fields only — never owner identity, precise coordinates, or raw attributes.
    const listing = await getApiServices().supply.getListing(c.req.param("id"));
    if (!listing || !publiclyVisible(listing)) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    const redacted = publicListing(listing);
    const grouped = await photosByListingId([listing.id]);
    const withPhotoMetadata = withPhotos(redacted, grouped);
    const verdicts = await latestVerdictsForListings(getApiServices().client, [listing.id]);
    const verdict = verdicts.get(listing.id);
    const attributes = listing.attributesJson as Record<string, unknown>;
    const sourceKind = typeof attributes.sourceKind === "string" ? attributes.sourceKind : undefined;
    const external = sourceKind && sourceKind !== "first_party"
      ? {
        sourceKind,
        sourceName: typeof attributes.sourceName === "string" ? attributes.sourceName : sourceKind,
        ...(typeof attributes.sourceUrl === "string" ? { sourceUrl: attributes.sourceUrl } : {}),
        verification: typeof attributes.verification === "string" ? attributes.verification : "unverified_external"
      }
      : undefined;
    return c.json({
      listing: {
        id: listing.id,
        title: redacted.title,
        description: redacted.description,
        category: listing.category ?? undefined,
        neighborhood: listing.neighborhood ?? undefined,
        status: listing.status,
        pricingMode: listing.pricingMode,
        quantityTotal: listing.quantityTotal,
        quantityRemaining: listing.quantityRemaining,
        photos: withPhotoMetadata.photos,
        ...(verdict ? {
          verdict: {
            verdict: verdict.verdict,
            worthExplanation: verdict.worthExplanation,
            conditionGrade: verdict.conditionGrade,
            fairValueLowCents: verdict.fairValueLowCents,
            fairValueHighCents: verdict.fairValueHighCents
          }
        } : {}),
        ...(external ? { external } : {})
      }
    }, 200);
  })
  .get("/public/photo-sample", async (c) => {
    // Deliberately unauthenticated: decorative listing thumbnails for the guest
    // sign-in pile. Same public read surface as /public/listings/:id — keys come
    // back as 7-day signed URLs, no listing fields are exposed.
    const limit = numericLimit(c, 24, 48);
    const listings = await getApiServices().supply.searchListings({ limit: 80 });
    const visible = listings.filter(publiclyVisible);
    const photos = await getApiServices().supply.listPhotosForListings(visible.map((listing) => listing.id));
    const firstByListing = new Map<string, ListingPhoto>();
    for (const photo of photos) {
      if (!photo.listingId || photo.status !== "ready") continue;
      const existing = firstByListing.get(photo.listingId);
      if (!existing || photo.position < existing.position) firstByListing.set(photo.listingId, photo);
    }
    const sampled = [...firstByListing.values()];
    for (let i = sampled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const swap = sampled[i]!;
      sampled[i] = sampled[j]!;
      sampled[j] = swap;
    }
    const categoryByListing = new Map(visible.map((listing) => [String(listing.id), listing.category ?? undefined]));
    // Canonical taxonomy is the affinity vocabulary the taste profile binds
    // to; legacy free-form category rides along as fallback only.
    const sampledListings = sampled.slice(0, limit);
    const projectionRows = await getApiServices().client.sql<Array<{ id: string; canonical: string | null; subcategory: string | null }>>`
      select id, catalog_projection->>'canonicalCategory' as canonical, catalog_projection->>'subcategory' as subcategory
      from listings where id = any(${sampledListings.map((photo) => String(photo.listingId))})
    `;
    const canonicalByListing = new Map(projectionRows.map((row) => [row.id, row]));
    const storage = getApiServices().storage;
    const items = await Promise.all(sampledListings.map(async (photo) => {
      const variant = photo.variants.thumb ?? photo.variants.card ?? photo.variants.full;
      if (!variant) return undefined;
      const url = await storage.createSignedReadUrl(variant.key, 60 * 60 * 24 * 7);
      const listingId = photo.listingId ? String(photo.listingId) : undefined;
      const projection = listingId ? canonicalByListing.get(listingId) : undefined;
      const category = listingId ? categoryByListing.get(listingId) : undefined;
      return {
        url,
        ...(listingId ? { listingId } : {}),
        ...(projection?.canonical ? { canonicalCategory: projection.canonical } : {}),
        ...(projection?.subcategory ? { subcategory: projection.subcategory } : {}),
        ...(category ? { category } : {})
      };
    }));
    const resolved = items.filter((item): item is { url: string; listingId?: string; canonicalCategory?: string; subcategory?: string; category?: string } => Boolean(item));
    c.header("Cache-Control", "public, max-age=300");
    return c.json({ items: resolved, urls: resolved.map((item) => item.url) }, 200);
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
      const ext = variant.contentType === "image/jpeg" ? "jpg" : "webp";
      const key = `photos/${ownerUserId}/${photoId}/${variant.variant}.${ext}`;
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
  .post("/internal/ingest-poll", craigslistIngestPollHandler)
  .get("/internal/ingest-poll", craigslistIngestPollHandler)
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
        await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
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
