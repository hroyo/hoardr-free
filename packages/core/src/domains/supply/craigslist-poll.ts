import { createHash } from "node:crypto";

export const CRAIGSLIST_SFBAY_FREE_URL = "https://sfbay.craigslist.org/search/zip";
export const CRAIGSLIST_SFBAY_FREE_SOURCE_ID = "src_craigslist_sfbay_free";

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
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", hearts: "♥" };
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
    results.push({ externalKey: externalKeyFromUrl(url), title, url, ...(location ? { location } : {}), ...(priceText ? { priceText } : {}) });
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
      const images = JSON.parse(imageListJson) as Array<{ url?: unknown }>;
      photoCount = images.length;
      imageUrls = images.map((image) => image.url).filter((url): url is string => typeof url === "string");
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

export function inferCraigslistCategory(title: string, description = ""): string | undefined {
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

export function craigslistSummaryHash(summary: CraigslistSearchResult): string {
  return createHash("sha256").update(JSON.stringify([summary.externalKey, summary.title, summary.location ?? "", summary.priceText ?? ""])).digest("hex").slice(0, 24);
}

export type CraigslistIndexEntry = {
  externalKey: string;
  sourceToken?: string | undefined;
  summaryHash?: string | undefined;
};

export function selectCraigslistDetailFetches(
  summaries: CraigslistSearchResult[],
  existingEntries: CraigslistIndexEntry[]
): { fetchDetails: CraigslistSearchResult[]; unchanged: CraigslistSearchResult[]; summaryHashes: Map<string, string> } {
  const byKeys = new Map<string, CraigslistIndexEntry>();
  for (const entry of existingEntries) {
    byKeys.set(entry.externalKey, entry);
    if (entry.sourceToken) byKeys.set(entry.sourceToken, entry);
  }
  const fetchDetails: CraigslistSearchResult[] = [];
  const unchanged: CraigslistSearchResult[] = [];
  const summaryHashes = new Map<string, string>();
  for (const summary of summaries) {
    const hash = craigslistSummaryHash(summary);
    summaryHashes.set(summary.externalKey, hash);
    const existing = byKeys.get(summary.externalKey);
    if (!existing || existing.summaryHash !== hash) fetchDetails.push(summary);
    else unchanged.push(summary);
  }
  return { fetchDetails, unchanged, summaryHashes };
}
