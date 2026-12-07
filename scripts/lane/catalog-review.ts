#!/usr/bin/env tsx
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import postgres from "postgres";
import { redactPii } from "../../packages/core/src/domains/supply/pii.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const root = process.cwd();

function numberArg(name: string, fallback: number, min: number, max: number): number {
  const prefix = `--${name}=`;
  const raw = args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  const value = Number(raw ?? fallback);
  if (!Number.isFinite(value)) throw new Error(`--${name} must be a finite number.`);
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function stringArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function configuredWebBaseUrl(): string | undefined {
  const explicit = stringArg("web-base-url");
  if (explicit) return explicit.replace(/\/+$/, "");
  const candidates = [
    values.NEXT_PUBLIC_WEB_APP_URL,
    ...(values.WEB_APP_ORIGINS ?? "").split(",")
  ].map((value) => value?.trim()).filter((value): value is string => Boolean(value));
  return candidates.find((value) => value.startsWith("https://"))?.replace(/\/+$/, "");
}

const limit = numberArg("limit", 18, 1, 60);
const perCategory = numberArg("per-category", 2, 1, 8);
const expiresInSeconds = numberArg("photo-url-seconds", 60 * 60 * 24, 300, 60 * 60 * 24 * 7);
const categoryFilter = stringArg("category");
const verdictFilter = stringArg("verdict");
const outFile = stringArg("out") ?? join("artifacts", `catalog-review-${lane}.html`);

const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
for (const key of ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) {
  if (!values[key] || values[key]?.includes("replace-")) throw new Error(`${key} is required in env/${lane}.env to sign review photo URLs.`);
}

type JsonValue = unknown;

type ReviewRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  neighborhood: string | null;
  source_category: string | null;
  canonical_category: string | null;
  subcategory: string | null;
  attrs: JsonValue;
  catalog_projection: JsonValue;
  attributes_json: JsonValue;
  last_seen_at: Date | string;
  updated_at: Date | string;
  verdict: string | null;
  confidence: number | null;
  condition_grade: string | null;
  fair_value_low_cents: number | null;
  fair_value_high_cents: number | null;
  worth_explanation: string | null;
  model_cost_micros: number | null;
  verdict_created_at: Date | string | null;
  veto_reasons: JsonValue;
  evidence_refs: JsonValue;
};

type PhotoRow = {
  listing_id: string;
  id: string;
  position: number;
  dominant_hex: string | null;
  variants_json: JsonValue;
};

type PhotoView = { url: string; label: string; dominantHex?: string };

function jsonObject(value: JsonValue | undefined): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return value;
}

