import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { DraftFromPhotosInputSchema, IngestListingInputSchema, type Listing } from "@hoardr/contracts";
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
  browseLocalInventory,
  buildListingState,
  deterministicTypedAnswers,
  evaluatePreFilterGates,
  listingStateForPrompt,
  parseJudgePolicyConfigJson,
  sqlExecutorFromRepository,
  JevJudgeModelPort,
  ReasonerJudgeModelPort,
  buildFlagSnapshot,
  LISTING_FLAG_REASONS,
  generateListingCopy,
  type IngestExternalListingsResult,
  rankFeed,
  composeShelves,
  type FeedCandidate,
  type FeedListingState,
  type FeedProfileSlice,
  type RankedRow,
  type JudgePolicyConfig,
  type PrecomputedTier1,
  type SupplyAutomationConfig
} from "@hoardr/core";
import type { ListingPhoto } from "@hoardr/core";
import { SqlSupplyRepository } from "../realtime/sql-supply-repository.js";
import { SqlDemandRepository } from "../realtime/sql-demand-repository.js";
import { processListingImage } from "../realtime/image-processor.js";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices, modelImagesProviderFor } from "../realtime/composition.js";
import { SqlJudgeRepository } from "../realtime/sql-judge-repository.js";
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
  /** Server-side draft handoff — when present, the first-party judge lane
   * seeds extraction from the draft-time battery instead of re-paying for
   * pixels, and the human's edits are captured as calibration corrections. */
  draftId: z.string().min(1).optional(),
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

