import { ingestCraigslistSfFree } from "./craigslist.js";
import { r2StoreFromEnv } from "./r2-storage.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.includes("replace-")) throw new Error(`${name} must be configured for Craigslist ingestion.`);
  return value;
}

const authToken = process.env.INTERNAL_WORKER_TOKEN ?? process.env.CRON_SECRET;
if (!authToken || authToken.includes("replace-")) throw new Error("INTERNAL_WORKER_TOKEN or CRON_SECRET must be configured for Craigslist ingestion.");

const result = await ingestCraigslistSfFree({
  apiBaseUrl: required("API_BASE_URL"),
  authToken,
  storage: r2StoreFromEnv(),
  maxListings: Number.parseInt(process.env.CRAIGSLIST_INGEST_MAX_LISTINGS ?? "10", 10),
  fetchDetails: process.env.CRAIGSLIST_INGEST_DETAILS !== "0"
});

console.log(JSON.stringify({
  status: "completed",
  searchedCount: result.searchedCount,
  insertedCount: result.insertedCount,
  updatedCount: result.updatedCount,
  objectKeyCount: result.objectKeys.length,
  httpStatus: result.status
}, null, 2));
