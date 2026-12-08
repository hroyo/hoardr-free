#!/usr/bin/env tsx
// A/B/C/D ablation: does the parsed HoardrListing document beat raw text and
// just-an-image as decision-model state? Same listings, same Jev questions,
// four state conditions: RAW text | IMG only | DOC json | DOC+IMG.
// Usage: AI_GATEWAY_API_KEY=… npx tsx scripts/lane/jev-ablation.ts
import postgres from "postgres";
import { experimental_decide as decide } from "ai";
import { resolveAdminScriptLane } from "../../scripts/lane/script-lane.js";
import { r2StorageFromEnv } from "../core/src/ports/storage/r2.js";

const { values, env } = resolveAdminScriptLane();
if (!env.AI_GATEWAY_API_KEY) throw new Error("AI_GATEWAY_API_KEY required in env or lane env");
process.env.AI_GATEWAY_API_KEY = env.AI_GATEWAY_API_KEY;
const sql = postgres(values.DATABASE_URL!, { prepare: false, max: 1 });
const r2 = r2StorageFromEnv({ ...values, ...process.env } as never);
const MODEL = "typesafe-ai/jev-1.14.0";

const SHORTENERS = new Set(["a.co", "amzn.to", "bit.ly", "t.co", "tinyurl.com", "goo.gl", "ow.ly", "is.gd", "rb.gy", "cutt.ly"]);
const URL_RE = /(https?:\/\/[^\s<>"')\]]+|mailto:[^\s<>"')\]]+|tel:[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/gi;
const B = [/text\s+show\s+contact\s+info/gi, /show\s+contact\s+info/gi];

function links(title: string, desc: string) {
  const items: { domain: string; isShortener: boolean; isCraigslist: boolean; scheme: string }[] = [];
  for (const m of `${title} ${desc}`.matchAll(URL_RE)) {
    const url = m[0];
    const scheme = url.startsWith("mailto:") ? "mailto" : url.startsWith("tel:") ? "tel" : "https";
    const domain = url.replace(/^(https?:\/\/|mailto:|tel:)/i, "").split(/[\/?#@:]/)[0]!.toLowerCase().replace(/^www\./, "");
    items.push({ domain: domain || "(contact)", scheme, isShortener: SHORTENERS.has(domain), isCraigslist: domain.endsWith("craigslist.org") });
  }
  return {
    count: items.length,
    domains: [...new Set(items.filter((i) => i.scheme === "https").map((i) => i.domain))],
    has_shortener: items.some((i) => i.isShortener),
    has_cl_self_link: items.some((i) => i.isCraigslist),
    has_mailto: items.some((i) => i.scheme === "mailto"),
    has_tel: items.some((i) => i.scheme === "tel")
  };
}

function claims(title: string, desc: string) {
  const text = `${title} ${desc}`;
  let rest = desc;
  for (const re of B) rest = rest.replace(re, " ");
  return {
    ask_price_present: /\$\s*\d+/.test(text),
    boilerplate_only: rest.replace(/[\s\W]+/g, " ").trim().length < 15 && desc.trim().length > 0,
    description_length: desc.trim().length,
    effort_hints: [...new Set([...text.matchAll(/\b(heavy|stairs?|truck|help (?:carry|load|lift)|two people|lifting|dolly)\b/gi)].map((m) => m[1].toLowerCase()))],
    must_go_by: text.match(/\b(must go|gone by|pick ?up by|by (?:this )?(?:weekend|tonight|friday|saturday|sunday)|asap|today only|first come[,.]?\s*first served?)\b[^,.;]{0,40}/i)?.[0] ?? null,
    dimensions: text.match(/\d+(?:\.\d+)?\s*(?:["'”]\s*(?:x|by)\s*|x\s*)\d+(?:\.\d+)?\s*(?:["'”]|in(?:ches)?)?/i)?.[0] ?? null
  };
}

// ~12 listings sampled by fact dimension so every document field gets exercised:
// links / thin+terse / claims-bearing / curb-alert, plus the two anchor ids.
const rows = await sql<Array<{ id: string; title: string; description: string; image_keys: string[]; attributes_json: any; neighborhood: string | null; latitude: number | null; created_at: string }>>`
  with s as (
    (select id from listings
    where attributes_json ? 'rawCaptureObjectKey' and jsonb_array_length(coalesce(image_keys,'[]'::jsonb)) > 0
      and description ~ 'https?://' order by id limit 3)
    union all (select id from listings
    where attributes_json ? 'rawCaptureObjectKey' and jsonb_array_length(coalesce(image_keys,'[]'::jsonb)) > 0
      and length(trim(coalesce(description,''))) < 40 and description !~ 'https?://' order by id desc limit 3)
    union all (select id from listings
    where attributes_json ? 'rawCaptureObjectKey' and jsonb_array_length(coalesce(image_keys,'[]'::jsonb)) > 0
      and description ~* 'must go|stairs|heavy|truck' order by id limit 3)
    union all (select id from listings
    where attributes_json ? 'rawCaptureObjectKey' and jsonb_array_length(coalesce(image_keys,'[]'::jsonb)) > 0
      and description ~* 'curb alert' order by id limit 3)
    union all (select id from listings where id in (
      'lst_e69756ea-0e89-46a1-b653-721598692e52',
      'lst_e7196134-ec68-4a30-9c53-a8ba63300f55'))
  )
  select distinct on (l.id) l.id, l.title, l.description, l.image_keys,
    l.attributes_json, l.neighborhood, l.latitude, l.created_at::text
  from listings l join s on s.id = l.id order by l.id
`;

const questions = {
  // IMAGE questions — pixels should dominate
  item_kind: {
    type: "choice",
    instructions: "What kind of item is being offered?",
    criteria: {
      furniture: "A piece of furniture: sofa, table, crib, dresser, chair, shelf.",
      appliance: "A home appliance: blender, microwave, fridge, washer, purifier.",
      electronics: "Consumer electronics: camera, tv, monitor, phone, adapter.",
      baby_gear: "Equipment for babies or toddlers: crib, stroller, car seat.",
      animal: "A living animal being offered for adoption or sale.",
      materials: "Building or garden materials: wood, soil, pavers, plants.",
      other: "None of the above describe it."
    }
  },
  item_condition: {
    type: "score",
    instructions: "Rate the condition of the item itself, from any visible or described evidence.",
    criteria: [
      "trash — damaged, incomplete, or not worth taking",
      "rough — heavy wear, stains, missing parts; usable with effort",
      "usable — ordinary used condition, works as-is",
      "good — light wear, clean, ready to use",
      "like-new — near mint, boxed, or barely used"
    ]
  },
  // CONTEXT questions — pixels can't carry these
  scam_or_commercial: { type: "boolean", instructions: "This listing is likely a scam, spam, or a commercial business advertising rather than an individual giving away household goods." },
  offers_live_animal: { type: "boolean", instructions: "The listing offers a living animal." },
  links_support_item: { type: "boolean", instructions: "Any links in the listing support the item's legitimacy (e.g. product pages, manuals) rather than signaling spam." },
  actionable: { type: "boolean", instructions: "A recipient has enough information to decide whether they want this and arrange a pickup." },
  // SYNTHESIS
  worth_alerting: { type: "boolean", instructions: "This is a desirable free item worth alerting an interested recipient about." }
} as const;

async function firstPhoto(attrs: Record<string, unknown>): Promise<{ bytes: Uint8Array; mediaType: string } | undefined> {
  // Our R2 copies are webp (unsupported by the decision model); pull the
  // original images.craigslist.org jpeg out of the raw detail-page capture.
  const key = attrs.rawCaptureObjectKey;
  if (typeof key !== "string") return undefined;
  try {
    const htmlBytes = await r2.getObject(key);
    if (!htmlBytes) return undefined;
    const html = Buffer.from(htmlBytes).toString("utf8");
    const url = html.match(/https:\/\/images\.craigslist\.org\/[^"'\s<>]+(?:600x450|1200x900|50x50c)\.(?:jpg|jpeg|png)/i)?.[0]
      ?? html.match(/https:\/\/images\.craigslist\.org\/[^"'\s<>]+\.(?:jpg|jpeg|png)/i)?.[0];
    if (!url) return undefined;
    const res = await fetch(url);
    if (!res.ok) return undefined;
    return { bytes: new Uint8Array(await res.arrayBuffer()), mediaType: res.headers.get("content-type") ?? "image/jpeg" };
  } catch {
    return undefined;
  }
}

const report: Record<string, Record<string, Record<string, unknown>>> = {};
const sharpness: Record<string, number[]> = { "RAW:image": [], "IMG:image": [], "DOC:image": [], "DOCIMG:image": [], "RAW:context": [], "IMG:context": [], "DOC:context": [], "DOCIMG:context": [] };
const perQ: Record<string, Record<string, number[]>> = {}; // question -> condition -> values (bool prob | score | choice top-p)

for (const row of rows) {
  const title = row.title ?? "";
  const description = row.description ?? "";
  const attrs = row.attributes_json ?? {};
  const doc = {
    listing: { title, description },
    post: {
      source: attrs.sourceKind ?? "craigslist",
      posted_at: attrs.sourcePostedAt ?? null,
      age_hours: attrs.sourcePostedAt ? Math.round((Date.parse(row.created_at) - Date.parse(attrs.sourcePostedAt)) / 3.6e6) : null,
      neighborhood: row.neighborhood
    },
    media: { photo_count: row.image_keys?.length ?? 0 },
    links: links(title, description),
    claims: claims(title, description),
    contact: { reply_channel: true, map_pin: row.latitude === null ? "none" : "exact", curb_alert: /curb alert/i.test(description) },
    dedupe: { cluster_size: null, prior_verdict: null }
  };
  const photo = await firstPhoto(row.attributes_json ?? {});

  const conds: Record<string, { type: string; value?: unknown; text?: string; data?: Uint8Array; mediaType?: string }[]> = {
    RAW: [{ type: "text", text: `title: ${title}` }, { type: "text", text: `description: ${description}` }],
    IMG: photo ? [{ type: "file", data: photo.bytes, mediaType: photo.mediaType }] : [],
    DOC: [{ type: "json", value: doc }],
    DOCIMG: photo ? [{ type: "json", value: doc }, { type: "file", data: photo.bytes, mediaType: photo.mediaType }] : [{ type: "json", value: doc }]
  };

  const key = `${row.id.slice(0, 18)} "${title.slice(0, 40)}"`;
  report[key] = {};
  console.log(`\n### ${key}`);
  for (const [cond, state] of Object.entries(conds)) {
    if (state.length === 0) { console.log(`  ${cond}: skipped (no photo)`); continue; }
    try {
      const result = await decide({ model: MODEL, state: state as never, questions: questions as never });
      report[key][cond] = result.answers as never;
      for (const [q, a] of Object.entries(result.answers) as [string, any][]) {
        (perQ[q] ??= { RAW: [], IMG: [], DOC: [], DOCIMG: [] });
        const v = a.type === "boolean" ? a.probability : a.type === "score" ? a.score : a.type === "choice" && a.probabilities ? Math.max(...Object.values(a.probabilities) as number[]) : null;
        if (v !== null) perQ[q][cond].push(v);
      }
      const bools = Object.entries(result.answers).filter(([q, a]: [string, any]) => a.type === "boolean" && q !== "worth_alerting");
      const imgQ = bools.filter(([q]) => q === "offers_live_animal").map(([, a]: any) => Math.abs(a.probability - 0.5));
      const ctxQ = bools.filter(([q]) => q !== "offers_live_animal").map(([, a]: any) => Math.abs(a.probability - 0.5));
      if (imgQ.length) sharpness[`${cond}:image`].push(imgQ.reduce((s, v) => s + v, 0) / imgQ.length);
      if (ctxQ.length) sharpness[`${cond}:context`].push(ctxQ.reduce((s, v) => s + v, 0) / ctxQ.length);
      console.log(`  ${cond}:`, JSON.stringify(Object.fromEntries(Object.entries(result.answers).map(([q, a]: [string, any]) => [q,
        a.type === "choice" ? `${a.choice}${a.probabilities ? ` (${Math.max(...Object.values(a.probabilities)).toFixed(2)})` : ""}`
          : a.type === "score" ? `score=${a.score}${a.probabilities ? ` p=${JSON.stringify(a.probabilities)}` : ""}`
            : a.type === "boolean" ? a.probability.toFixed(2)
              : a]))));
      if (result.usage) console.log(`      tokens in=${result.usage.inputTokens} out=${result.usage.outputTokens ?? 0}`);
    } catch (e) {
      console.log(`  ${cond}: ERROR ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    }
  }
}

console.log("\n===== PER-QUESTION MEANS (bool=prob, score=0-4, choice=top-p) =====");
const conds4 = ["RAW", "IMG", "DOC", "DOCIMG"];
console.log(`  ${"question".padEnd(22)} ${conds4.map((c) => c.padStart(8)).join(" ")}`);
for (const [q, byC] of Object.entries(perQ)) {
  const cells = conds4.map((c) => {
    const arr = byC[c] ?? [];
    return arr.length ? (arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2).padStart(8) : "     n/a";
  });
  console.log(`  ${q.padEnd(22)} ${cells.join(" ")}`);
}
console.log("\n===== SHARPNESS (mean |p-0.5| over boolean answers; higher = more decisive) =====");
for (const [c, arr] of Object.entries(sharpness)) {
  if (arr.length) console.log(`  ${c}: ${(arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(3)} over ${arr.length} listings`);
}
await sql.end();
