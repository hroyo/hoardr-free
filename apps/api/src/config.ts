export type ApiLane = "dev" | "prod";

function isPlaceholder(value: string | undefined) {
  return !value || value.includes("replace-") || value.includes("user:password@host");
}

function postgresHost(value: string) {
  try {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.host) {
      throw new Error("not a postgres URL");
    }
    return url;
  } catch {
    throw new Error("DATABASE_URL must be a valid postgres/postgresql URL.");
  }
}

export function laneRuntimeIdentity(env: NodeJS.ProcessEnv = process.env): { version: string; revision: string } {
  return {
    version: env.HOARDR_VERSION ?? "0.0.0",
    revision: env.HOARDR_REVISION ?? env.VERCEL_GIT_COMMIT_SHA ?? env.GITHUB_SHA ?? "unknown"
  };
}

export function assertApiLaneConfig(env: NodeJS.ProcessEnv = process.env): { lane: ApiLane } {
  const lane = env.HOARDR_LANE;
  if (lane !== "dev" && lane !== "prod") {
    throw new Error("HOARDR_LANE must be explicitly set to dev or prod before the API starts.");
  }

  if (isPlaceholder(env.DATABASE_URL) || isPlaceholder(env.NEON_DATABASE_HOST) || isPlaceholder(env.API_BASE_URL)) {
    throw new Error(`DATABASE_URL, NEON_DATABASE_HOST, and API_BASE_URL must be configured for the ${lane} lane before the API starts.`);
  }

  const databaseUrl = postgresHost(env.DATABASE_URL!);
  if (databaseUrl.host !== env.NEON_DATABASE_HOST) {
    throw new Error(`DATABASE_URL host '${databaseUrl.host}' does not match NEON_DATABASE_HOST '${env.NEON_DATABASE_HOST}'. Refusing to start API in an ambiguous database lane.`);
  }

  if (lane === "prod" && ["localhost", "127.0.0.1"].includes(databaseUrl.hostname)) {
    throw new Error("Production API must not target a local database host.");
  }

  return { lane };
}
