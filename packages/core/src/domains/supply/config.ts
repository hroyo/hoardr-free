import type { ListingSource } from "@hoardr/contracts";

export const SUPPLY_AUTOMATION_CONFIG_VERSION = "supply-automation-v1";

export type SourceKind = ListingSource["kind"];

export type DedupeConfig = {
  version: "tier2-dedupe-v1";
  scanLimit: number;
  phashMaxHamming: number;
  dhashMaxHamming: number;
  titleSimilarityWithImage: number;
  strongTitleSimilarity: number;
  geoBucketMeters: number;
  timeBucketHours: number;
};

export type SupplyAutomationConfig = {
  version: typeof SUPPLY_AUTOMATION_CONFIG_VERSION;
  freshnessHoursBySourceKind: Partial<Record<SourceKind, number>>;
  defaultExternalFreshnessHours: number;
  firstPartyFreshnessHours: number;
  revalidationIntervalHours: number;
  revalidationBatchLimit: number;
  staleSweepBatchLimit: number;
  craigslistPollBatchLimit: number;
  ingestMaxPerHourBySourceKind: Partial<Record<SourceKind, number>>;
  defaultIngestMaxPerHour: number;
  image: {
    maxPhotos: number;
    maxBytes: number;
    timeoutMs: number;
    maxRedirects: number;
    allowedHostsBySourceKind: Partial<Record<SourceKind, string[]>>;
  };
  dedupe: DedupeConfig;
};

function positiveNumber(env: NodeJS.ProcessEnv, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > max) {
    throw new Error(`${name} must be a positive number no greater than ${max}; received ${JSON.stringify(raw)}.`);
  }
  return value;
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const value = positiveNumber(env, name, fallback, max);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer; received ${value}.`);
  return value;
}

function hostList(env: NodeJS.ProcessEnv, name: string, fallback: string[]): string[] {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const hosts = raw.split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (hosts.length === 0 || hosts.some((host) => host.includes("/") || host.includes(":"))) {
    throw new Error(`${name} must be a comma-separated list of bare hostnames.`);
  }
  return hosts;
}

export function supplyAutomationConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SupplyAutomationConfig {
  return {
    version: SUPPLY_AUTOMATION_CONFIG_VERSION,
    freshnessHoursBySourceKind: {
      craigslist: positiveNumber(env, "SUPPLY_CRAIGSLIST_FRESHNESS_HOURS", 48, 24 * 14),
      freecycle: positiveNumber(env, "SUPPLY_FREECYCLE_FRESHNESS_HOURS", 72, 24 * 14),
      reddit: positiveNumber(env, "SUPPLY_REDDIT_FRESHNESS_HOURS", 72, 24 * 14),
      other: positiveNumber(env, "SUPPLY_OTHER_SOURCE_FRESHNESS_HOURS", 72, 24 * 14)
    },
    defaultExternalFreshnessHours: positiveNumber(env, "SUPPLY_DEFAULT_FRESHNESS_HOURS", 72, 24 * 14),
    firstPartyFreshnessHours: positiveNumber(env, "SUPPLY_FIRST_PARTY_FRESHNESS_HOURS", 72, 24 * 14),
    revalidationIntervalHours: positiveNumber(env, "SUPPLY_REVALIDATION_INTERVAL_HOURS", 12, 24 * 14),
    revalidationBatchLimit: positiveInt(env, "SUPPLY_REVALIDATION_BATCH_LIMIT", 20, 100),
    staleSweepBatchLimit: positiveInt(env, "SUPPLY_STALE_SWEEP_BATCH_LIMIT", 200, 1000),
    craigslistPollBatchLimit: positiveInt(env, "SUPPLY_CRAIGSLIST_POLL_BATCH_LIMIT", 30, 50),
    ingestMaxPerHourBySourceKind: {
      craigslist: positiveInt(env, "SUPPLY_CRAIGSLIST_INGEST_MAX_PER_HOUR", 300, 100_000)
    },
    defaultIngestMaxPerHour: positiveInt(env, "SUPPLY_INGEST_MAX_PER_HOUR", 500, 100_000),
    image: {
      maxPhotos: positiveInt(env, "SUPPLY_IMAGE_MAX_PHOTOS", 4, 4),
      maxBytes: positiveInt(env, "SUPPLY_IMAGE_MAX_BYTES", 8 * 1024 * 1024, 8 * 1024 * 1024),
      timeoutMs: positiveInt(env, "SUPPLY_IMAGE_TIMEOUT_MS", 5_000, 20_000),
      maxRedirects: positiveInt(env, "SUPPLY_IMAGE_MAX_REDIRECTS", 2, 5),
      allowedHostsBySourceKind: {
        craigslist: hostList(env, "SUPPLY_CRAIGSLIST_IMAGE_HOSTS", ["images.craigslist.org"])
      }
    },
    dedupe: {
      version: "tier2-dedupe-v1",
      scanLimit: positiveInt(env, "SUPPLY_DEDUPE_SCAN_LIMIT", 250, 1000),
      phashMaxHamming: positiveInt(env, "SUPPLY_DEDUPE_PHASH_MAX_HAMMING", 8, 64),
      dhashMaxHamming: positiveInt(env, "SUPPLY_DEDUPE_DHASH_MAX_HAMMING", 8, 64),
      titleSimilarityWithImage: positiveNumber(env, "SUPPLY_DEDUPE_TITLE_SIMILARITY_WITH_IMAGE", 0.55, 1),
      strongTitleSimilarity: positiveNumber(env, "SUPPLY_DEDUPE_STRONG_TITLE_SIMILARITY", 0.86, 1),
      geoBucketMeters: positiveNumber(env, "SUPPLY_DEDUPE_GEO_BUCKET_METERS", 1_000, 25_000),
      timeBucketHours: positiveNumber(env, "SUPPLY_DEDUPE_TIME_BUCKET_HOURS", 72, 24 * 14)
    }
  };
}

export function freshnessHoursForSource(config: SupplyAutomationConfig, kind: SourceKind): number {
  if (kind === "first_party") return config.firstPartyFreshnessHours;
  return config.freshnessHoursBySourceKind[kind] ?? config.defaultExternalFreshnessHours;
}

export function ingestMaxPerHourForSource(config: SupplyAutomationConfig, kind: SourceKind): number {
  return config.ingestMaxPerHourBySourceKind[kind] ?? config.defaultIngestMaxPerHour;
}
