import sharp from "sharp";
import type { StoragePort } from "@hoardr/core";
import type { SqlSupplyRepository } from "./sql-supply-repository.js";

/**
 * Tier-1.5 contact-sheet preparation (SERENDIPITY v2 §4.B) — API-side
 * because sharp is a native dependency that must never enter the core/mobile
 * module graph. Up to 4 `variants.model` JPEGs per listing stitch into ONE
 * labeled 768-class 2×2 grid (`[0][1]/[2][3]`) — the exact same ~258 image
 * tokens as a single photo, yet the probe proved it unlocks real
 * heroPhotoIndex picks (3/13 multi-photo listings upgraded) and secondary-
 * tile defect/brand reads (Wagner Model 301 box, GE tree label).
 */

const TILE = 384;

/** Stitch 2–4 images into one labeled grid; a single image passes through
 * untouched. Badge labels (0..3) are what the model indexes heroPhotoIndex
 * into — tile position IS the contract, never reorder. */
export async function buildContactSheet(images: Uint8Array[]): Promise<{ bytes: Uint8Array; tileCount: number } | undefined> {
  if (images.length === 0) return undefined;
  if (images.length === 1) return { bytes: images[0]!, tileCount: 1 };
  const slice = images.slice(0, 4);
  const cols = 2;
  const rows = slice.length > 2 ? 2 : 1;
  const composites: sharp.OverlayOptions[] = [];
  for (let index = 0; index < slice.length; index++) {
    const resized = await sharp(slice[index]!).resize(TILE, TILE, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
    const left = (index % 2) * TILE;
    const top = Math.floor(index / 2) * TILE;
    composites.push({ input: resized, left, top });
    const badge = Buffer.from(
      `<svg width="44" height="36"><rect x="0" y="0" width="44" height="36" rx="6" fill="rgba(0,0,0,0.72)"/><text x="22" y="25" font-family="sans-serif" font-size="22" font-weight="bold" fill="#fff" text-anchor="middle">${index}</text></svg>`
    );
    composites.push({ input: badge, left: left + 8, top: top + 8 });
  }
  const stitched = await sharp({
    create: { width: cols * TILE, height: rows * TILE, channels: 3, background: { r: 20, g: 20, b: 20 } }
  }).composite(composites).jpeg({ quality: 80 }).toBuffer();
  return { bytes: new Uint8Array(stitched), tileCount: slice.length };
}

/** Fetch up to 4 model-variant JPEGs per listing and stitch the contact
 * sheet. Missing photos/storage failures simply yield no media — the Curator
 * still scores the item text-only rather than failing the batch. */
export async function desireMediaForListings(
  repo: SqlSupplyRepository,
  storage: StoragePort,
  listingIds: string[]
): Promise<Map<string, { bytes: Uint8Array; tileCount: number }>> {
  const photos = await repo.listPhotosForListings(listingIds);
  const keysByListing = new Map<string, string[]>();
  for (const photo of photos) {
    if (!photo.listingId) continue;
    const model = photo.variants["model"];
    if (!model?.key) continue;
    if (model.width !== undefined && model.height !== undefined && Math.min(model.width, model.height) < 280) continue;
    const keys = keysByListing.get(photo.listingId) ?? [];
    if (keys.length < 4) keys.push(model.key);
    keysByListing.set(photo.listingId, keys);
  }
  const media = new Map<string, { bytes: Uint8Array; tileCount: number }>();
  await Promise.all([...keysByListing.entries()].map(async ([listingId, keys]) => {
    const fetched = await Promise.all(keys.map((key) => storage.getObject(key).catch(() => undefined)));
    const images = fetched.filter((bytes): bytes is Uint8Array => bytes !== undefined);
    if (images.length === 0) return;
    const sheet = await buildContactSheet(images).catch(() => undefined);
    if (sheet) media.set(listingId, sheet);
  }));
  return media;
}
