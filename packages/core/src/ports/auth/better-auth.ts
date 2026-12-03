import { betterAuth } from "better-auth";

export type BetterAuthConfig = {
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
  database: unknown;
  basePath?: string;
};

export function createBetterAuth(config: BetterAuthConfig) {
  if (config.secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters.");
  }
  return betterAuth({
    appName: "Hoardr",
    baseURL: config.baseURL,
    ...(config.basePath ? { basePath: config.basePath } : {}),
    secret: config.secret,
    database: config.database as never,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5
      }
    },
    trustedOrigins: config.trustedOrigins,
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100
    },
    advanced: {
      useSecureCookies: config.baseURL.startsWith("https://")
    }
  });
}
