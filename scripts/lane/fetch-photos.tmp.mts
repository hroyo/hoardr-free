import { mkdir, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { R2StoragePort } from "../../packages/core/src/ports/storage/r2.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { values, args } = resolveAdminScriptLane();
const ids = args.filter((a) => a.startsWith("--listing=")).map((a) => a.slice(10));
const sql = postgres(values.DATABASE_URL_DIRECT!, { prepare: false, max: 1 });
const storage = new R2StoragePort({
  accountId: values.R2_ACCOUNT_ID!, bucket: values.R2_BUCKET!,
  accessKeyId: values.R2_ACCESS_KEY_ID!, secretAccessKey: values.R2_SECRET_ACCESS_KEY!
});
await mkdir("/tmp/listing-photos", { recursive: true });
for (const listingId of ids) {
  const rows = await sql<Array<{ position: number; variants_json: Record<string, unknown> }>>`
    select position, variants_json from listing_photos where listing_id = ${listingId} order by position asc limit 4`;
  for (const row of rows) {
    const v = row.variants_json as Record<string, unknown>;
    const variant = (v.model ?? v.full ?? v.card) as Record<string, unknown> | undefined;
    const key = variant?.key;
    if (typeof key !== "string") continue;
    const bytes = await storage.getObject(key);
    if (!bytes) continue;
    const out = `/tmp/listing-photos/${listingId.slice(4, 12)}-p${row.position}.jpg`;
    await writeFile(out, bytes);
    console.log(out);
  }
}
await sql.end();
