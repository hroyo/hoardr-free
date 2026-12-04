#!/usr/bin/env node
// Quick-and-dirty marketing photo curation.
// Scrapes live Craigslist SF free listings, downloads one photo per listing
// into apps/web/public/listings/, and writes a manifest.json there.
// Re-run manually whenever the marketing photos feel stale.
//
// Usage: node apps/web/scripts/curate-marketing-photos.mjs [--max 12]
//
// Workflow: run the scraper, visually curate the best photos, then compress the
// picks for the machine belts (macOS):
//   sips -Z 420 -s format jpeg -s formatOptions 50 <src> --out public/listings/belt/<id>.jpg
// Full-size originals are kept out of the deploy in scripts/listings-archive/ (gitignored).

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "public", "listings");
const SEARCH_URL = "https://sfbay.craigslist.org/search/zip";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36 HoardrDev/0.1";

const maxListings = Number(process.argv.includes("--max") ? process.argv[process.argv.indexOf("--max") + 1] : 12);

function decodeEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (entity, name) => named[name.toLowerCase()] ?? entity);
}

function normalizeText(value) {
  return decodeEntities(value).replace(/\s+/g, " ").trim();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }
  });
  if (!response.ok) throw new Error(`fetch failed: ${response.status} ${url}`);
  return response.text();
}

function parseSearchResults(html) {
  const results = [];
  const pattern = /<li class="cl-static-search-result"[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/li>/g;
  for (const match of html.matchAll(pattern)) {
    const url = decodeEntities(match[1] ?? "");
    const inner = match[2] ?? "";
    const title = normalizeText(inner.match(/<div class="title">([\s\S]*?)<\/div>/)?.[1] ?? "");
    if (!url || !title) continue;
    const location = normalizeText(inner.match(/<div class="location">([\s\S]*?)<\/div>/)?.[1] ?? "");
    results.push({ url, title, location });
  }
  return results;
}

function parseDetail(html) {
  let imageUrls = [];
  const imageListJson = html.match(/var imgList = (\[[\s\S]*?\]);/i)?.[1];
  if (imageListJson) {
    try {
      const parsed = JSON.parse(imageListJson);
      imageUrls = parsed.map((image) => image.url).filter((url) => typeof url === "string");
    } catch {
      imageUrls = [];
    }
  }
  if (imageUrls.length === 0) {
    imageUrls = [...html.matchAll(/https:\/\/images\.craigslist\.org\/[^"'\s<>]+/g)].map((m) => m[0]);
  }
  const postedAt = html.match(/<time[^>]+datetime="([^"]+)"/i)?.[1] ?? null;
  return { imageUrls: [...new Set(imageUrls)], postedAt };
}

function upgradedImageUrl(url) {
  // Craigslist serves multiple sizes by suffix; 1200x900 exists for most modern uploads.
  return url.replace(/_600x450\.jpg$/, "_1200x900.jpg");
}


function jpegSize(buffer) {
  // minimal JPEG SOF parser — returns { width, height } or null
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    const marker = buffer[offset + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    const length = buffer.readUInt16BE(offset + 2);
    offset += 2 + length;
  }
  return null;
}

async function downloadImage(url) {
  const upgraded = upgradedImageUrl(url);
  for (const candidate of [upgraded, url]) {
    const response = await fetch(candidate, { headers: { "user-agent": USER_AGENT } });
    if (response.ok && (response.headers.get("content-type") ?? "").startsWith("image/")) {
      return Buffer.from(await response.arrayBuffer());
    }
  }
  return null;
}

const searchHtml = await fetchText(SEARCH_URL);
const summaries = parseSearchResults(searchHtml).slice(0, maxListings);
if (summaries.length === 0) throw new Error("parsed zero listings from search page");

await mkdir(OUT_DIR, { recursive: true });

const entries = [];
for (const [index, summary] of summaries.entries()) {
  if (index > 0) await delay(150);
  try {
    const detailHtml = await fetchText(summary.url);
    const detail = parseDetail(detailHtml);
    if (detail.imageUrls.length === 0) {
      console.log(`skip (no photos): ${summary.title}`);
      continue;
    }
    const imageBuffer = await downloadImage(detail.imageUrls[0]);
    if (!imageBuffer) {
      console.log(`skip (download failed): ${summary.title}`);
      continue;
    }
    const postId = summary.url.replace(/\/$/, "").split("/").filter(Boolean).at(-1)?.replace(/\.html$/, "") ?? `listing-${index}`;
    const fileName = `${postId}.jpg`;
    await writeFile(join(OUT_DIR, fileName), imageBuffer);
    entries.push({
      id: postId,
      title: summary.title.slice(0, 90),
      ...(summary.location ? { neighborhood: summary.location.slice(0, 60) } : {}),
      image: `/listings/${fileName}`,
      ...(jpegSize(imageBuffer) ?? {}),
      ...(jpegSize(imageBuffer) ? { orientation: jpegSize(imageBuffer).width > jpegSize(imageBuffer).height ? "landscape" : "portrait" } : {}),
      photoCount: detail.imageUrls.length,
      source: "craigslist · sf bay free",
      sourceUrl: summary.url,
      ...(detail.postedAt ? { postedAt: detail.postedAt } : {}),
      curatedAt: new Date().toISOString()
    });
    console.log(`saved: ${fileName} — ${summary.title} (${detail.imageUrls.length} photos)`);
  } catch (error) {
    console.log(`skip (error): ${summary.title} — ${error.message}`);
  }
}

await writeFile(join(OUT_DIR, "manifest.json"), JSON.stringify(entries, null, 2) + "\n");
console.log(`\nwrote ${entries.length} entries to public/listings/manifest.json`);