const flagListingSchema = z.object({
  reason: z.enum(LISTING_FLAG_REASONS as unknown as [string, ...string[]]),
  note: z.string().max(2000).optional()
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

/** Tier-1.5 desire profiles for feed hydration — one batched query, keyed by
 * listing id. Listings the sweep hasn't scored yet (or curb-alert mystery
 * piles, which are deliberately excluded) simply have no entry. */
async function desireProfilesForListings(listingIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (listingIds.length === 0) return result;
  const rows = await getApiServices().client.sql<Array<{ id: string; desire_profile: Record<string, unknown> | string | null }>>`
    select id, desire_profile from listings
    where id = any(${listingIds}) and desire_profile is not null
  `;
  for (const row of rows) {
    const profile = typeof row.desire_profile === "string"
      ? JSON.parse(row.desire_profile) as Record<string, unknown>
      : row.desire_profile;
    if (profile) result.set(row.id, profile);
  }
  return result;
}

/** Full GIN attrs for feed hydration — one batched query keyed by listing id.
 * Powers the `lacks` chip (attrs.requires), the strictness dial's countable
 * surface, and for_you ranking inputs (plan 21 Slice 3). */
async function attrsForListings(listingIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (listingIds.length === 0) return result;
  const rows = await getApiServices().client.sql<Array<{ id: string; attrs: Record<string, unknown> | null }>>`
    select id, attrs from listings
    where id = any(${listingIds}) and attrs is not null
  `;
  for (const row of rows) {
    if (row.attrs && typeof row.attrs === "object") result.set(row.id, row.attrs);
  }
  return result;
}

/** Verified requirement tags — derived from the attrs map (requires
 * sub-object the sweep route writes post-Jev-verification). */
async function requiresForListings(listingIds: string[]): Promise<Map<string, Record<string, number>>> {
  const attrs = await attrsForListings(listingIds);
  const result = new Map<string, Record<string, number>>();
  for (const [id, map] of attrs) {
    const requires = map["requires"] as Record<string, number> | undefined;
    if (requires && typeof requires === "object") result.set(id, requires);
  }
  return result;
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

/** Bounded fan-out for the battery phase — the cookbooks' tested pattern:
 * model calls parallelize, the pool doesn't melt. */
const INGEST_BATTERY_CONCURRENCY = 4;

async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (; ;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Tier-1 batteries for a freshly ingested batch — run OUTSIDE the write
 * transaction (the serialized decide() calls were holding a pooled
 * connection for ~a minute). Same logic the judge applies inside: tier-0
 * pre-filter decides whether the call is worth spending, model images ride
 * the slice, a failed battery hands the write tx an honest degraded marker
 * (the rescue sweep's gateway_recovery path picks it back up).
 */
async function precomputeIngestBatteries(listings: Listing[]): Promise<Map<string, PrecomputedTier1>> {
  const services = getApiServices();
  const precomputed = new Map<string, PrecomputedTier1>();
  if (listings.length === 0) return precomputed;

  // Resolve the promoted config once for the worth-calling pre-check. When it
  // can't resolve, skip precompute — judgeListing fails closed on its own.
  const policies = await services.judge.listPolicies("judge");
  const promoted = policies.filter((policy) => policy.status === "PROMOTED");
  if (promoted.length !== 1) return precomputed;
  const parsedConfig = parseJudgePolicyConfigJson(promoted[0]!.configJson);
  if ("error" in parsedConfig) return precomputed;
  const config: JudgePolicyConfig = parsedConfig.config;

  // Daily cost breaker, checked once for the batch — listings that skip
  // precompute here hit the same breaker inside judgeListing and record
  // skipped_cost_breaker honestly.
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const spent = await new SqlJudgeRepository(services.client).modelCostMicrosSince(dayStart.toISOString());
  if (spent >= config.maxModelCostMicrosPerDay) return precomputed;

  const port = new JevJudgeModelPort();
  const imagesFor = modelImagesProviderFor(new SqlSupplyRepository(services.client), services.storage);
  const results = await mapBounded(listings, INGEST_BATTERY_CONCURRENCY, async (listing): Promise<[string, PrecomputedTier1 | undefined]> => {
    try {
      const tier0 = deterministicTypedAnswers(listing);
      if (evaluatePreFilterGates(tier0, config).outcome !== "pass") return [listing.id, undefined];
      const modelImages = await imagesFor(listing).catch(() => undefined);
      const result = await port.runTier1Battery({
        listingId: listing.id,
        title: listing.title,
        description: listing.description,
        category: listing.category,
        neighborhood: listing.neighborhood,
        pricingMode: listing.pricingMode,
        askPriceCents: listing.askPriceCents,
        hasPhotoEvidence: tier0.hasPhotoEvidence,
        photoCount: listing.imageKeys.length,
        ...(modelImages?.length ? { modelImages } : {}),
        listingState: listingStateForPrompt(buildListingState(listing, tier0))
      });
      return [listing.id, {
        status: "completed",
        answers: result.answers,
        usage: result.usage,
        ...(result.raw ? { raw: result.raw } : {})
      }];
    } catch (error) {
      return [listing.id, { status: "degraded", error: (error instanceof Error ? error.message : String(error)).slice(0, 300) }];
    }
  });
  for (const [listingId, entry] of results) {
    if (entry) precomputed.set(listingId, entry);
  }
  return precomputed;
}

async function runExternalIngestionCommand(c: ApiContext, input: IngestExternalListingsBody, idempotencyKey: string, prepared?: Awaited<ReturnType<typeof prepareExternalListingImages>>) {
  const principal = c.get("principal");
  const services = getApiServices();
  const imageData = prepared ?? await prepareExternalListingImages(input, automationConfig());
  // Command 1 — ingest + photo attach only. The judgment phase runs in a
  // second short tx so the ~a-minute battery fan-out never holds a pooled
  // connection; a crash between the two leaves unjudged listings the
  // unjudged sweep picks back up.
  const ingestResult = await services.runDomainCommand<{ ingestion: IngestExternalListingsResult; imageAttachmentErrors: Array<{ listingId: string; reason: string }> }>({
    callerScope: principal.actorId,
    commandName: "supply.ingestExternalListings",
    idempotencyKey,
    commandInput: imageData.input,
    eventType: "supply.external_listings_ingested",
    eventPayload: (response) => {
      const ingestion = response.ingestion;
      return {
        sourceId: ingestion.sourceId,
        insertedCount: ingestion.insertedCount,
        updatedCount: ingestion.updatedCount,
        skippedCount: ingestion.skippedCount,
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
      return { ingestion, imageAttachmentErrors };
    }
  });
  const { ingestion, imageAttachmentErrors } = ingestResult.response;

  // Battery fan-out outside any tx — concurrent, cost-capped, honest on
  // failure. Skipped when the ingest command replayed (verdicts exist
  // already; judgeListing returns them).
  const precomputed = ingestResult.replayed
    ? new Map<string, PrecomputedTier1>()
    : await precomputeIngestBatteries(ingestion.newListings);

  // Command 2 — short write tx: verdicts + projections + want-matching.
  const judgeResult = await services.runDomainCommand<{ matchCount: number; judgeResults: Array<{ listingId: string; verdict: string; confidence: number }> }>({
    callerScope: principal.actorId,
    commandName: "supply.judgeIngestedListings",
    idempotencyKey: `${idempotencyKey}-judge`,
    commandInput: { listingIds: ingestion.newListings.map((listing) => listing.id) },
    eventType: "supply.ingested_listings_judged",
    eventPayload: (response) => ({
      matchCount: response.matchCount,
      listingIds: ingestion.newListings.map((listing) => listing.id),
      occurredAt: new Date().toISOString()
    }),
    execute: async (tx) => {
      let matchCount = 0;
      const judgeResults = [];
      for (const listing of ingestion.newListings) {
        const pre = precomputed.get(listing.id);
        const judged = await tx.judge.judgeListing(listing, {
          ...(pre ? { precomputedTier1: pre } : {})
        });
        await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
        judgeResults.push({ listingId: listing.id, verdict: judged.verdict.verdict, confidence: judged.verdict.confidence });
        if (judged.verdict.verdict === "reject") {
          await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          continue;
        }
        const matches = await tx.demand.matchListingAgainstWants(listing);
        matchCount += matches.length;
      }
      return { matchCount, judgeResults };
    }
  });

  return {
    ...judgeResult,
    response: {
      ingestion,
      matchCount: judgeResult.response.matchCount,
      judgeResults: judgeResult.response.judgeResults,
      imageAttachmentErrors,
      imagePipelineErrors: imageData.pipelineErrors
    }
  };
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
    // Plan 19 browse facets — when any catalog/lens/distance filter is present
    // the keeper-only read model (browseLocalInventory) drives instead of the
    // raw status scan, because the tab-1 Finds surface only ever shows
    // judge-verified keepers.
    const lens = c.req.query("lens");
    const categoryGroup = c.req.query("categoryGroup") ?? undefined;
    const canonicalCategory = c.req.query("canonicalCategory") ?? undefined;
    const material = c.req.query("material") ?? undefined;
    const maxSizeClass = c.req.query("maxSizeClass") ?? undefined;
    const latitudeParam = c.req.query("latitude");
    const longitudeParam = c.req.query("longitude");
    const maxDistanceKmParam = c.req.query("maxDistanceKm");
    const desireLensParam = c.req.query("desireLens");
    const desireLens = desireLensParam && ["deals", "brands", "fixers", "weird"].includes(desireLensParam)
      ? desireLensParam as "deals" | "brands" | "fixers" | "weird"
      : undefined;
    // Slice 4 — layout=shelves composes the sectioned front page over the
    // same keeper pool; it needs a wider pool than a flat page does.
    const layout = c.req.query("layout");
    const hasBrowseFilters = Boolean(lens || categoryGroup || canonicalCategory || material || maxSizeClass || maxDistanceKmParam || desireLens || layout);
    if (hasBrowseFilters && !query) {
      const services = getApiServices();
      const browseInput = {
        ...(canonicalCategory ? { canonicalCategory } : {}),
        ...(categoryGroup ? { categoryPrefix: categoryGroup } : {}),
        ...(material ? { material } : {}),
        ...(maxSizeClass ? { maxSizeClass } : {}),
        ...(desireLens ? { desireLens } : {}),
        ...(latitudeParam && longitudeParam ? { latitude: Number(latitudeParam), longitude: Number(longitudeParam) } : {}),
        ...(maxDistanceKmParam ? { maxDistanceKm: Number(maxDistanceKmParam) } : {})
      };
      const sql = sqlExecutorFromRepository(new SqlSupplyRepository(services.client));
      if (!sql) return c.json({ type: "internal", message: "Browse requires the SQL-backed repository." }, 500);
      const items = await browseLocalInventory(sql, browseInput, layout === "shelves" ? Math.min(300, Math.max(limit, 150)) : limit);
      // Hydrate full public listings so the mobile feed keeps its existing
      // card shape; order follows the read model (newest first).
      const hydrated: Array<Record<string, unknown>> = [];
      for (const item of items) {
        const listing = await services.supply.getListing(item.listingId);
        if (!listing) continue;
        hydrated.push({
          ...publicListing(listing),
          distanceMeters: item.distanceMeters ?? undefined,
          conditionGrade: item.conditionGrade,
          catalogProjection: item.catalogProjection ?? undefined,
          ...(item.desire ? { desire: item.desire } : {})
        });
      }
      const ids = hydrated.map((listing) => listing.id as string);
      const attrsById = await attrsForListings(ids);

      // for_you (plan 21 Slice 3): the live ranker — profile + milestone
      // state hydrate, rankFeed orders, per-item reasons ride the response.
      // Cold start falls back to universal order by construction.
      let rankedById: Map<string, RankedRow> | undefined;
      let rankerVersion: string | undefined;
      if (lens === "for_you") {
        const principal = c.get("principal");
        const feedUser = principal.actorType === "human" ? principal.actorId : principal.onBehalfOfUserId;
        if (!feedUser) return c.json({ type: "untrusted_sender", message: "The for_you lens requires a human session or delegated agent." }, 403);
        const demand = new SqlDemandRepository(services.client);
        const [profileRow, stateRows] = await Promise.all([
          demand.getTasteProfile(feedUser),
          demand.listUserListingStatesForUser(feedUser, 500)
        ]);
        const states = new Map<string, FeedListingState>(
          stateRows.map((row) => [row.listingId, {
            seenCount: row.seenCount, seenMs: row.seenMs,
            openedAt: row.openedAt, savedAt: row.savedAt, passedAt: row.passedAt,
            claimedAt: row.claimedAt, suppressedAt: row.suppressedAt
          }])
        );
        const profile: FeedProfileSlice = {
          tagWeights: (profileRow?.tagWeightsJson ?? {}) as FeedProfileSlice["tagWeights"],
          physics: (profileRow?.physicsJson ?? {}) as Record<string, unknown>
        };
        const candidates: FeedCandidate[] = hydrated.map((listing) => ({
          listingId: listing.id as string,
          createdAt: String(listing.createdAt ?? new Date().toISOString()),
          distanceMeters: listing.distanceMeters as number | undefined,
          attrs: attrsById.get(listing.id as string) ?? {}
        }));
        const result = rankFeed(candidates, profile, states, { userId: feedUser, now: new Date() });
        rankerVersion = result.rankerVersion;
        rankedById = new Map(result.rows.map((row) => [row.listingId, row]));
      }

      const grouped = await photosByListingId(ids);
      const withPhotoMetadata = hydrated.map((listing) => {
        const id = listing.id as string;
        const requires = attrsById.get(id)?.["requires"] as Record<string, number> | undefined;
        const rank = rankedById?.get(id);
        return {
          ...withPhotos(listing as { id: string } & Record<string, unknown>, grouped),
          ...(requires ? { requires } : {}),
          ...(rank ? { feedRank: { score: rank.score, reasons: rank.reasons, wildcard: rank.wildcard, wildcardControl: rank.wildcardControl } } : {})
        };
      });
      if (rankedById) withPhotoMetadata.sort((a, b) => (rankedById.get(a.id as string)!.order) - (rankedById.get(b.id as string)!.order));
      // Slice 4 — the composed front page: named shelves claim the pool first
      // (hide-when-empty, first-match wins), `listings` stays the leftover
      // chronicle so flat-list clients degrade gracefully.
      if (layout === "shelves") {
        const { shelves, chronicle } = composeShelves(withPhotoMetadata as Array<{ id: string; createdAt?: unknown; desire?: Record<string, unknown> }>);
        return c.json({
          layout: "shelves",
          listings: chronicle,
          shelves: shelves.map((shelf) => ({ id: shelf.id, title: shelf.title, items: shelf.items })),
          count: chronicle.length,
          lens: lens ?? "fresh",
          ...(rankerVersion ? { rankerVersion } : {})
        }, 200);
      }
      return c.json({ listings: withPhotoMetadata, count: withPhotoMetadata.length, lens: lens ?? "fresh", ...(rankerVersion ? { rankerVersion } : {}) }, 200);
    }
    const listings = await getApiServices().supply.searchListings({ ...(query ? { query } : {}), limit });
    const grouped = await photosByListingId(listings.map((listing) => listing.id));
    const desireById = await desireProfilesForListings(listings.map((listing) => listing.id));
    const requiresById = await requiresForListings(listings.map((listing) => listing.id));
    const withPhotoMetadata = listings.map((listing) => ({
      ...withPhotos(publicListing(listing), grouped),
      ...(desireById.has(listing.id) ? { desire: desireById.get(listing.id) } : {}),
      ...(requiresById.has(listing.id) ? { requires: requiresById.get(listing.id) } : {})
    }));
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
    const desire = (await desireProfilesForListings([listing.id])).get(listing.id);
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
          }
        } : {}),
        ...(desire ? { desire } : {}),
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
    // Judge-projected catalog facets (listings.attrs) — the surface the
    // dig-deeper affordance and future badges read. Not part of the Listing
    // contract, so the detail route joins it explicitly.
    const attrRows = await getApiServices().client.sql<Array<{ attrs: Record<string, unknown> }>>`
      select attrs from listings where id = ${listing.id} limit 1
    `;
    const response: Record<string, unknown> = { listing: withPhotos(publicListing(listing), grouped), attrs: attrRows[0]?.attrs ?? {} };
    // ?debug=1 — founder verification surface: the full classification record
    // (verdict + battery receipt + Curator profile + raw attrs). Opt-in so
    // normal detail fetches don't carry receipt-sized payloads.
    if (c.req.query("debug") === "1" || c.req.query("debug") === "true") {
      const latest = await new SqlJudgeRepository(getApiServices().client).latestVerdictForListing(listing.id);
      const desire = (await desireProfilesForListings([listing.id])).get(listing.id);
      response.debug = {
        verdict: latest
          ? {
            verdict: latest.verdict,
            confidence: latest.confidence,
            conditionGrade: latest.conditionGrade,
            scamRisk: latest.scamRisk,
            policyVersionId: latest.policyVersionId,
            worthExplanation: latest.worthExplanation,
            modelCostMicros: latest.modelCostMicros,
            createdAt: latest.createdAt,
            structuredAttributesJson: latest.structuredAttributesJson,
            ...(latest.receipt
              ? {
                receipt: {
                  typedAnswersJson: latest.receipt.typedAnswersJson,
                  deterministicChecks: latest.receipt.deterministicChecks,
                  vetoReasons: latest.receipt.vetoReasons,
                  evidenceRefs: latest.receipt.evidenceRefs
                }
              }
              : {})
          }
          : undefined,
        ...(desire ? { desire } : {}),
        requires: (attrRows[0]?.attrs as Record<string, unknown> | undefined)?.["requires"],
        attributesJson: listing.attributesJson
      };
    }
    return c.json(response, 200);
  })
  // Plan 22 — audit flag: a trustTier≥4 caller (founder or their delegated
  // agent) marks a listing's classification as suspect. The snapshot freezes
  // what the pipeline believed AT FLAG TIME so resolve can diff against it.
  // Dedupe: one open flag per flagger per listing — a repeat tap updates the
  // note/reason instead of stacking a second row.
  .post("/listings/:id/flag", async (c) => {
    const principal = c.get("principal");
    const flaggerId = principal.actorType === "human" ? principal.actorId : principal.onBehalfOfUserId;
    if (!flaggerId || principal.trustTier < 4) {
      return c.json({ type: "untrusted_sender", message: "Listing flags require trustTier ≥ 4." }, 403);
    }
    const input = await parseBody(c, flagListingSchema);
    if (input instanceof Response) return input;
    const services = getApiServices();
    const listing = await services.supply.getListing(c.req.param("id"));
    if (!listing) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    const judge = new SqlJudgeRepository(services.client);
    const existing = await judge.findOpenListingFlag(flaggerId, listing.id);
    if (existing) {
      await judge.updateListingFlagNote(existing.id, { note: input.note, reason: input.reason });
      const updated = await judge.getListingFlag(existing.id);
      return c.json({ flag: updated, deduped: true }, 200);
    }
    const latest = await judge.latestVerdictForListing(listing.id);
    // category/canonical/projection are DB columns, not contract fields —
    // same raw-join pattern the detail route uses for attrs.
    const classRows = await services.client.sql<Array<{ category: string | null; canonical_category: string | null; catalog_projection: Record<string, unknown> | null }>>`
      select category, canonical_category, catalog_projection from listings where id = ${listing.id} limit 1
    `;
    const classRow = classRows[0];
    const snapshot = buildFlagSnapshot(
      { category: classRow?.category, canonicalCategory: classRow?.canonical_category, catalogProjection: classRow?.catalog_projection },
      latest
    );
    const flagId = `flag_${randomUUID()}`;
    await judge.insertListingFlag({ id: flagId, listingId: listing.id, flaggerId, reason: input.reason, note: input.note, snapshotJson: snapshot });
    const flag = await judge.getListingFlag(flagId);
    return c.json({ flag }, 201);
  })
  // Dig-deeper (JEV audit §6 — pull-escalation): a user-triggered reasoner
  // pass on an already-judged listing. The battery's blind spots
  // (evidence.infoGaps) are facts only the giver knows, so the reasoner's
  // product is the questions to ask — never a re-measurement. Priors are
  // restricted to flagged low-confidence fields (audit G9): full-distribution
  // priors made the reasoner parrot the previous verdict; flagged-only
  // priors keep its judgment independent.
  .post("/listings/:id/dig-deeper", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const services = getApiServices();
    const listing = await services.supply.getListing(c.req.param("id"));
    if (!listing || !publiclyVisible(listing)) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);

    // Spend guardrail — same daily breaker the ingest pre-compute honors.
    const policies = await services.judge.listPolicies("judge");
    const promoted = policies.filter((policy) => policy.status === "PROMOTED");
    if (promoted.length === 1) {
      const parsedConfig = parseJudgePolicyConfigJson(promoted[0]!.configJson);
      if (!("error" in parsedConfig)) {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const spent = await new SqlJudgeRepository(services.client).modelCostMicrosSince(dayStart.toISOString());
        if (spent >= parsedConfig.config.maxModelCostMicrosPerDay) {
          return c.json({ type: "domain", code: "MODEL_BUDGET_EXHAUSTED", message: "Model spend is capped for today — try again tomorrow." }, 429);
        }
      }
    }

    // Priors from the stored receipt: jevRaw carries per-question
    // distributions with confidence — flagged fields (< 0.5) are the only
    // priors worth sending (G9).
    const latest = await new SqlJudgeRepository(services.client).latestVerdictForListing(listing.id);
    const typed = latest?.receipt?.typedAnswersJson;
    const jevRaw = (typed?.["jevRaw"] ?? typed?.["escalationRaw"]) as
      { answers?: Record<string, { confidence?: number }>; imageAnswers?: Record<string, { confidence?: number }>; subcategoryAnswers?: Record<string, { confidence?: number }> } | undefined;
    const flaggedOnly = (group: Record<string, { confidence?: number }> | undefined) =>
      Object.fromEntries(Object.entries(group ?? {}).filter(([, answer]) => (answer?.confidence ?? 1) < 0.5));
    const priorRaw = jevRaw
      ? { ...flaggedOnly(jevRaw.answers), ...flaggedOnly(jevRaw.imageAnswers), ...flaggedOnly(jevRaw.subcategoryAnswers) }
      : undefined;
    const attrs = latest?.structuredAttributesJson;
    const infoGaps = (attrs?.["evidence"] as { infoGaps?: string[] } | undefined)?.infoGaps ?? [];
    const priorAnswers = {
      itemType: (attrs?.["catalogExtraction"] as { itemType?: string } | undefined)?.itemType,
      conditionGrade: latest?.conditionGrade,
      infoGaps
    };

    const tier0 = deterministicTypedAnswers(listing);
    const imagesFor = modelImagesProviderFor(new SqlSupplyRepository(services.client), services.storage);
    const modelImages = await imagesFor(listing).catch(() => undefined);
    const result = await new ReasonerJudgeModelPort().runTier1Battery({
      listingId: listing.id,
      title: listing.title,
      description: listing.description,
      category: listing.category,
      ...(listing.neighborhood ? { neighborhood: listing.neighborhood } : {}),
      pricingMode: listing.pricingMode,
      askPriceCents: listing.askPriceCents,
      hasPhotoEvidence: tier0.hasPhotoEvidence,
      photoCount: listing.imageKeys.length,
      ...(modelImages?.length ? { modelImages } : {}),
      listingState: listingStateForPrompt(buildListingState(listing, tier0)),
      escalation: {
        failedGates: [],
        ...(priorRaw && Object.keys(priorRaw).length > 0 ? { priorRaw } : {}),
        priorAnswers
      }
    });
    const unknownsToAskGiver = (result.raw as { unknownsToAskGiver?: string[] } | undefined)?.unknownsToAskGiver ?? [];
    return c.json({
      unknownsToAskGiver,
      notes: result.answers.notes ?? "",
      infoGaps,
      usage: { model: result.usage.model, costMicros: result.usage.costMicros }
    }, 200);
  })
  // Plan 19 Slice 2 — snap-to-give drafting. Unattached uploaded photos plus
  // an optional note run through the same tier-1 JEV battery the judge uses,
  // so a draft's category/condition/friction vocabulary is the exact vocabulary
  // the downstream judge + match engine reads. The model drafts; the human
  // always confirms the post in the UI.
  .post("/commands/draft-listing-from-photos", async (c) => {
    if (!hasScope(c, "supply:write")) return forbidden(c, "supply:write");
    const ownerUserId = humanActorId(c);
    if (!ownerUserId) return c.json({ type: "untrusted_sender", message: "Listing drafting requires a human session." }, 403);
    const input = await parseBody(c, DraftFromPhotosInputSchema);
    if (input instanceof Response) return input;
    const services = getApiServices();

    // Ownership gate: every photo must belong to the drafting human and be
    // unattached or attached to one of their own listings — never draft from
    // someone else's pixels.
    const photos: ListingPhoto[] = [];
    for (const photoId of input.photoIds) {
      const found = await services.supply.findListingPhoto(photoId);
      if (!found) return c.json({ type: "not_found", message: `Photo ${photoId} not found.` }, 404);
      if (found.ownerUserId && found.ownerUserId !== ownerUserId) {
        return c.json({ type: "untrusted_sender", message: "Cannot draft from another user's photo." }, 403);
      }
      photos.push(found);
    }

    // Model-variant bytes — the same <=4-image slice the judge consumes.
    // 280px is the provider floor (images.md): smaller variants 400 the batch.
    const images: { bytes: Uint8Array; mediaType: string }[] = [];
    for (const photo of photos.slice(0, 4)) {
      const model = photo.variants["model"];
      if (!model || Math.min(model.width, model.height) < 280) continue;
      const bytes = await services.storage.getObject(model.key).catch(() => undefined);
      if (bytes) images.push({ bytes, mediaType: "image/jpeg" });
    }
    if (images.length === 0) {
      return c.json({ type: "invalid_arguments", message: "None of the photos have a model-readable variant yet — retry once processing lands." }, 422);
    }

    const noteText = [input.note, input.refinementMessage].filter(Boolean).join("\n\n");
    const battery = await new JevJudgeModelPort().runTier1Battery({
      // First-party client lane: accountable human, form-controlled exchange —
      // scam/payment integrity nouls are dropped from the spend; extraction
      // and safety questions run unchanged (one schema, two compositions).
      lane: "client",
      listingId: `draft_${randomUUID()}`,
      title: input.previousDraft?.title ?? "(untitled draft)",
      description: noteText || "(no description provided yet)",
      pricingMode: "free",
      askPriceCents: 0,
      hasPhotoEvidence: true,
      photoCount: photos.length,
      ...(input.neighborhood ? { neighborhood: input.neighborhood } : {}),
      modelImages: images
    });

    const { catalog } = battery.answers;
    const itemType = catalog.itemType ?? "miscellaneous";
    const [canonicalCategory, subcategory] = itemType.split(".");
    const leaf = (subcategory ?? canonicalCategory ?? "item").replaceAll("_", " ");
    const material = catalog.physical?.material;
    const materialPrefix = material && material !== "unknown" && material !== "other" ? `${material.replaceAll("_", " ")} ` : "";
    const templatedTitle = `${materialPrefix}${leaf}`.replace(/^\w/, (ch) => ch.toUpperCase()).slice(0, 200);

    // Cheap copy pass layered on the battery extraction — the battery owns
    // the measured vocabulary, the copy model only phrases it. Falls back to
    // the template when the gateway is unreachable; never blocks giving.
    const copy = await generateListingCopy({
      images,
      itemType,
      conditionGrade: battery.answers.conditionGrade,
      ...(material ? { material } : {}),
      ...(catalog.physical?.sizeClass ? { sizeClass: catalog.physical.sizeClass } : {}),
      ...(catalog.logistics?.carryCrew ? { carryCrew: catalog.logistics.carryCrew } : {}),
      ...(noteText.trim() ? { note: noteText } : {}),
      ...(input.neighborhood ? { neighborhood: input.neighborhood } : {})
    });

    // Refinement: title/description carry over from the previous draft once
    // the human (or an earlier pass) wrote them — the model drafts, the
    // human's edits always win over regeneration.
    const title = input.previousDraft?.title?.trim() && input.previousDraft.title !== "(untitled draft)"
      ? input.previousDraft.title
      : copy?.title ?? templatedTitle;
    const templatedDescription = [
      noteText.trim(),
      battery.answers.conditionGrade !== "unknown" ? `Condition: ${battery.answers.conditionGrade.replaceAll("_", " ")}.` : ""
    ].filter(Boolean).join("\n\n");
    const description = input.previousDraft?.description?.trim() ? input.previousDraft.description : copy?.description ?? templatedDescription;

    const caveats: string[] = [];
    if (catalog.friction?.cleanability && catalog.friction.cleanability !== "unknown" && catalog.friction.cleanability !== "wipe_or_dishwasher") {
      caveats.push(`Cleaning: ${catalog.friction.cleanability.replaceAll("_", " ")}`);
    }
    if (catalog.friction?.renovationEffort && catalog.friction.renovationEffort !== "unknown" && catalog.friction.renovationEffort !== "zero_work") {
      caveats.push(`Needs: ${catalog.friction.renovationEffort.replaceAll("_", " ")}`);
    }
    if (battery.answers.scamSignals.length > 0) caveats.push("Review flags: verify before posting");

    const draft = {
      title,
      description,
      canonicalCategory: canonicalCategory ?? "miscellaneous",
      ...(subcategory ? { subcategory } : {}),
      conditionGrade: battery.answers.conditionGrade,
      sizeClass: catalog.physical?.sizeClass ?? "unknown",
      carryCrew: catalog.logistics?.carryCrew ?? "unknown",
      ...(material && material !== "unknown" ? { material } : {}),
      ...(input.neighborhood ? { neighborhood: input.neighborhood } : {}),
      ...(copy?.pickupWindowHint ? { pickupWindowHint: copy.pickupWindowHint } : {}),
      caveats: caveats.slice(0, 8)
    };

    // Server-side extraction handoff (first-party lane): the measured battery
    // output is persisted keyed to the drafting human and consumed exactly once
    // at post time — never client-supplied, so nobody can fabricate metadata.
    const draftId = `drf_${randomUUID()}`;
    const extractionJson = {
      catalog: catalog as unknown as Record<string, unknown>,
      confidence: battery.answers.confidence,
      conditionGrade: battery.answers.conditionGrade,
      offersLiveAnimal: battery.answers.offersLiveAnimal,
      hazardSignals: battery.answers.hazardSignals,
      notes: battery.answers.notes
    };
    await services.client.sql`
      insert into listing_drafts (id, user_id, photo_ids, extraction_json, draft_json)
      values (${draftId}, ${ownerUserId}, ${JSON.stringify(input.photoIds)}::jsonb, ${JSON.stringify(extractionJson)}::jsonb, ${JSON.stringify(draft)}::jsonb)
    `;

    return c.json({
      draftId,
      draft,
      photoIds: input.photoIds,
      extraction: {
        itemType,
        confidence: battery.answers.confidence,
        notes: battery.answers.notes,
        modelCostMicros: battery.usage.costMicros,
        ...(copy ? { copyModel: copy.model, copyCostMicros: copy.costMicros } : { copyDegraded: true })
      }
    }, 200);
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
    // Draft handoff pre-validation — outside the tx so a bad/expired draft id
    // is a clean 409 instead of a rolled-back 500.
    if (input.draftId) {
      const probe = await getApiServices().client.sql`
        select 1 from listing_drafts
        where id = ${input.draftId} and user_id = ${ownerUserId} and consumed_at is null
        limit 1
      `;
      if (probe.length === 0) {
        return c.json({ type: "invalid_arguments", message: "Draft not found, already posted, or belongs to another account — re-draft from the photos." }, 409);
      }
    }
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
        const services = getApiServices();
        const created = await tx.supply.createFirstPartyListing(ownerUserId, input);
        const photos = input.photoIds.length > 0
          ? await tx.supply.attachListingPhotos({ photoIds: input.photoIds, listingId: created.id, ownerUserId })
          : [];
        const listing = (await tx.supply.getListing(created.id)) ?? created;

        // First-party lane handoff: a server-persisted draft means the battery
        // already measured these exact pixels at draft time — seed the judge
        // instead of re-paying, and capture the human's edits as labeled
        // extraction-quality corrections for the calibration loop.
        let priorExtraction: Record<string, unknown> | undefined;
        if (input.draftId) {
          const rows = await services.client.sql`
            select id, extraction_json, draft_json from listing_drafts
            where id = ${input.draftId} and user_id = ${ownerUserId} and consumed_at is null
            limit 1
          `;
          const row = rows[0] as { id: string; extraction_json: Record<string, unknown>; draft_json: Record<string, unknown> } | undefined;
          if (!row) throw new Error("draft_not_found_or_consumed");
          priorExtraction = row.extraction_json;

          // Corrections diff — every field the human changed after the model
          // drafted it is a ground-truth datapoint on extraction quality.
          const drafted = row.draft_json;
          const corrections: Record<string, { drafted: unknown; final: unknown }> = {};
          const compare = (field: string, finalValue: unknown) => {
            const draftedValue = drafted[field];
            if (finalValue !== undefined && draftedValue !== undefined && String(draftedValue) !== String(finalValue)) {
              corrections[field] = { drafted: draftedValue, final: finalValue };
            }
          };
          compare("title", input.title);
          compare("description", input.description);
          compare("neighborhood", input.neighborhood);
          const attrs = input.attributesJson as Record<string, unknown>;
          for (const field of ["conditionGrade", "canonicalCategory", "subcategory", "sizeClass", "carryCrew", "material"]) {
            compare(field, attrs[field]);
          }
          await services.client.sql`
            update listing_drafts
            set corrections_json = ${JSON.stringify(corrections)}::jsonb, listing_id = ${listing.id}, consumed_at = now()
            where id = ${row.id}
          `;
        }

        const judged = await tx.judge.judgeListing(listing, {
          lane: "client",
          ...(priorExtraction ? { priorExtraction: priorExtraction as never } : {})
        });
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
