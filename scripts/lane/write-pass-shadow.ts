#!/usr/bin/env tsx
// Shadow run of plan 14/15: prototype the deterministic write-pass over the real
// dev corpus and measure whether the facts actually populate as imagined —
// coverage per fact, document fill rate, conditional-question planning effect,
// and cross-checks between parser-verified and system-observed sources.
import postgres from "postgres";
import { resolveAdminScriptLane } from "./script-lane.js";
import { r2StorageFromEnv } from "../../packages/core/src/ports/storage/r2.js";

const { values } = resolveAdminScriptLane();
const sql = postgres(values.DATABASE_URL!, { prepare: false, max: 1 });
const r2 = r2StorageFromEnv(values as never);

// ---------- Pass A: text facts ----------

const SHORTENERS = new Set(["a.co", "amzn.to", "bit.ly", "t.co", "tinyurl.com", "goo.gl", "ow.ly", "is.gd", "rb.gy", "cutt.ly", "shorturl.at", "rebrand.ly"]);
const URL_RE = /(https?:\/\/[^\s<>"')\]]+|mailto:[^\s<>"')\]]+|tel:[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/gi;

type LinkItem = { domain: string; url: string; scheme: string; position: "title" | "description"; isShortener: boolean; isCraigslist: boolean };

function extractLinks(title: string, description: string) {
  const items: LinkItem[] = [];
  const scan = (text: string, position: "title" | "description") => {
    for (const m of text.matchAll(URL_RE)) {
      const url = m[0];
      const scheme = url.startsWith("mailto:") ? "mailto" : url.startsWith("tel:") ? "tel" : url.startsWith("https") ? "https" : "http";
      let domain = url.replace(/^(https?:\/\/|mailto:|tel:)/i, "").split(/[\/?#@:]/)[0]!.toLowerCase().replace(/^www\./, "");
      if (scheme === "mailto" || scheme === "tel") domain = "(contact)";
      items.push({ domain, url: url.slice(0, 300), scheme, position, isShortener: SHORTENERS.has(domain), isCraigslist: domain.endsWith("craigslist.org") });
    }
  };
  scan(title, "title");
  scan(description, "description");
  return {
    count: items.length,
    domains: [...new Set(items.filter((i) => i.scheme !== "mailto" && i.scheme !== "tel").map((i) => i.domain))],
    has_shortener: items.some((i) => i.isShortener),
    has_cl_self_link: items.some((i) => i.isCraigslist),
    has_mailto: items.some((i) => i.scheme === "mailto"),
    has_tel: items.some((i) => i.scheme === "tel"),
    items
  };
}

const BOILERPLATE_PHRASES = [/text\s+show\s+contact\s+info/gi, /show\s+contact\s+info/gi, /do\s+not\s+contact\s+me\s+with\s+unsolicited/gi];
function boilerplateOnly(description: string): boolean {
  let rest = description;
  for (const re of BOILERPLATE_PHRASES) rest = rest.replace(re, " ");
  rest = rest.replace(/[\s\W]+/g, " ").trim();
  return description.trim().length > 0 && rest.length < 15;
}

function extractClaims(title: string, description: string) {
  const text = `${title} ${description}`;
  const qty = text.match(/\b(?:set|pair|lot|box|boxes|bundle|collection)\s+of\s+[^,.;]{2,40}|\b(?:two|three|four|five|six|\d+)\s+(?:chairs?|tables?|pieces|items|boxes|bags)\b/i)?.[0];
  const effort = [...new Set([...text.matchAll(/\b(heavy|stairs?|truck|van|help (?:carry|load|lift)|two people|lifting|bring (?:a |an )?(?:friend|helper|someone)|dolly)\b/gi)].map((m) => m[1].toLowerCase()))];
  const deadline = text.match(/\b(must go|must be gone|moving (?:sale|out)|gone by|pick ?up by|by (?:this )?(?:weekend|tonight|friday|saturday|sunday|monday|tuesday|wednesday|thursday)|asap|today only|first come[,.]?\s*first served?)\b[^,.;]{0,40}/i)?.[0];
  const dims = text.match(/\d+(?:\.\d+)?\s*(?:["'”]\s*(?:x|by)\s*|x\s*)\d+(?:\.\d+)?\s*(?:["'”]|in(?:ches)?)?(?:\s*(?:x|by)\s*\d+(?:\.\d+)?)?/i)?.[0];
  return {
    ask_price_present: /\$\s*\d+/.test(text),
    boilerplate_only: boilerplateOnly(description),
    quantity_hint: qty ?? null,
    effort_hints: effort,
    must_go_by: deadline ?? null,
    dimensions: dims ?? null
  };
}

// ---------- Pass B: page-structure facts from raw capture ----------

function passB(html: string) {
  const imgList = html.match(/var imgList = (\[[\s\S]*?\]);/i)?.[1];
  let photoCountPage: number | null = null;
  if (imgList) { try { photoCountPage = (JSON.parse(imgList) as unknown[]).length; } catch { /* keep null */ } }
  if (photoCountPage === null) photoCountPage = [...html.matchAll(/https:\/\/images\.craigslist\.org\/[^"'\s<>]+/g)].length || 0;

  const mapTag = html.match(/<div id="map"[^>]*>/i)?.[0] ?? "";
  const hasPin = /data-latitude="[^"]+"/i.test(mapTag);
  const mapAddress = /<div class="mapaddress">([\s\S]*?)<\/div>/i.test(html);
  const map_pin = hasPin ? "exact" : mapAddress ? "approx" : "none";

  const replyChannel = /reply-button[^"]*"[^>]*data-href="[^"]*\/reply\//i.test(html) || /\/reply\/[a-z0-9]+/i.test(html);
  const times = [...html.matchAll(/<time[^>]*datetime="([^"]+)"/gi)].map((m) => m[1]);
  const tombstone = /this posting has been deleted|flagged for removal|this posting is being flagged/i.test(html);
  return { photoCountPage, map_pin, replyChannel, postedAtPage: times[0] ?? null, tombstone };
}

// ---------- run ----------

const rows = await sql<Array<{
  id: string; title: string; description: string; status: string;
  neighborhood: string | null; latitude: number | null; longitude: number | null;
  image_keys: string[]; attributes_json: Record<string, unknown>; created_at: string;
}>>`
  select id, title, description, status, neighborhood, latitude, longitude,
         image_keys, attributes_json, created_at::text
  from listings where status = 'ACTIVE' order by created_at desc
`;

console.log(`corpus: ${rows.length} ACTIVE listings\n`);

const coverage = {
  links: 0, shortener: 0, clSelfLink: 0, mailto: 0, tel: 0,
  askPrice: 0, boilerplate: 0, qty: 0, effort: 0, deadline: 0, dims: 0,
  postedAt: 0, cluster: 0
};
const domainCounts = new Map<string, number>();
const conditional = { linkQuestion: 0, skipReachability: 0, boilerplateSkipQuality: 0 };
const samples: Record<string, unknown>[] = [];
const interesting: { id: string; why: string }[] = [];

for (const row of rows) {
  const title = row.title ?? "";
  const description = row.description ?? "";
  const links = extractLinks(title, description);
  const claims = extractClaims(title, description);
  const attrs = row.attributes_json ?? {};
  const postedAt = typeof attrs.sourcePostedAt === "string" ? attrs.sourcePostedAt : null;
  const photoCount = Array.isArray(row.image_keys) ? row.image_keys.length : 0;
  const clusterId = typeof attrs.clusterId === "string" ? attrs.clusterId : null;
  const ageHours = postedAt ? Math.round((Date.parse(row.created_at) - Date.parse(postedAt)) / 3.6e6) : null;

  const doc = {
    listing: { title, description },
    post: { source: attrs.sourceKind ?? "unknown", posted_at: postedAt, age_hours: ageHours, neighborhood: row.neighborhood },
    media: { photo_count: photoCount, photos: row.image_keys?.slice(0, 3) },
    links: { count: links.count, domains: links.domains, has_shortener: links.has_shortener, has_cl_self_link: links.has_cl_self_link, has_mailto: links.has_mailto, has_tel: links.has_tel },
    claims,
    dedupe: { cluster_size: clusterId ? "attached" : null, prior_verdict: null }
  };

  if (links.count > 0) coverage.links++;
  if (links.has_shortener) coverage.shortener++;
  if (links.has_cl_self_link) coverage.clSelfLink++;
  if (links.has_mailto) coverage.mailto++;
  if (links.has_tel) coverage.tel++;
  for (const d of links.domains) domainCounts.set(d, (domainCounts.get(d) ?? 0) + 1);
  if (claims.ask_price_present) coverage.askPrice++;
  if (claims.boilerplate_only) coverage.boilerplate++;
  if (claims.quantity_hint) coverage.qty++;
  if (claims.effort_hints.length) coverage.effort++;
  if (claims.must_go_by) coverage.deadline++;
  if (claims.dimensions) coverage.dims++;
  if (postedAt) coverage.postedAt++;
  if (clusterId) coverage.cluster++;

  if (links.count > 0) conditional.linkQuestion++;
  if (claims.boilerplate_only) conditional.boilerplateSkipQuality++;

  if (links.has_shortener || claims.boilerplate_only || links.count > 5 || claims.ask_price_present)
    interesting.push({ id: row.id.slice(0, 18), why: [links.has_shortener && "shortener", claims.boilerplate_only && "boilerplate", links.count > 5 && `${links.count} links`, claims.ask_price_present && "$ in free post"].filter(Boolean).join(",") });

  if (samples.length < 2 && links.count >= 2) { samples.push({ _id: row.id.slice(0, 18), doc, linkItems: links.items }); }
  if (samples.length === 2 && !claims.boilerplate_only) samples.push({ _id: row.id.slice(0, 18), doc });
}

const n = rows.length;
const pct = (x: number) => `${((x / n) * 100).toFixed(1)}%`;
console.log("== PASS A coverage (text facts, whole corpus) ==");
console.log(`links>0              ${coverage.links}  (${pct(coverage.links)})`);
console.log(`  has_shortener      ${coverage.shortener}  (${pct(coverage.shortener)})`);
console.log(`  has_cl_self_link   ${coverage.clSelfLink}`);
console.log(`  has_mailto         ${coverage.mailto}   has_tel ${coverage.tel}`);
console.log(`ask_price_present    ${coverage.askPrice}  (${pct(coverage.askPrice)})`);
console.log(`boilerplate_only     ${coverage.boilerplate}  (${pct(coverage.boilerplate)})`);
console.log(`quantity_hint        ${coverage.qty}  (${pct(coverage.qty)})`);
console.log(`effort_hints         ${coverage.effort}  (${pct(coverage.effort)})`);
console.log(`must_go_by           ${coverage.deadline}  (${pct(coverage.deadline)})`);
console.log(`dimensions           ${coverage.dims}  (${pct(coverage.dims)})`);
console.log(`posted_at (system)   ${coverage.postedAt}  (${pct(coverage.postedAt)})`);
console.log(`cluster attached     ${coverage.cluster}  (${pct(coverage.cluster)})`);

console.log("\n== top link domains ==");
for (const [d, c] of [...domainCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${c.toString().padStart(4)}  ${d}`);

console.log("\n== questions = f(facts) simulation ==");
console.log(`link-legitimacy Noul would fire: ${conditional.linkQuestion} listings`);
console.log(`quality questions skipped (boilerplate): ${conditional.boilerplateSkipQuality}`);

// ---------- Pass B on R2 sample ----------

const sampleRows = rows.filter((r) => typeof r.attributes_json?.rawCaptureObjectKey === "string").slice(0, 120);
const bStats = { fetched: 0, reply: 0, exact: 0, approx: 0, none: 0, pagePostedAt: 0, tombstone: 0, photoDivergence: 0, timeDivergence: 0 };

for (const row of sampleRows) {
  const key = row.attributes_json!.rawCaptureObjectKey as string;
  const bytes = await r2.getObject(key);
  if (!bytes) continue;
  bStats.fetched++;
  const html = Buffer.from(bytes).toString("utf8");
  const b = passB(html);
  if (b.replyChannel) bStats.reply++;
  if (b.map_pin === "exact") bStats.exact++;
  else if (b.map_pin === "approx") bStats.approx++;
  else bStats.none++;
  if (b.postedAtPage) bStats.pagePostedAt++;
  if (b.tombstone) bStats.tombstone++;
  const dbCount = Array.isArray(row.image_keys) ? row.image_keys.length : 0;
  if (b.photoCountPage !== null && b.photoCountPage !== dbCount) bStats.photoDivergence++;
  const attrPosted = typeof row.attributes_json!.sourcePostedAt === "string" ? row.attributes_json!.sourcePostedAt : null;
  if (b.postedAtPage && attrPosted && Math.abs(Date.parse(b.postedAtPage) - Date.parse(attrPosted)) > 60_000) bStats.timeDivergence++;
}

console.log(`\n== PASS B coverage (page structure, ${bStats.fetched} raw captures fetched) ==`);
console.log(`reply_channel        ${bStats.reply}  (${((bStats.reply / bStats.fetched) * 100).toFixed(1)}%)`);
console.log(`map_pin exact        ${bStats.exact}   approx ${bStats.approx}   none ${bStats.none}`);
console.log(`posted_at on page    ${bStats.pagePostedAt}  (${((bStats.pagePostedAt / bStats.fetched) * 100).toFixed(1)}%)`);
console.log(`tombstone (should be 0 — ACTIVE only)  ${bStats.tombstone}`);
console.log(`photo count divergence page-vs-db      ${bStats.photoDivergence}`);
console.log(`posted_at divergence page-vs-attr      ${bStats.timeDivergence}`);

console.log("\n== sample HoardrListing documents ==");
for (const s of samples) console.log(JSON.stringify(s, null, 2));

console.log("\n== interesting listings (facts that change meaning) ==");
for (const i of interesting.slice(0, 20)) console.log(`  ${i.id}  ${i.why}`);
console.log(`  … ${interesting.length} total`);

await sql.end();
