import { createHash, randomUUID } from "node:crypto";
import type { StoragePort } from "../../ports/interfaces.js";
import type { ListingPhoto } from "./service.js";
import type { SupplyAutomationConfig, SourceKind } from "./config.js";

export type ImageProcessorResult = {
  width: number;
  height: number;
  thumbhash: string;
  dominantHex: string;
  phash: string;
  dhash: string;
  variants: Array<{
    variant: "thumb" | "card" | "full" | "model";
    bytes: Uint8Array;
    width: number;
    height: number;
    contentType: "image/webp" | "image/jpeg";
  }>;
};

export type ExternalImagePipelineResult = {
  photos: ListingPhoto[];
  errors: Array<{ url: string; reason: string }>;
  attemptedCount: number;
  skippedCount: number;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function hostAllowed(hostname: string, allowedHosts: string[]): boolean {
  const host = hostname.toLowerCase();
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

function allowedHosts(config: SupplyAutomationConfig, sourceKind: SourceKind): string[] {
  return config.image.allowedHostsBySourceKind[sourceKind] ?? [];
}

async function fetchImageWithRedirects(input: {
  fetchImpl: FetchLike;
  url: string;
  allowedHosts: string[];
  maxRedirects: number;
  timeoutMs: number;
}): Promise<Response> {
  let current = input.url;
  for (let redirectCount = 0; redirectCount <= input.maxRedirects; redirectCount += 1) {
    const parsed = new URL(current);
    if (parsed.protocol !== "https:" || !hostAllowed(parsed.hostname, input.allowedHosts)) {
      throw new Error(`image host ${parsed.hostname} is not in the source CDN allowlist`);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const response = await input.fetchImpl(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8", "user-agent": "HoardrImageFetcher/1.0" }
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get("location");
      if (!location) throw new Error(`image redirect from ${current} had no location`);
      current = new URL(location, current).toString();
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(`image fetch exceeded ${input.maxRedirects} redirects`);
}

export async function fetchAndStoreExternalImages(input: {
  sourceKind: SourceKind;
  sourceId: string;
  imageUrls: string[];
  config: SupplyAutomationConfig;
  fetchImpl?: FetchLike;
  processImage: (bytes: Uint8Array) => Promise<ImageProcessorResult>;
  storage: StoragePort;
  keyPrefix?: string;
  nowIso?: string;
}): Promise<ExternalImagePipelineResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const allowed = allowedHosts(input.config, input.sourceKind);
  const urls = [...new Set(input.imageUrls)].slice(0, input.config.image.maxPhotos);
  const photos: ListingPhoto[] = [];
  const errors: Array<{ url: string; reason: string }> = [];
  let skippedCount = Math.max(0, input.imageUrls.length - urls.length);

  for (const [position, url] of urls.entries()) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !hostAllowed(parsed.hostname, allowed)) {
        skippedCount += 1;
        errors.push({ url, reason: `host ${parsed.hostname} is not in the source CDN allowlist` });
        continue;
      }
      const response = await fetchImageWithRedirects({ fetchImpl, url, allowedHosts: allowed, maxRedirects: input.config.image.maxRedirects, timeoutMs: input.config.image.timeoutMs });
      if (!response.ok) throw new Error(`image fetch returned ${response.status}`);
      const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
      if (!contentType.startsWith("image/")) throw new Error(`content-type ${contentType || "missing"} is not an image`);
      const contentLength = Number(response.headers.get("content-length") ?? 0);
      if (contentLength > input.config.image.maxBytes) throw new Error(`image content-length ${contentLength} exceeds ${input.config.image.maxBytes} bytes`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0) throw new Error("image response was empty");
      if (bytes.byteLength > input.config.image.maxBytes) throw new Error(`image size ${bytes.byteLength} exceeds ${input.config.image.maxBytes} bytes`);

      const processed = await input.processImage(bytes);
      const photoId = `pho_${randomUUID()}`;
      const keyPrefix = input.keyPrefix ?? `photos/external/${input.sourceId}`;
      const variants: ListingPhoto["variants"] = {};
      for (const variant of processed.variants) {
        const ext = variant.contentType === "image/jpeg" ? "jpg" : "webp";
        const key = `${keyPrefix}/${photoId}/${variant.variant}.${ext}`;
        await input.storage.putObject({
          key,
          body: variant.bytes,
          contentType: variant.contentType,
          metadata: { sourceId: input.sourceId, photoId, variant: variant.variant, exifStripped: "true" }
        });
        variants[variant.variant] = {
          key,
          width: variant.width,
          height: variant.height,
          bytes: variant.bytes.byteLength,
          contentType: variant.contentType
        };
      }
      photos.push({
        id: photoId,
        position,
        status: "ready",
        width: processed.width,
        height: processed.height,
        thumbhash: processed.thumbhash,
        dominantHex: processed.dominantHex,
        phash: processed.phash,
        dhash: processed.dhash,
        variants,
        sourceHash: createHash("sha256").update(bytes).digest("hex"),
        createdAt: nowIso,
        updatedAt: nowIso
      });
    } catch (error) {
      errors.push({ url, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return { photos, errors, attemptedCount: urls.length, skippedCount };
}
