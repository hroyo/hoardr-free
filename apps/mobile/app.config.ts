import type { ConfigContext, ExpoConfig } from "expo/config";

type Lane = "dev" | "prod";
type NativeProfile = "development" | "preview" | "production";

const nativeVariants: Record<NativeProfile, { appName: string; bundleIdentifier: string; androidPackage: string; scheme: string }> = {
  development: {
    appName: "Hoardr Dev",
    bundleIdentifier: "com.hoardr.app.dev",
    androidPackage: "com.hoardr.app.dev",
    scheme: "hoardr-dev"
  },
  preview: {
    appName: "Hoardr Preview",
    bundleIdentifier: "com.hoardr.app.preview",
    androidPackage: "com.hoardr.app.preview",
    scheme: "hoardr-preview"
  },
  production: {
    appName: "Hoardr",
    bundleIdentifier: "com.hoardr.app",
    androidPackage: "com.hoardr.app",
    scheme: "hoardr"
  }
};

function isPlaceholder(value: string | undefined) {
  return !value || value.includes("replace-");
}

function requiredPublicEnv(name: string) {
  const value = process.env[name];
  if (isPlaceholder(value)) {
    throw new Error(`${name} is missing or still a placeholder. Set it in the EAS build profile env or the explicit lane env for local Expo commands.`);
  }
  return value!;
}

function assertNoPublicDatabaseConfig() {
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("EXPO_PUBLIC_") || !value) continue;
    if (key.includes("DATABASE_URL") || /postgres(?:ql)?:\/\//i.test(value)) {
      throw new Error(`${key} appears to expose database configuration. Database credentials must never ship in the mobile app.`);
    }
  }
}

function parseLane(value: string): Lane {
  if (value !== "dev" && value !== "prod") {
    throw new Error(`EXPO_PUBLIC_HOARDR_LANE must be dev or prod, received '${value}'.`);
  }
  return value;
}

function parseNativeProfile(value: string): NativeProfile {
  if (value !== "development" && value !== "preview" && value !== "production") {
    throw new Error(`HOARDR_NATIVE_PROFILE must be development, preview, or production, received '${value}'.`);
  }
  return value;
}

function apiUrlForLane(apiBaseUrl: string, expectedApiHost: string, lane: Lane) {
  let url: URL;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    throw new Error(`EXPO_PUBLIC_API_BASE_URL must be a valid URL, received '${apiBaseUrl}'.`);
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`EXPO_PUBLIC_API_BASE_URL must use http or https, received '${url.protocol}'.`);
  }
  if (url.host !== expectedApiHost) {
    throw new Error(`EXPO_PUBLIC_API_BASE_URL host '${url.host}' does not exactly match EXPO_PUBLIC_EXPECTED_API_HOST '${expectedApiHost}'.`);
  }
  if (lane === "prod") {
    if (url.protocol !== "https:") {
      throw new Error("Production mobile builds must use an https API URL.");
    }
    if (["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname)) {
      throw new Error("Production mobile builds must not target a local API host.");
    }
  }
  return url;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  assertNoPublicDatabaseConfig();

  const nativeProfile = parseNativeProfile(process.env.HOARDR_NATIVE_PROFILE ?? "development");
  const lane = parseLane(requiredPublicEnv("EXPO_PUBLIC_HOARDR_LANE"));
  const apiBaseUrl = requiredPublicEnv("EXPO_PUBLIC_API_BASE_URL");
  const expectedApiHost = requiredPublicEnv("EXPO_PUBLIC_EXPECTED_API_HOST");
  const apiUrl = apiUrlForLane(apiBaseUrl, expectedApiHost, lane);

  if (nativeProfile === "production" && lane !== "prod") {
    throw new Error(`The production native profile must build with lane prod, received lane '${lane}'.`);
  }
  const allowsExplicitLocalLaneCrossing = nativeProfile === "development" && lane === "prod" && process.env.HOARDR_ALLOW_LOCAL_LANE_CROSSING === "1";
  if (nativeProfile !== "production" && lane !== "dev" && !allowsExplicitLocalLaneCrossing) {
    throw new Error(`The ${nativeProfile} native profile must use lane dev outside an explicit local start:prod command, received lane '${lane}'.`);
  }

  const variant = nativeVariants[nativeProfile];

  return {
    ...config,
    slug: config.slug ?? "hoardr",
    name: variant.appName,
    scheme: variant.scheme,
    ios: {
      ...(config.ios ?? {}),
      bundleIdentifier: variant.bundleIdentifier
    },
    android: {
      ...(config.android ?? {}),
      package: variant.androidPackage
    },
    extra: {
      ...(config.extra ?? {}),
      eas: {
        ...((config.extra as Record<string, unknown> | undefined)?.eas as Record<string, unknown> | undefined),
        ...(process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : {})
      },
      lane,
      nativeProfile,
      apiHost: apiUrl.host
    }
  };
};
