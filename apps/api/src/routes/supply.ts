import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { IngestListingInputSchema } from "@hoardr/contracts";
import type { IngestExternalListingsResult } from "@hoardr/core";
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
  freshnessHours: z.number().positive().max(24 * 14).default(48),
  listings: z.array(ingestCandidateSchema).min(1).max(50)
});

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

export const supplyRoutes = new Hono<{ Variables: Variables }>()
  .get("/listings", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const query = c.req.query("query") ?? undefined;
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));
    const listings = await getApiServices().supply.searchListings({ ...(query ? { query } : {}), limit });
    const grouped = await photosByListingId(listings.map((listing) => listing.id));
    const withPhotoMetadata = listings.map((listing) => withPhotos(listing, grouped));
    return c.json({ listings: withPhotoMetadata, count: withPhotoMetadata.length }, 200);
  })
  .get("/listings/:id", async (c) => {
    if (!hasScope(c, "supply:read")) return forbidden(c, "supply:read");
    const listing = await getApiServices().supply.getListing(c.req.param("id"));
    if (!listing) return c.json({ type: "domain", code: "LISTING_GONE", message: "Listing not found." }, 404);
    const grouped = await photosByListingId([listing.id]);
    return c.json({ listing: withPhotos(listing, grouped) }, 200);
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
    const principal = c.get("principal");
    const idempotencyKey = c.req.header("idempotency-key")!;
    const result = await getApiServices().runDomainCommand({
      callerScope: principal.actorId,
      commandName: "supply.ingestExternalListings",
      idempotencyKey,
      commandInput: input,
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
          occurredAt: new Date().toISOString()
        };
      },
      execute: async (tx) => {
        const ingestion = await tx.supply.ingestExternalListings(input);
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
        return { ingestion, matchCount, judgeResults };
      }
    });
    return c.json({ status: "completed", ...(result.response as Record<string, unknown>), verifiedAt: new Date().toISOString() }, 200);
  })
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
