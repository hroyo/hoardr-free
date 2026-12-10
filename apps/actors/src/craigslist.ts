import { createHash } from "node:crypto";
import type { IngestListingInput } from "@hoardr/contracts";
import type { ObjectStore } from "./r2-storage.js";

export const CRAIGSLIST_SFBAY_FREE_URL = "https://sfbay.craigslist.org/search/zip";
export const CRAIGSLIST_SFBAY_FREE_SOURCE_ID = "src_craigslist_sfbay_free";

const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36 HoardrDev/0.1";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type CraigslistSearchResult = {
  externalKey: string;
  title: string;
  url: string;
  location?: string;
  priceText?: string;
};

export type CraigslistDetail = {
  postId?: string;
  postedAt?: string;
  description?: string;
  imageUrls: string[];
  /** Photos declared on the page (imgList length) — uncapped, unlike imageUrls. */
  photoCount?: number;
  latitude?: number;
  longitude?: number;
  mapAddress?: string;
};

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    nbsp: " ",
    hearts: "♥"
  };
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&([a-z]+);/gi, (entity, name: string) => named[name.toLowerCase()] ?? entity);
}

function normalizeText(value: string): string {
  return decodeEntities(value).replace(/\s+/g, " ").trim();
}

function stripTags(html: string): string {
  return decodeEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function externalKeyFromUrl(url: string): string {
  const path = new URL(url).pathname.replace(/\/$/, "");
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

export function inferCategory(title: string, description = ""): string | undefined {
  const text = `${title} ${description}`.toLowerCase();
  if (/\b(motorcycles?|motorbikes?|mopeds?|dirt ?bikes?|harley|triumph|ducati|kawasaki|vespa|sport ?bikes?|choppers?)\b/.test(text)) return "motorcycles";
  if (/\b(couch|sofa|chair|table|desk|dresser|futon|bed frame|bookshelf|shelf|stool|lamp)\b/.test(text)) return "furniture";
  if (/\b(fridge|refrigerator|washer|dryer|oven|stove|microwave|dishwasher|appliance)\b/.test(text)) return "appliances";
  if (/\b(tv|monitor|laptop|computer|keyboard|printer|iphone|ipad|electronics?)\b/.test(text)) return "electronics";
  if (/\b(bikes?|bicycles?|mountain bikes?|road bikes?|e-?bikes?|bmx|fixies?|beach cruisers?)\b/.test(text)) return "bikes";
  if (/\b(stroller|car seat|toys?|kids?|baby|crib|high chairs?)\b/.test(text)) return "baby-kids";
  if (/\b(tools?|saw|drill|ladder|workbench|contractor)\b/.test(text)) return "tools";
  if (/\b(plant|garden|soil|pottery|planter)\b/.test(text)) return "garden";
  if (/\b(clothes|clothing|shoes|jacket|shirt)\b/.test(text)) return "clothing";
  return undefined;
}

export function parseCraigslistSearchHtml(html: string): CraigslistSearchResult[] {
  const results: CraigslistSearchResult[] = [];
  const resultPattern = /<li class="cl-static-search-result"[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/li>/g;
  for (const match of html.matchAll(resultPattern)) {
    const url = decodeEntities(match[1] ?? "");
    const inner = match[2] ?? "";
    const title = normalizeText(inner.match(/<div class="title">([\s\S]*?)<\/div>/)?.[1] ?? "");
    if (!url || !title) continue;
    const location = normalizeText(inner.match(/<div class="location">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const priceText = normalizeText(inner.match(/<div class="price">([\s\S]*?)<\/div>/)?.[1] ?? "");
    results.push({
      externalKey: externalKeyFromUrl(url),
      title,
      url,
      ...(location ? { location } : {}),
      ...(priceText ? { priceText } : {})
    });
  }
  return results;
}

function isoFromCraigslistDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function parseCraigslistDetailHtml(html: string): CraigslistDetail {
  const postId = html.match(/post id:\s*(\d+)/i)?.[1];
  const postedAt = isoFromCraigslistDate(html.match(/<time[^>]+datetime="([^"]+)"/i)?.[1]);
  const bodyHtml = html.match(/<section id="postingbody">([\s\S]*?)<\/section>/i)?.[1] ?? "";
  const withoutQr = bodyHtml.replace(/<div class="print-information print-qrcode-container">[\s\S]*?<\/div>\s*<\/div>/i, " ");
  const description = stripTags(withoutQr);

  let imageUrls: string[] = [];
  let photoCount: number | undefined;
  const imageListJson = html.match(/var imgList = (\[[\s\S]*?\]);/i)?.[1];
  if (imageListJson) {
    try {
      const parsed = JSON.parse(imageListJson) as Array<{ url?: unknown }>;
      photoCount = parsed.length;
      imageUrls = parsed.map((image) => image.url).filter((url): url is string => typeof url === "string");
    } catch {
      imageUrls = [];
    }
  }
  // The raw-HTML fallback runs only when imgList did not parse — an explicitly
  // empty imgList means zero photos, not "look harder". Photo count from the
  // fallback dedupes size variants (…_300x300.jpg / …_600x450.jpg are one photo).
  if (imageUrls.length === 0 && photoCount === undefined) {
    imageUrls = [...html.matchAll(/https:\/\/images\.craigslist\.org\/[^"'\s<>]+/g)].map((match) => match[0]);
    photoCount = new Set(imageUrls.map((url) => url.replace(/_\d+x\d+(?=\.[a-z]+$)/i, ""))).size;
  }

  const mapTag = html.match(/<div id="map"[^>]*>/i)?.[0] ?? "";
  const latitude = Number.parseFloat(mapTag.match(/data-latitude="([^"]+)"/i)?.[1] ?? "");
  const longitude = Number.parseFloat(mapTag.match(/data-longitude="([^"]+)"/i)?.[1] ?? "");
  const mapAddress = normalizeText(html.match(/<div class="mapaddress">([\s\S]*?)<\/div>/i)?.[1] ?? "");

  return {
    ...(postId ? { postId } : {}),
    ...(postedAt ? { postedAt } : {}),
    ...(description ? { description: description.slice(0, 3_500) } : {}),
    imageUrls: [...new Set(imageUrls)].slice(0, 8),
    ...(photoCount !== undefined ? { photoCount } : {}),
    ...(Number.isFinite(latitude) ? { latitude } : {}),
    ...(Number.isFinite(longitude) ? { longitude } : {}),
    ...(mapAddress ? { mapAddress } : {})
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function keyPrefix(now: Date): string {
  return `raw/craigslist/sfbay-free/${now.toISOString().slice(0, 10)}`;
}

async function fetchText(fetchImpl: FetchLike, url: string): Promise<string> {
  const response = await fetchImpl(url, { headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml" } });
  if (!response.ok) throw new Error(`Craigslist fetch failed with status ${response.status} for ${url}`);
  return response.text();
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function ingestCraigslistSfFree(input: {
  apiBaseUrl: string;
  authToken: string;
  storage: ObjectStore;
  fetchImpl?: FetchLike;
  maxListings?: number;
  fetchDetails?: boolean;
  now?: Date;
}): Promise<{ status: number; searchedCount: number; insertedCount?: number; updatedCount?: number; objectKeys: string[]; response: unknown }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const now = input.now ?? new Date();
  const maxListings = input.maxListings ?? 10;
  const fetchDetails = input.fetchDetails ?? true;
  const searchHtml = await fetchText(fetchImpl, CRAIGSLIST_SFBAY_FREE_URL);
  const searchHash = sha256(searchHtml);
  const prefix = keyPrefix(now);
  const searchObjectKey = `${prefix}/${searchHash}-search.html`;
  const objectKeys = [searchObjectKey];
  await input.storage.putText({
    key: searchObjectKey,
    body: searchHtml,
    contentType: "text/html; charset=utf-8",
    metadata: { source: "craigslist", surface: "sfbay-free", kind: "search" }
  });

  const summaries = parseCraigslistSearchHtml(searchHtml).slice(0, maxListings);
  if (summaries.length === 0) throw new Error("Craigslist search page parsed zero listings; refusing to ingest an empty batch.");

  const candidates: IngestListingInput[] = [];
  for (const [index, summary] of summaries.entries()) {
    let detail: CraigslistDetail = { imageUrls: [] };
    let detailObjectKey: string | undefined;
    let detailHash: string | undefined;
    if (fetchDetails) {
      try {
        if (index > 0) await delay(150);
        const detailHtml = await fetchText(fetchImpl, summary.url);
        detailHash = sha256(detailHtml);
        detailObjectKey = `${prefix}/${detailHash}-detail-${summary.externalKey}.html`;
        objectKeys.push(detailObjectKey);
        await input.storage.putText({
          key: detailObjectKey,
          body: detailHtml,
          contentType: "text/html; charset=utf-8",
          metadata: { source: "craigslist", surface: "sfbay-free", kind: "detail", externalkey: summary.externalKey }
        });
        detail = parseCraigslistDetailHtml(detailHtml);
      } catch (error) {
        detail = { imageUrls: [] };
        console.warn(JSON.stringify({ level: "warn", message: "detail fetch failed; ingesting search-result summary only", url: summary.url, error: error instanceof Error ? error.message : String(error) }));
      }
    }

    const externalKey = detail.postId ?? summary.externalKey;
    const observedAt = now.toISOString();
    const sourcePostedAt = detail.postedAt ?? observedAt;
    const description = detail.description ?? "";
    const category = inferCategory(summary.title, description);
    candidates.push({
      idempotencyKey: `craigslist-${externalKey}`.slice(0, 240) as IngestListingInput["idempotencyKey"],
      sourceId: CRAIGSLIST_SFBAY_FREE_SOURCE_ID,
      externalKey,
      url: summary.url as IngestListingInput["url"],
      title: summary.title.slice(0, 160),
      description,
      ...(category ? { category } : {}),
      pricingMode: "free",
      askPriceCents: 0,
      quantity: 1,
      ...(summary.location ? { neighborhood: summary.location.slice(0, 120) } : {}),
      ...(detail.latitude !== undefined ? { latitude: detail.latitude } : {}),
      ...(detail.longitude !== undefined ? { longitude: detail.longitude } : {}),
      imageKeys: [],
      attributesJson: {
        sourceName: "Craigslist SF Bay free",
        sourcePostedAt,
        sourceToken: summary.externalKey,
        ...(detail.postId ? { craigslistPostId: detail.postId } : {}),
        ...(detail.mapAddress ? { mapAddress: detail.mapAddress } : {}),
        ...(detail.imageUrls.length > 0 ? { externalImageUrls: detail.imageUrls } : {}),
        ...(detail.photoCount !== undefined ? { sourcePhotoCount: detail.photoCount } : {}),
        searchCaptureObjectKey: searchObjectKey,
        searchCapturePayloadHash: searchHash,
        rawCaptureObjectKey: detailObjectKey ?? searchObjectKey,
        rawCapturePayloadHash: detailHash ?? searchHash,
        rawCaptureCapturedAt: now.toISOString()
      },
      observedAt
    });
  }

  const apiBaseUrl = input.apiBaseUrl.replace(/\/$/, "");
  const response = await fetchImpl(`${apiBaseUrl}/v1/supply/commands/ingest-external-listings`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hoardr-internal-token": input.authToken,
      "idempotency-key": `craigslist-sfbay-free-${searchHash}-${now.toISOString()}`
    },
    body: JSON.stringify({
      source: {
        id: CRAIGSLIST_SFBAY_FREE_SOURCE_ID,
        kind: "craigslist",
        externalKey: "sfbay-free",
        url: CRAIGSLIST_SFBAY_FREE_URL
      },
      freshnessHours: 48,
      listings: candidates
    })
  });
  const responseText = await response.text();
  let parsed: unknown = {};
  try {
    parsed = responseText ? JSON.parse(responseText) : {};
  } catch {
    parsed = { rawResponse: responseText };
  }
  if (!response.ok) {
    const message = typeof (parsed as { message?: unknown }).message === "string" ? (parsed as { message: string }).message : `ingest failed with status ${response.status}`;
    throw new Error(message);
  }
  const ingestion = (parsed as { ingestion?: { insertedCount?: number; updatedCount?: number } }).ingestion;
  return {
    status: response.status,
    searchedCount: summaries.length,
    ...(ingestion?.insertedCount !== undefined ? { insertedCount: ingestion.insertedCount } : {}),
    ...(ingestion?.updatedCount !== undefined ? { updatedCount: ingestion.updatedCount } : {}),
    objectKeys,
    response: parsed
  };
}
