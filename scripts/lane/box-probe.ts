#!/usr/bin/env tsx
// Box probe (TASTE_MATCH_ENGINE §8 — "prove whether the gateway passes box
// server-side"). The ai SDK's GatewayDecisionModel declares
// supportedQuestionTypes = [choice, score, boolean] and throws
// client-side before the request — this raw POST to the same
// /decision-model endpoint asks the server the question directly, reusing
// the spec headers the adapter sends. Prints the raw response so the result
// (box answer vs. server rejection) is on the record.
// Usage: pnpm exec tsx scripts/lane/box-probe.ts --dev [--photo=pho_...] [--model=typesafe-ai/jev-1.14.0]
import postgres from "postgres";
import { MODEL_ROLES } from "../../packages/core/src/models.js";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const modelArg = args.find((arg) => arg.startsWith("--model="));
const modelId = modelArg?.slice("--model=".length) ?? MODEL_ROLES.jevBattery.model;
const photoIdArg = args.find((arg) => arg.startsWith("--photo="));
const photoId = photoIdArg?.slice("--photo=".length);

const apiKey = values.AI_GATEWAY_API_KEY;
if (!apiKey || apiKey.includes("replace-")) throw new Error(`AI_GATEWAY_API_KEY is required in env/${lane}.env.`);
const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
const missingR2 = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].filter((key) => !values[key] || values[key]?.includes("replace-"));
if (missingR2.length > 0) throw new Error(`Missing R2 configuration in env/${lane}.env: ${missingR2.join(", ")}`);

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const rows = await sql<Array<{ id: string; variants_json: Record<string, { key: string }> | string }>>`
    select id, variants_json
    from listing_photos
    where status = 'ready' and variants_json -> 'model' is not null
      ${photoId ? sql`and id = ${photoId}` : sql``}
    order by created_at desc
    limit 1
  `;
  if (rows.length === 0) throw new Error(photoId ? `Photo ${photoId} has no model variant.` : "No photos with a model variant found — run the backfill or ingest first.");
  const photo = rows[0]!;
  const variants = typeof photo.variants_json === "string" ? JSON.parse(photo.variants_json) : photo.variants_json;
  const modelKey = variants.model!.key;

  const storage = new R2StoragePort({
    accountId: values.R2_ACCOUNT_ID!,
    bucket: values.R2_BUCKET!,
    accessKeyId: values.R2_ACCESS_KEY_ID!,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY!
  });
  const imageBytes = await storage.getObject(modelKey);
  if (!imageBytes) throw new Error(`Model variant missing in storage: ${modelKey}`);

  // Same wire shape the gateway adapter emits: toGatewayStateParts encodes
  // file data as base64; spec + model headers ride on every decide() call.
  const body = {
    stateParts: [
      { type: "json", value: { probe: "box-question passthrough test", photoId: photo.id } },
      { type: "text", text: "title: probe listing\n\ndescription: a single piece of furniture on a curb" },
      {
        type: "file",
        filename: "photo_1",
        mediaType: "image/jpeg",
        data: { type: "data", data: Buffer.from(imageBytes).toString("base64") }
      }
    ],
    questions: {
      photo_primary_item: {
        type: "box",
        instructions: "Draw a bounding box around the primary offered item in the listing photo — the thing a person would take. Coordinates are normalized [0, 1] edges: top, bottom, left, right.",
        criteria: { target: "the single most prominent offered item" }
      },
      photo_item_present: {
        type: "boolean",
        instructions: "The listing photos show a clearly identifiable item being offered — not just bare rooms, street scenes, or a pile where nothing stands out."
      }
    }
  };

  const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/decision-model", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "ai-gateway-protocol-version": "0.0.1",
      "ai-gateway-auth-method": "api-key",
      "ai-decision-model-specification-version": "4",
      "ai-model-id": modelId
    },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* non-JSON body */ }

  console.log(`[${lane}] model=${modelId} photo=${photo.id} status=${response.status}`);
  console.log(JSON.stringify(parsed, null, 2));

  const answers = (parsed as { answers?: Record<string, unknown> }).answers;
  const box = answers?.["photo_primary_item"];
  if (response.ok && typeof box === "object" && box && (box as { type?: string }).type === "box") {
    console.log(`VERDICT: gateway PASSED box server-side — photo_primary_item is reachable via raw POST.`);
  } else if (response.ok) {
    console.log(`VERDICT: request succeeded but no box answer — inspect the answers map above.`);
  } else {
    console.log(`VERDICT: gateway REJECTED the request (${response.status}) — box is blocked server-side too.`);
  }
} finally {
  await sql.end();
}