function jsonArray(value: JsonValue | undefined): unknown[] {
  if (!value) return [];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function iso(value: Date | string | null | undefined): string {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function money(cents: number | null): string {
  if (cents === null || cents === undefined) return "—";
  return `$${Math.round(cents / 100)}`;
}

function compact(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function chooseBalancedRows(rows: ReviewRow[]): ReviewRow[] {
  const chosen: ReviewRow[] = [];
  const chosenIds = new Set<string>();
  const counts = new Map<string, number>();
  const verdictOrder = ["reject", "needs_review", "keeper", "unjudged"];
  const groups = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const verdict = row.verdict ?? "unjudged";
    const group = groups.get(verdict) ?? [];
    group.push(row);
    groups.set(verdict, group);
  }

  // Round-robin verdict classes first. False rejects and false keepers have
  // opposite costs, so a useful review worksheet must not become a keeper-only
  // sample merely because keepers are the rows most recently touched.
  for (;;) {
    if (chosen.length >= limit) return chosen;
    let added = false;
    for (const verdict of verdictOrder) {
      const group = groups.get(verdict) ?? [];
      const row = group.find((candidate) => {
        if (chosenIds.has(candidate.id)) return false;
        const category = candidate.canonical_category ?? "uncategorized";
        return (counts.get(category) ?? 0) < perCategory;
      });
      if (!row) continue;
      const category = row.canonical_category ?? "uncategorized";
      counts.set(category, (counts.get(category) ?? 0) + 1);
      chosen.push(row);
      chosenIds.add(row.id);
      added = true;
      if (chosen.length >= limit) return chosen;
    }
    if (!added) break;
  }

  for (const row of rows) {
    if (chosen.length >= limit) break;
    if (chosenIds.has(row.id)) continue;
    chosen.push(row);
    chosenIds.add(row.id);
  }
  return chosen;
}

function sourceUrl(attributes: Record<string, unknown>): string | undefined {
  for (const key of ["sourceUrl", "source_url", "url"]) {
    const value = attributes[key];
    if (typeof value === "string" && /^https?:\/\//.test(value)) return value;
  }
  return undefined;
}

function sourceName(attributes: Record<string, unknown>): string {
  const value = attributes.sourceName ?? attributes.sourceKind;
  return typeof value === "string" ? value : "source";
}

function photoVariant(variants: Record<string, unknown>): { key: string; label: string } | undefined {
  for (const label of ["card", "full", "thumb"]) {
    const variant = variants[label];
    if (!variant || typeof variant !== "object" || Array.isArray(variant)) continue;
    const key = (variant as Record<string, unknown>).key;
    if (typeof key === "string" && key.length > 0) return { key, label };
  }
  return undefined;
}

function renderKeyValues(value: Record<string, unknown>): string {
  const entries = Object.entries(value);
  if (entries.length === 0) return '<span class="muted">none extracted</span>';
  return entries.map(([key, entry]) => `<div class="kv"><span>${escapeHtml(key)}</span><strong>${escapeHtml(compact(entry))}</strong></div>`).join("");
}

function renderList(value: unknown[]): string {
  return value.length === 0 ? '<span class="muted">none</span>' : value.map((entry) => `<code>${escapeHtml(compact(entry))}</code>`).join(" ");
}

function rowHtml(row: ReviewRow, photos: PhotoView[], webBaseUrl: string | undefined): string {
  const attrs = jsonObject(row.attrs);
  const projection = jsonObject(row.catalog_projection);
  const projectionValue = jsonObject(projection.value as Record<string, unknown> | string | null);
  const composition = jsonObject(projection.composition as Record<string, unknown> | string | null);
  const attributes = jsonObject(row.attributes_json);
  const originalUrl = sourceUrl(attributes);
  const hoardrUrl = webBaseUrl ? `${webBaseUrl}/listing/${encodeURIComponent(row.id)}` : undefined;
  const verdict = row.verdict ?? "unjudged";
  const description = redactPii(row.description ?? "");
  const vetoReasons = jsonArray(row.veto_reasons);
  const evidenceRefs = jsonArray(row.evidence_refs);
  const id = escapeHtml(row.id);
  const photoHtml = photos.length === 0
    ? '<div class="no-photo">no photo evidence</div>'
    : photos.map((photo) => `<a href="${escapeHtml(photo.url)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(photo.url)}" alt="photo evidence for ${escapeHtml(row.title)}" loading="lazy" /></a>`).join("");

  return `<article class="card" data-listing-card="${id}">
    <header>
      <div>
        <div class="eyebrow">${escapeHtml(verdict)} · ${escapeHtml(row.status)} · confidence ${row.confidence ?? "—"}</div>
        <h2>${escapeHtml(row.title)}</h2>
        <div class="muted small">${id} · updated ${escapeHtml(iso(row.updated_at))}</div>
      </div>
      <div class="links">
        ${row.status === "ACTIVE" && hoardrUrl ? `<a href="${escapeHtml(hoardrUrl)}" target="_blank" rel="noreferrer">Hoardr web</a>` : `<span class="muted small">not public · ${escapeHtml(row.status)}</span>`}
        ${originalUrl ? `<a href="${escapeHtml(originalUrl)}" target="_blank" rel="noreferrer">original ${escapeHtml(sourceName(attributes))}</a>` : ""}
      </div>
    </header>
    <div class="photos">${photoHtml}</div>
    <div class="grid">
      <section>
        <h3>Source evidence</h3>
        <div class="kv"><span>neighborhood</span><strong>${escapeHtml(row.neighborhood ?? "not listed")}</strong></div>
        <div class="kv"><span>source category</span><strong>${escapeHtml(row.source_category ?? "uncategorized")}</strong></div>
        <details><summary>description</summary><p>${escapeHtml(description)}</p></details>
      </section>
      <section>
        <h3>Judge verdict</h3>
        <div class="kv"><span>verdict</span><strong>${escapeHtml(verdict)}</strong></div>
        <div class="kv"><span>condition</span><strong>${escapeHtml(row.condition_grade ?? "unknown")}</strong></div>
        <div class="kv"><span>fair value</span><strong>${money(row.fair_value_low_cents)}–${money(row.fair_value_high_cents)}</strong></div>
        <div class="kv"><span>model cost</span><strong>${row.model_cost_micros ?? 0} micros</strong></div>
        <p class="explain">${escapeHtml(row.worth_explanation ?? "no explanation")}</p>
        <details><summary>receipt signals</summary><h4>vetoes</h4>${renderList(vetoReasons)}<h4>evidence refs</h4>${renderList(evidenceRefs)}</details>
      </section>
      <section>
        <h3>Catalog extraction</h3>
        <div class="kv"><span>canonical</span><strong>${escapeHtml(row.canonical_category ?? "—")}</strong></div>
        <div class="kv"><span>subcategory</span><strong>${escapeHtml(row.subcategory ?? "—")}</strong></div>
        <div class="kv"><span>item type</span><strong>${escapeHtml(compact(projection.itemType))}</strong></div>
        <h4>attrs</h4>
        ${renderKeyValues(attrs)}
      </section>
      <section>
        <h3>Projection</h3>
        ${renderKeyValues(projectionValue)}
        <h4>bundle affinity</h4>
        ${renderList(Array.isArray(composition.bundleAffinityKeys) ? composition.bundleAffinityKeys : [])}
      </section>
    </div>
    <section class="review" data-review-for="${id}">
      <h3>Human review</h3>
      <label>extraction
        <select data-field="extraction">
          <option value="">unreviewed</option>
          <option value="correct">correct</option>
          <option value="incomplete-harmless">incomplete but harmless</option>
          <option value="materially-wrong">materially wrong</option>
          <option value="unclear">unclear</option>
        </select>
      </label>
      <label>judge decision
        <select data-field="judgment">
          <option value="">unreviewed</option>
          <option value="agree">agree</option>
          <option value="false-keeper">false keeper</option>
          <option value="false-reject">false reject</option>
          <option value="limbo-reasonable">needs_review limbo reasonable</option>
          <option value="unclear">unclear</option>
        </select>
      </label>
      <label>notes<textarea rows="2" data-field="notes" placeholder="what is wrong or missing?"></textarea></label>
    </section>
  </article>`;
}

function htmlDocument(rows: ReviewRow[], photoMap: Map<string, PhotoView[]>, warnings: string[], webBaseUrl: string | undefined): string {
  const cards = rows.map((row) => rowHtml(row, photoMap.get(row.id) ?? [], webBaseUrl)).join("\n");
  const generatedAt = new Date().toISOString();
  const categories = [...new Set(rows.map((row) => row.canonical_category ?? "uncategorized"))].sort();
  const verdictCounts = rows.reduce<Record<string, number>>((acc, row) => {
    const key = row.verdict ?? "unjudged";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hoardr catalog truth review — ${escapeHtml(lane)}</title>
<style>
:root { color-scheme: dark; --bg:#0b0d0b; --panel:#151815; --panel2:#1d211d; --ink:#f2f0e8; --muted:#a7ada4; --green:#9fe870; --cyan:#7dd7e8; --red:#ff8078; --line:#30362f; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
main { max-width:1180px; margin:0 auto; padding:28px 18px 60px; }
h1 { margin:0 0 8px; font-size:32px; letter-spacing:-0.04em; }
h2 { margin:4px 0 4px; font-size:23px; line-height:1.1; letter-spacing:-0.025em; }
h3 { margin:0 0 10px; font-size:13px; text-transform:uppercase; letter-spacing:.08em; color:var(--cyan); }
h4 { margin:12px 0 6px; font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.08em; }
a { color:var(--cyan); }
code { background:#0f120f; border:1px solid var(--line); border-radius:5px; padding:2px 5px; color:var(--green); }
.notice,.warning { border:1px solid var(--line); background:var(--panel); border-radius:12px; padding:14px 16px; margin:14px 0; }
.warning { border-color:#705333; color:#ffd39a; }
.summary { display:flex; flex-wrap:wrap; gap:8px; margin:14px 0 22px; }
.pill { border:1px solid var(--line); background:var(--panel2); padding:6px 9px; border-radius:999px; color:var(--muted); }
.card { background:var(--panel); border:1px solid var(--line); border-radius:16px; padding:18px; margin:22px 0; box-shadow:0 12px 34px rgb(0 0 0 / .2); }
.card header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
.links { display:flex; flex-direction:column; gap:6px; text-align:right; white-space:nowrap; }
.eyebrow { color:var(--green); font-weight:750; text-transform:uppercase; font-size:12px; letter-spacing:.08em; }
.muted { color:var(--muted); }
.small { font-size:12px; }
.photos { display:flex; gap:10px; overflow-x:auto; margin:15px 0; }
.photos img { width:220px; height:150px; object-fit:cover; border-radius:10px; background:var(--panel2); border:1px solid var(--line); display:block; }
.no-photo { color:var(--muted); border:1px dashed var(--line); border-radius:10px; padding:18px; width:100%; }
.grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; }
section { background:var(--panel2); border:1px solid var(--line); border-radius:12px; padding:13px; }
.kv { display:grid; grid-template-columns:minmax(110px,.75fr) minmax(0,1.4fr); gap:10px; padding:6px 0; border-bottom:1px solid rgb(255 255 255 / .055); }
.kv:last-child { border-bottom:0; }
.kv span { color:var(--muted); }
.kv strong { font-weight:600; overflow-wrap:anywhere; }
.explain { color:var(--ink); background:#101410; padding:9px; border-radius:8px; }
details { color:var(--muted); }
details p { white-space:pre-wrap; color:var(--ink); }
.review { margin-top:14px; display:grid; grid-template-columns:180px 190px 1fr; gap:12px; align-items:end; border-color:#36543a; }
.review h3 { grid-column:1 / -1; margin-bottom:-4px; color:var(--green); }
label { display:grid; gap:5px; color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.06em; }
select,textarea { width:100%; border:1px solid var(--line); border-radius:8px; background:#0e110e; color:var(--ink); padding:8px; font:inherit; text-transform:none; letter-spacing:0; }
textarea { resize:vertical; min-height:44px; }
button { border:1px solid #42633f; background:#1f351f; color:var(--green); padding:9px 12px; border-radius:9px; font-weight:750; cursor:pointer; }
@media (max-width:850px) { .grid,.review { grid-template-columns:1fr; } .card header { display:block; } .links { text-align:left; flex-direction:row; flex-wrap:wrap; margin-top:8px; } }
</style>
</head>
<body><main>
<h1>Hoardr catalog truth review</h1>
<div class="muted">lane <strong>${escapeHtml(lane)}</strong> · generated ${escapeHtml(generatedAt)} · ${rows.length} listings</div>
<div class="notice"><strong>How to review:</strong> compare the source evidence and photos with the judge decision and extracted catalog fields. For each card choose an extraction assessment, a judge-decision assessment, and write the shortest useful note. Entries save in this browser's local storage. Use “copy review JSON” when finished and paste the result back to the agent.</div>
<div class="warning"><strong>Internal artifact:</strong> contains temporary signed photo URLs and operational detail. It is generated under gitignored <code>artifacts/</code>; do not commit or share it broadly.</div>
${warnings.length > 0 ? `<div class="warning"><strong>Generation warnings</strong><ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
<div class="summary">
  ${Object.entries(verdictCounts).map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`).join("")}
  ${categories.map((category) => `<span class="pill">${escapeHtml(category)}</span>`).join("")}
</div>
<button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span>
${cards}
</main>
<script>
(() => {
  const storageKey = ${JSON.stringify(`hoardr-catalog-review-${lane}`)};
  const read = () => { try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { return {}; } };
  const write = (state) => localStorage.setItem(storageKey, JSON.stringify(state));
  const state = read();
  for (const section of document.querySelectorAll("[data-review-for]")) {
    const id = section.getAttribute("data-review-for");
    const existing = state[id] || {};
    for (const field of section.querySelectorAll("[data-field]")) {
      const name = field.getAttribute("data-field");
      if (existing[name]) field.value = existing[name];
      field.addEventListener("input", () => {
        const current = read();
        current[id] = { ...(current[id] || {}), [name]: field.value, reviewedAt: new Date().toISOString() };
        write(current);
      });
    }
  }
  document.getElementById("exportReview").addEventListener("click", async () => {
    const payload = JSON.stringify({ lane: ${JSON.stringify(lane)}, generatedAt: ${JSON.stringify(generatedAt)}, reviews: read() }, null, 2);
    const status = document.getElementById("exportStatus");
    try {
      if (!navigator.clipboard) throw new Error("clipboard API unavailable");
      await navigator.clipboard.writeText(payload);
      status.textContent = "copied";
    } catch {
      const scratch = document.createElement("textarea");
      scratch.value = payload;
      document.body.appendChild(scratch);
      scratch.select();
      const copied = document.execCommand("copy");
      scratch.remove();
      status.textContent = copied ? "copied" : "copy failed — select console/manual export";
    }
  });
})();
</script>
</body></html>`;
}

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const promotedRows = await sql<Array<{ id: string }>>`
    select id from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  if (promotedRows.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy in ${lane}; found ${promotedRows.length}.`);
  const promotedPolicyVersionId = promotedRows[0]!.id;

  const rows = await sql<ReviewRow[]>`
    select
      l.id,
      l.title,
      l.description,
      l.status,
      l.neighborhood,
      l.category as source_category,
      l.canonical_category,
      l.subcategory,
      l.attrs,
      l.catalog_projection,
      l.attributes_json,
      l.last_seen_at,
      l.updated_at,
      v.verdict,
      v.confidence,
      v.condition_grade,
      v.fair_value_low_cents,
      v.fair_value_high_cents,
      v.worth_explanation,
      v.model_cost_micros,
      v.created_at as verdict_created_at,
      r.veto_reasons,
      r.evidence_refs
    from listings l
    left join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promotedPolicyVersionId}
    left join judge_receipts r on r.verdict_id = v.id
    where l.canonical_category is not null
      ${categoryFilter ? sql`and l.canonical_category = ${categoryFilter}` : sql``}
      ${verdictFilter ? sql`and v.verdict = ${verdictFilter}` : sql``}
    order by l.updated_at desc
    limit 1500
  `;

  const selected = chooseBalancedRows(rows);
  const warnings: string[] = [];
  const photoMap = new Map<string, PhotoView[]>();
  if (selected.length > 0) {
    const ids = selected.map((row) => row.id);
    const photoRows = await sql<PhotoRow[]>`
      select listing_id, id, position, dominant_hex, variants_json
      from listing_photos
      where listing_id = any(${ids})
      order by listing_id, position asc
    `;
    const storage = new R2StoragePort({
      accountId: values.R2_ACCOUNT_ID!,
      bucket: values.R2_BUCKET!,
      accessKeyId: values.R2_ACCESS_KEY_ID!,
      secretAccessKey: values.R2_SECRET_ACCESS_KEY!
    });
    const byListing = new Map<string, PhotoRow[]>();
    for (const photo of photoRows) {
      const list = byListing.get(photo.listing_id) ?? [];
      list.push(photo);
      byListing.set(photo.listing_id, list);
    }
    for (const [listingId, listingPhotos] of byListing) {
      const views: PhotoView[] = [];
      for (const photo of listingPhotos.slice(0, 2)) {
        const variant = photoVariant(jsonObject(photo.variants_json));
        if (!variant) continue;
        try {
          views.push({
            url: await storage.createSignedReadUrl(variant.key, expiresInSeconds),
            label: variant.label,
            ...(photo.dominant_hex ? { dominantHex: photo.dominant_hex } : {})
          });
        } catch (error) {
          warnings.push(`Could not sign ${variant.label} photo for ${listingId}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      photoMap.set(listingId, views);
    }
  }

  const output = htmlDocument(selected, photoMap, warnings, configuredWebBaseUrl());
  const absoluteOut = join(root, outFile);
  await mkdir(dirname(absoluteOut), { recursive: true });
  await writeFile(absoluteOut, output, "utf8");
  console.log(JSON.stringify({
    lane,
    out: absoluteOut,
    selectedCount: selected.length,
    sourceRowsConsidered: rows.length,
    perCategory,
    promotedPolicyVersionId,
    categories: [...new Set(selected.map((row) => row.canonical_category ?? "uncategorized"))].sort(),
    verdictCounts: selected.reduce<Record<string, number>>((acc, row) => {
      const key = row.verdict ?? "unjudged";
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
    warnings
  }, null, 2));
} finally {
  await sql.end({ timeout: 5 });
}
