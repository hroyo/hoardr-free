#!/usr/bin/env tsx
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import postgres from "postgres";
import { evaluatePreFilterGates, deterministicTypedAnswers, JudgePolicyConfigJsonSchema, type JudgePolicyConfig, type DeterministicGate } from "../../packages/core/src/domains/judge/service.js";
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

const limit = numberArg("limit", 18, 1, 1000);
const perCategory = numberArg("per-category", 2, 1, 8);
const expiresInSeconds = numberArg("photo-url-seconds", 60 * 60 * 24, 300, 60 * 60 * 24 * 7);
const categoryFilter = stringArg("category");
const verdictFilter = stringArg("verdict");
const deterministicMode = args.includes("--deterministic");
const outFile = stringArg("out") ?? join("artifacts", deterministicMode ? `deterministic-review-${lane}.html` : `catalog-review-${lane}.html`);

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
  cluster_id: string;
  source_id: string;
  source_kind: string | null;
  pricing_mode: string;
  ask_price_cents: number;
  latitude: number | null;
  longitude: number | null;
  image_keys: JsonValue;
  fresh_until: Date | string;
  created_at: Date | string;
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

type DeterministicReplay = {
  outcome: "reject" | "hold" | "pass";
  gates: DeterministicGate[];
  fired: DeterministicGate[];
};

