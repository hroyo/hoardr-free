import type sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";

export type ProcessedImageVariant = {
  variant: "thumb" | "card" | "full" | "model";
  bytes: Uint8Array;
  width: number;
  height: number;
  contentType: "image/webp" | "image/jpeg";
};

export type ProcessedImage = {
  width: number;
  height: number;
  thumbhash: string;
  dominantHex: string;
  phash: string;
  dhash: string;
  variants: ProcessedImageVariant[];
};


type SharpFactory = typeof sharp;
let sharpPromise: Promise<SharpFactory> | undefined;
async function loadSharp(): Promise<SharpFactory> {
  sharpPromise ??= import("sharp").then((module) => module.default);
  return sharpPromise;
}

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_DIMENSION = 8_000;

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function hex(rgb: { r: number; g: number; b: number }): string {
  const part = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
}

function dominantColor(rgba: Buffer, width: number, height: number): string {
  const total = width * height;
  const stride = Math.max(1, Math.floor(total / 8_000));
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let index = 0; index < total; index += stride) {
    const offset = index * 4;
    const alpha = rgba[offset + 3]! / 255;
    r += rgba[offset]! * alpha;
    g += rgba[offset + 1]! * alpha;
    b += rgba[offset + 2]! * alpha;
    count += alpha;
  }
  if (count === 0) return "#000000";
  return hex({ r: r / count, g: g / count, b: b / count });
}

async function grayscaleRaw(input: { data: Buffer; width: number; height: number }, width: number, height: number): Promise<Buffer> {
  const sharp = await loadSharp();
  const { data, info } = await sharp(input.data, { raw: { width: input.width, height: input.height, channels: 4 } })
    .resize(width, height, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) throw new Error("Hash resize produced unexpected dimensions.");
  return data;
}

function dhashFromPixels(pixels: Buffer, width: number, height: number): string {
  let bits = "";
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      bits += pixels[y * width + x]! > pixels[y * width + x + 1]! ? "1" : "0";
    }
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function phashFromPixels(pixels: Buffer, size = 32): string {
  const coefficients: number[][] = [];
  for (let v = 0; v < 8; v += 1) {
    const row: number[] = [];
    for (let u = 0; u < 8; u += 1) {
      let sum = 0;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          sum += pixels[y * size + x]! * Math.cos(((2 * x + 1) * u * Math.PI) / (2 * size)) * Math.cos(((2 * y + 1) * v * Math.PI) / (2 * size));
        }
      }
      row.push(sum);
    }
    coefficients.push(row);
  }
  const values: number[] = [];
  for (let v = 0; v < 8; v += 1) {
    for (let u = 0; u < 8; u += 1) {
      if (u !== 0 || v !== 0) values.push(coefficients[v]![u]!);
    }
  }
  const mid = median(values);
  let bits = "";
  for (let v = 0; v < 8; v += 1) {
    for (let u = 0; u < 8; u += 1) {
      bits += coefficients[v]![u]! > mid ? "1" : "0";
    }
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

async function encodeVariant(raw: { data: Buffer; width: number; height: number }, variant: "thumb" | "card" | "full", targetWidth: number): Promise<ProcessedImageVariant> {
  const sharp = await loadSharp();
  const { data, info } = await sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } })
    .resize({ width: targetWidth, withoutEnlargement: true })
    .webp({ quality: variant === "full" ? 80 : 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  return {
    variant,
    bytes: new Uint8Array(data),
    width: info.width,
    height: info.height,
    contentType: "image/webp"
  };
}

async function encodeModelJpeg(raw: { data: Buffer; width: number; height: number }, targetWidth: number): Promise<ProcessedImageVariant> {
  const sharp = await loadSharp();
  // TypeSafe image constraints: BOTH dimensions must fit inside the long-edge
  // cap (a width-only resize lets tall panoramas through and 413s the batch),
  // and mozjpeg must be pinned to baseline — it defaults to progressive scan,
  // which the image API rejects.
  const { data, info } = await sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } })
    .resize({ width: targetWidth, height: targetWidth, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 82, mozjpeg: true, progressive: false })
    .toBuffer({ resolveWithObject: true });
  // Small-dimension floor: sources below the provider minimum pass through
  // withoutEnlargement at native size. Upscale the short edge to the floor —
  // a mild upscale beats a hard provider rejection of the whole battery.
  const MIN_MODEL_DIM = 280;
  if (Math.min(info.width, info.height) < MIN_MODEL_DIM) {
    // One-sided resize scales proportionally: the short edge reaches the
    // floor without cropping. Extreme-aspect sources can theoretically still
    // violate one constraint or the other — no transform satisfies both for
    // a 40:1 panorama — but that input class was never supportable.
    const upscale = await sharp(data)
      .resize(info.width <= info.height ? { width: MIN_MODEL_DIM } : { height: MIN_MODEL_DIM })
      .jpeg({ quality: 82, mozjpeg: true, progressive: false })
      .toBuffer({ resolveWithObject: true });
    return {
      variant: "model",
      bytes: new Uint8Array(upscale.data),
      width: upscale.info.width,
      height: upscale.info.height,
      contentType: "image/jpeg"
    };
  }
  return {
    variant: "model",
    bytes: new Uint8Array(data),
    width: info.width,
    height: info.height,
    contentType: "image/jpeg"
  };
}

/** Re-encode a stored variant through the model-jpeg transform — the
 * backfill path for photos processed before the `model` rendition existed.
 * Decodes whatever variant bytes are available (full/card) and produces
 * the exact same provider-conformant rendition `processListingImage` emits. */
export async function modelVariantFromImageBytes(input: Uint8Array): Promise<ProcessedImageVariant> {
  const sharp = await loadSharp();
  const decoded = await sharp(Buffer.from(input), { failOn: "truncated" })
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (!decoded.info.width || !decoded.info.height) {
    throw new Error("Source image could not be decoded.");
  }
  return encodeModelJpeg({ data: decoded.data, width: decoded.info.width, height: decoded.info.height }, 768);
}

export async function processListingImage(input: Uint8Array): Promise<ProcessedImage> {
  if (input.byteLength === 0) throw new Error("Image upload was empty.");
  if (input.byteLength > MAX_INPUT_BYTES) throw new Error("Image uploads are limited to 8 MB.");

  const sharp = await loadSharp();
  let decoded: { data: Buffer; info: sharp.OutputInfo };
  try {
    decoded = await sharp(Buffer.from(input), { failOn: "truncated" })
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw new Error(`Image could not be decoded as a supported photo: ${error instanceof Error ? error.message : String(error)}`);
  }

  const width = decoded.info.width;
  const height = decoded.info.height;
  if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new Error(`Image dimensions ${width}x${height} are outside supported bounds.`);
  }

  const raw = { data: decoded.data, width, height };
  const tiny = await sharp(raw.data, { raw: { width, height, channels: 4 } })
    .resize(100, 100, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const thumbhash = base64Url(rgbaToThumbHash(tiny.info.width, tiny.info.height, new Uint8Array(tiny.data)));
  const dhashPixels = await grayscaleRaw(raw, 9, 8);
  const phashPixels = await grayscaleRaw(raw, 32, 32);
  const variants = await Promise.all([
    encodeVariant(raw, "thumb", 400),
    encodeVariant(raw, "card", 800),
    encodeVariant(raw, "full", 1600),
    encodeModelJpeg(raw, 768)
  ]);

  return {
    width,
    height,
    thumbhash,
    dominantHex: dominantColor(decoded.data, width, height),
    phash: phashFromPixels(phashPixels),
    dhash: dhashFromPixels(dhashPixels, 9, 8),
    variants
  };
}
