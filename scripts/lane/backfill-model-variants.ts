#!/usr/bin/env tsx
// Backfill the `model` rendition for photos processed before it existed —
// pre-2026-12-07 rows have thumb/card/full only, so the Tier-1 image slice
// has nothing to judge. Encodes each photo's `full` variant through the same
// provider-conformant transform processListingImage uses (inside-crop 768px,
// baseline JPEG, 280px short-edge floor), stores photos/<owner>/<id>/model.jpg,
// and writes the variant row into variants_json.
// Usage: pnpm exec tsx scripts/lane/backfill-model-variants.ts --dev [--limit=50] [--concurrency=4] [--photo=pho_...] [--apply]
import postgres from "postgres";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { modelVariantFromImageBytes } from "../../apps/api/src/realtime/image-processor.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const apply = args.includes("--apply");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(5_000, Number(limitArg?.slice("--limit=".length) ?? 100)));
if (!Number.isFinite(limit)) throw new Error("--limit must be a finite number.");
const concurrencyArg = args.find((arg) => arg.startsWith("--concurrency="));
const concurrency = Math.max(1, Math.min(10, Number(concurrencyArg?.slice("--concurrency=".length) ?? 4)));
if (!Number.isFinite(concurrency)) throw new Error("--concurrency must be a finite number.");
const explicitPhotoIds = args.filter((arg) => arg.startsWith("--photo=")).map((arg) => arg.slice("--photo=".length)).filter(Boolean);

const connectionString = values.DATABASE_URL_DIRECT;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
const missingR2 = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"].filter((key) => !values[key] || values[key]?.includes("replace-"));
if (missingR2.length > 0) throw new Error(`Missing R2 configuration in env/${lane}.env: ${missingR2.join(", ")}`);

const storage = new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!,
  bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!,
  secretAccessKey: values.R2_SECRET_ACCESS_KEY!
});

type VariantRow = { key: string; width: number; height: number; bytes: number; contentType: string };
type PhotoRow = {
  id: string;
  variants_json: Record<string, VariantRow> | string;
};

function variantsObject(value: PhotoRow["variants_json"]): Record<string, VariantRow> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, VariantRow> : value;
}

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const photos = explicitPhotoIds.length > 0 ? await sql<PhotoRow[]>`
    select id, variants_json
    from listing_photos
    where id = any(${explicitPhotoIds}) and status = 'ready'
    order by created_at asc
    limit ${limit}
  ` : await sql<PhotoRow[]>`
    select id, variants_json
    from listing_photos
    where status = 'ready' and variants_json -> 'model' is null
    order by created_at asc
    limit ${limit}
  `;

  console.log(`[${lane}] ${photos.length} ready photos missing the model variant${apply ? "" : " (dry-run — pass --apply to write)"}`);

  let processed = 0;
  let skipped = 0;
  const failures: Array<{ id: string; error: string }> = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, photos.length) }, async () => {
    for (; ;) {
      const index = cursor;
      cursor += 1;
      if (index >= photos.length) return;
      const photo = photos[index]!;
      try {
        const variants = variantsObject(photo.variants_json);
        if (variants.model) { skipped += 1; continue; }
        const source = variants.full ?? variants.card;
        if (!source) { skipped += 1; failures.push({ id: photo.id, error: "no full/card variant to encode from" }); continue; }
        if (!apply) { processed += 1; continue; }
        const bytes = await storage.getObject(source.key);
        if (!bytes) { failures.push({ id: photo.id, error: `source object missing: ${source.key}` }); continue; }
        const model = await modelVariantFromImageBytes(bytes);
        // Sibling of the source variant's key — matches whatever prefix the
        // original pipeline used (photos/<owner>/<id>/ or photos/external/<src>/<id>/).
        const key = source.key.replace(/\/[^/]+$/, "/model.jpg");
        await storage.putObject({
          key,
          body: model.bytes,
          contentType: model.contentType,
          metadata: { photoId: photo.id, variant: "model", backfilled: "true" }
        });
        const updated = { ...variants, model: { key, width: model.width, height: model.height, bytes: model.bytes.byteLength, contentType: model.contentType } };
        await sql`update listing_photos set variants_json = ${JSON.stringify(updated)}::jsonb, updated_at = now() where id = ${photo.id}`;
        processed += 1;
      } catch (error) {
        failures.push({ id: photo.id, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) });
      }
    }
  }));

  console.log(`[${lane}] processed=${processed} skipped=${skipped} failed=${failures.length}`);
  for (const failure of failures.slice(0, 20)) console.log(`  fail ${failure.id}: ${failure.error}`);
  if (failures.length > 20) console.log(`  … ${failures.length - 20} more failures`);
} finally {
  await sql.end();
}