function replayDeterministicOnly(row: ReviewRow, config: JudgePolicyConfig): DeterministicReplay {
  const listing = {
    id: row.id,
    clusterId: row.cluster_id,
    sourceId: row.source_id,
    title: row.title,
    description: row.description ?? "",
    ...(row.source_category ? { category: row.source_category } : {}),
    pricingMode: (row.pricing_mode ?? "free") as "free",
    askPriceCents: row.ask_price_cents ?? 0,
    quantityTotal: 1,
    quantityRemaining: 1,
    status: row.status as never,
    ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
    ...(row.latitude !== null && row.latitude !== undefined ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null && row.longitude !== undefined ? { longitude: row.longitude } : {}),
    imageKeys: jsonArray(row.image_keys).filter((key): key is string => typeof key === "string"),
    attributesJson: jsonObject(row.attributes_json),
    lastSeenAt: iso(row.last_seen_at),
    freshUntil: iso(row.fresh_until),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
  const answers = deterministicTypedAnswers(listing as never);
  // The gate evaluator IS the pre-filter: its outcome and gate rows are
  // rendered verbatim — no verdict mapping, no interpretation layer.
  return evaluatePreFilterGates(answers, config);
}

function chooseDeterministicRows(rows: ReviewRow[], replay: Map<string, DeterministicReplay>): ReviewRow[] {
  // Audit both directions: what the gates stop (vetoes first, then thin
  // evidence) and what they pass (false negatives live there). Half the
  // sample goes to stopped listings, the rest to passed ones.
  const rank = (row: ReviewRow) => {
    const outcome = replay.get(row.id)?.outcome;
    return outcome === "reject" ? 0 : outcome === "hold" ? 1 : 2;
  };
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b));
  const stopped = sorted.filter((row) => rank(row) < 2);
  const passed = sorted.filter((row) => rank(row) === 2);
  return [...stopped.slice(0, Math.ceil(limit / 2)), ...passed.slice(0, limit - Math.ceil(limit / 2))].slice(0, limit);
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
  for (; ;) {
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

function rowHtml(row: ReviewRow, photos: PhotoView[], webBaseUrl: string | undefined, replay: DeterministicReplay | undefined): string {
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

  return `<article class="card" data-listing-card="${id}" data-replay="${replay ? replay.outcome : ""}"${replay ? ` data-gates-failed="${replay.gates.filter((gate) => !gate.passed).map((gate) => gate.key).join(" ")}"` : ""}>
    <header>
      <div>
        ${replay ? '<div class="eyebrow">deterministic pre-filter audit</div>' : `<div class="eyebrow">live verdict: ${escapeHtml(verdict)} <span class="eyebrow-dim">· listing status ${escapeHtml(row.status)}</span></div>`}
        <h2>${escapeHtml(row.title)}</h2>
        <div class="muted small">${id} · updated ${escapeHtml(iso(row.updated_at))}</div>
      </div>
      <div class="links">
        ${replay ? "" : (row.status === "ACTIVE" && hoardrUrl ? `<a href="${escapeHtml(hoardrUrl)}" target="_blank" rel="noreferrer">Hoardr web</a>` : `<span class="muted small">not public · ${escapeHtml(row.status)}</span>`)}
        ${originalUrl ? `<a href="${escapeHtml(originalUrl)}" target="_blank" rel="noreferrer">original ${escapeHtml(sourceName(attributes))}</a>` : `<span class="muted small">${escapeHtml(row.source_kind ?? "source")} post — no external source</span>`}
      </div>
    </header>
    <div class="photos">${photoHtml}</div>
    ${replay ? `<section class="detpanel ${replay.outcome}">
      <h3>Deterministic pre-filter <span class="muted small">the gates below are the code, verbatim — zero model cost</span></h3>
      <div class="kv"><span>outcome</span><strong>${replay.outcome === "reject" ? `REJECT — ${replay.fired.map((g) => g.key).join(", ")}` : replay.outcome === "hold" ? `HOLD — ${replay.fired.map((g) => g.key).join(", ")}` : "PASS — every gate passed"}</strong></div>
      ${replay.gates.map((gate) => `<div class="kv gate${gate.passed ? "" : " failed"}"><span>${escapeHtml(gate.key)}</span><strong>${gate.passed ? "pass" : `FAIL → ${gate.consequence}`} — ${escapeHtml(gate.detail)}</strong></div>`).join("")}
    </section>` : ""}
    <div class="grid">
      <section>
        <h3>Source evidence — the only input the pre-filter sees</h3>
        <div class="kv"><span>neighborhood</span><strong>${escapeHtml(row.neighborhood ?? "not listed")}</strong></div>
        <div class="kv"><span>source category</span><strong>${escapeHtml(row.source_category ?? "uncategorized")}</strong></div>
        <details open><summary>description</summary><p>${escapeHtml(description)}</p></details>
      </section>
      ${replay ? "" : `<section>
        <h3>Judge verdict</h3>
        <div class="kv"><span>verdict</span><strong>${escapeHtml(verdict)}</strong></div>
        <div class="kv"><span>condition</span><strong>${escapeHtml(row.condition_grade ?? "unknown")}</strong></div>
        <div class="kv"><span>fair value</span><strong>${money(row.fair_value_low_cents)}–${money(row.fair_value_high_cents)}</strong></div>
        <div class="kv"><span>model cost</span><strong>${row.model_cost_micros ?? 0} micros</strong></div>
        <p class="explain">${escapeHtml(row.worth_explanation ?? "no explanation")}</p>
        <details><summary>receipt signals</summary><h4>vetoes</h4>${renderList(vetoReasons)}<h4>evidence refs</h4>${renderList(evidenceRefs)}</details>
      </section>
      `}
      ${replay ? "" : `<section>
        <h3>Catalog extraction</h3>
        <div class="kv"><span>canonical</span><strong>${escapeHtml(row.canonical_category ?? "—")}</strong></div>
        <div class="kv"><span>subcategory</span><strong>${escapeHtml(row.subcategory ?? "—")}</strong></div>
        <div class="kv"><span>item type</span><strong>${escapeHtml(compact(projection.itemType))}</strong></div>
        <h4>attrs</h4>
        ${renderKeyValues(attrs)}
      </section>
      `}
      ${replay ? "" : `<section>
        <h3>Projection</h3>
        ${renderKeyValues(projectionValue)}
        <h4>bundle affinity</h4>
        ${renderList(Array.isArray(composition.bundleAffinityKeys) ? composition.bundleAffinityKeys : [])}
      </section>`}
    </div>
    <section class="review" data-review-for="${id}">
      <h3>Human review</h3>
      ${replay ? "" : `<label>extraction
        <select data-field="extraction">
          <option value="">unreviewed</option>
          <option value="correct">correct</option>
          <option value="incomplete-harmless">incomplete but harmless</option>
          <option value="materially-wrong">materially wrong</option>
          <option value="unclear">unclear</option>
        </select>
      </label>`}
      <label>${replay ? "was rejecting this correct?" : "judge decision"}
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

function htmlDocument(rows: ReviewRow[], photoMap: Map<string, PhotoView[]>, warnings: string[], webBaseUrl: string | undefined, replayMap: Map<string, DeterministicReplay> | undefined, replaySummary: Record<string, number> | undefined, gateStats: Array<{ key: string; consequence: string; fired: number }> | undefined): string {
  const cards = rows.map((row) => rowHtml(row, photoMap.get(row.id) ?? [], webBaseUrl, replayMap?.get(row.id))).join("\n");
  // Per-gate select options, counted over the cards actually rendered.
  const gateFilterOptions = replayMap
    ? (() => {
      const keys = [...new Set([...replayMap.values()].flatMap((replay) => replay.gates.map((gate) => gate.key)))];
      const counts = new Map<string, number>();
      for (const row of rows) {
        for (const gate of replayMap.get(row.id)?.gates ?? []) {
          if (!gate.passed) counts.set(gate.key, (counts.get(gate.key) ?? 0) + 1);
        }
      }
      return keys.map((key) => ({ key, fired: counts.get(key) ?? 0 }));
    })()
    : [];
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
.detpanel { margin:0 0 14px; border-color:#3a5a6a; }
.detpanel.reject { border-color:#6a3a3a; }
.detpanel.hold { border-color:#6a5a3a; }
.detpanel.pass { border-color:#36543a; }
.gate.failed span { color:var(--red); }
.divergence { margin-top:10px; border:1px solid #705333; background:#2a2116; color:#ffd39a; border-radius:9px; padding:9px 11px; }
.livekill { margin-top:10px; border:1px solid #6a3a3a; background:#2a1616; color:#ffb3ae; border-radius:9px; padding:9px 11px; }
.eyebrow-dim { color:var(--muted); font-weight:500; }
.filterbar { display:flex; align-items:center; gap:10px; margin:14px 0 20px; }
.filterbar select { width:auto; }
.pill.dead-gate { border-style:dashed; opacity:.6; }
button.pill { cursor:pointer; font:inherit; color:inherit; padding:2px 8px; }
button.pill:hover, button.pill.active { border-color:var(--cyan); }
@media (max-width:850px) { .grid,.review { grid-template-columns:1fr; } .card header { display:block; } .links { text-align:left; flex-direction:row; flex-wrap:wrap; margin-top:8px; } }
</style>
</head>
<body><main>
<h1>${deterministicMode ? "Deterministic pre-filter audit" : "Hoardr catalog truth review"}</h1>
<div class="muted">lane <strong>${escapeHtml(lane)}</strong> · generated ${escapeHtml(generatedAt)} · ${rows.length} listings</div>
${deterministicMode ? `<div class="filterbar"><label for="cardFilter" class="muted small">show</label><select id="cardFilter"><option value="stopped" selected>stopped by gates</option><option value="veto">rejected by a gate</option><option value="thin">held by a gate</option><option value="all">all</option></select> <label for="gateFilter" class="muted small">gate</label><select id="gateFilter"><option value="any" selected>any</option>${gateFilterOptions.map(({ key, fired }) => `<option value="fired:${escapeHtml(key)}">${escapeHtml(key)} — fired (${fired})</option><option value="clear:${escapeHtml(key)}">${escapeHtml(key)} — clear</option>`).join("")}</select> <button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span></div>${gateStats ? `<div class="summary">${gateStats.map((stat) => `<button type="button" class="pill gate-pill${stat.fired === 0 ? " dead-gate" : ""}" data-gate="${escapeHtml(stat.key)}" title="filter to cards where ${escapeHtml(stat.key)} fired">${escapeHtml(stat.key)} → ${escapeHtml(stat.consequence)}: ${stat.fired}</button>`).join("")}</div>` : ""}` : `<div class="notice"><strong>How to review:</strong> compare the source evidence and photos with the judge decision and extracted catalog fields. For each card choose an extraction assessment, a judge-decision assessment, and write the shortest useful note. Entries save in this browser's local storage. Use “copy review JSON” when finished and paste the result back to the agent.</div>
<div class="warning"><strong>Internal artifact:</strong> contains temporary signed photo URLs and operational detail. It is generated under gitignored <code>artifacts/</code>; do not commit or share it broadly.</div>
${warnings.length > 0 ? `<div class="warning"><strong>Generation warnings</strong><ul>${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul></div>` : ""}
<div class="summary">
  ${Object.entries(verdictCounts).map(([key, count]) => `<span class="pill">${escapeHtml(key)}: ${count}</span>`).join("")}
  ${categories.map((category) => `<span class="pill">${escapeHtml(category)}</span>`).join("")}
</div>
${replaySummary ? `<div class="summary">${Object.entries(replaySummary).map(([key, count]) => `<span class="pill">pre-filter ${escapeHtml(key)}: ${count}</span>`).join("")}</div>` : ""}
<button id="exportReview" type="button">copy review JSON</button> <span id="exportStatus" class="muted"></span>`}
${cards}
</main>
<script>
(() => {
  const storageKey = ${JSON.stringify(`hoardr-catalog-review-${lane}`)};
  const read = () => { try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { return {}; } };
  const write = (state) => localStorage.setItem(storageKey, JSON.stringify(state));
  const state = read();
  const filter = document.getElementById("cardFilter");
  if (filter) {
    const gateSelect = document.getElementById("gateFilter");
    const applyFilter = () => {
      const mode = filter.value;
      const gateMode = gateSelect ? gateSelect.value : "any";
      const [gateWhich, gateKey] = gateMode.split(":");
      for (const card of document.querySelectorAll("[data-listing-card]")) {
        let show = true;
        if (mode === "stopped") show = card.dataset.replay === "reject" || card.dataset.replay === "hold";
        else if (mode === "veto") show = card.dataset.replay === "reject";
        else if (mode === "thin") show = card.dataset.replay === "hold";
        if (gateWhich === "fired") show = show && (card.dataset.gatesFailed || "").split(" ").includes(gateKey);
        else if (gateWhich === "clear") show = show && !(card.dataset.gatesFailed || "").split(" ").includes(gateKey);
        card.style.display = show ? "" : "none";
      }
    };
    filter.addEventListener("change", applyFilter);
    if (gateSelect) gateSelect.addEventListener("change", applyFilter);
    for (const pill of document.querySelectorAll(".gate-pill")) {
      pill.addEventListener("click", () => {
        if (!gateSelect) return;
        const target = "fired:" + pill.dataset.gate;
        gateSelect.value = gateSelect.value === target ? "any" : target;
        for (const other of document.querySelectorAll(".gate-pill")) other.classList.toggle("active", other === pill && gateSelect.value !== "any");
        applyFilter();
      });
    }
    applyFilter();
  }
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
  const promotedRows = await sql<Array<{ id: string; config_json: Record<string, unknown> }>>`
    select id, config_json from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  if (promotedRows.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy in ${lane}; found ${promotedRows.length}.`);
  const promotedPolicyVersionId = promotedRows[0]!.id;
  const promotedConfig = ((): JudgePolicyConfig => {
    const parsed = JudgePolicyConfigJsonSchema.parse(promotedRows[0]!.config_json);
    const { configVersion: _configVersion, ...config } = parsed;
    return config;
  })();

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
      l.cluster_id,
      l.source_id,
      s.kind as source_kind,
      l.pricing_mode,
      l.ask_price_cents,
      l.latitude,
      l.longitude,
      l.image_keys,
      l.fresh_until,
      l.created_at,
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
    left join sources s on s.id = l.source_id
    left join verdicts v on v.listing_id = l.id and v.policy_version_id = ${promotedPolicyVersionId}
    left join judge_receipts r on r.verdict_id = v.id
    where (${deterministicMode} or l.canonical_category is not null)
      ${categoryFilter ? sql`and l.canonical_category = ${categoryFilter}` : sql``}
      ${verdictFilter ? sql`and v.verdict = ${verdictFilter}` : sql``}
    order by l.updated_at desc
    limit 1500
  `;

  let replayMap: Map<string, DeterministicReplay> | undefined;
  let replaySummary: Record<string, number> | undefined;
  let gateStatsAll: Array<{ key: string; consequence: string; fired: number }> | undefined;
  if (deterministicMode) {
    replayMap = new Map(rows.map((row) => [row.id, replayDeterministicOnly(row, promotedConfig)]));
    replaySummary = {};
    const stats = new Map<string, { consequence: string; fired: number }>();
    for (const replay of replayMap.values()) {
      replaySummary[replay.outcome] = (replaySummary[replay.outcome] ?? 0) + 1;
      for (const gate of replay.gates) {
        const stat = stats.get(gate.key) ?? { consequence: gate.consequence, fired: 0 };
        if (!gate.passed) stat.fired += 1;
        stats.set(gate.key, stat);
      }
    }
    gateStatsAll = [...stats.entries()].map(([key, stat]) => ({ key, ...stat }));
  }
  const selected = deterministicMode && replayMap ? chooseDeterministicRows(rows, replayMap) : chooseBalancedRows(rows);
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
      for (const photo of listingPhotos.slice(0, 6)) {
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

  const output = htmlDocument(selected, photoMap, warnings, configuredWebBaseUrl(), replayMap, replaySummary, gateStatsAll);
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
    ...(replaySummary ? { deterministicReplayAcrossAllRows: replaySummary } : {}),
    warnings
  }, null, 2));
} finally {
  await sql.end({ timeout: 5 });
}
