import { betterAuth } from "better-auth";
import { bearer, jwt } from "better-auth/plugins";
import { expo } from "@better-auth/expo";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";

export type BetterAuthConfig = {
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
  database: unknown;
  basePath?: string;
  mcpResource?: string;
  googleClientId?: string | undefined;
  googleClientSecret?: string | undefined;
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
    ...(config.googleClientId && config.googleClientSecret
      ? {
          socialProviders: {
            google: {
              enabled: true,
              clientId: config.googleClientId,
              clientSecret: config.googleClientSecret
            }
          }
        }
      : {}),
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
    },
    plugins: [
      expo(),
      bearer(),
      jwt({
        disableSettingJwtHeader: true
      }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: config.mcpResource ?? `${config.baseURL}/mcp`,
        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "identity:write",
          "user:default",
          "mcp:smoke"
        ],
        clientPrivileges: () => true,
        customAccessTokenClaims: ({ metadata }) => {
          const agentId = metadata?.hoardrAgentId;
          return typeof agentId === "string" && agentId.length > 0 ? { "hoardr:agent_id": agentId } : {};
        }
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28"
      })
    ]
  });
}
