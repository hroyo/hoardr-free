import { createHash } from "node:crypto";
import { betterAuth } from "better-auth";
import { bearer, jwt } from "better-auth/plugins";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { expo } from "@better-auth/expo";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { isValidE164PhoneNumber, type PhoneVerificationProvider } from "./twilio-verify.js";

export type BetterAuthConfig = {
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
  database: unknown;
  basePath?: string;
  mcpResource?: string;
  googleClientId?: string | undefined;
  googleClientSecret?: string | undefined;
  phoneVerificationProvider?: PhoneVerificationProvider | undefined;
};

function temporaryPhoneEmail(phoneNumber: string, secret: string): string {
  const digest = createHash("sha256").update(`hoardr-phone-account:${secret}:${phoneNumber}`).digest("hex").slice(0, 32);
  return `phone-${digest}@phone.hoardr.invalid`;
}

export function createBetterAuth(config: BetterAuthConfig) {
  const phoneVerificationProvider = config.phoneVerificationProvider;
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
      max: 100,
      customRules: {
        "/phone-number/send-otp": { window: 60, max: 3 },
        "/phone-number/verify": { window: 60, max: 10 }
      }
    },
    advanced: {
      useSecureCookies: config.baseURL.startsWith("https://")
    },
    plugins: [
      ...(phoneVerificationProvider
        ? [phoneNumber({
            sendOTP: async ({ phoneNumber: destination }) => {
              await phoneVerificationProvider.sendVerification(destination);
            },
            verifyOTP: async ({ phoneNumber: destination, code }) => await phoneVerificationProvider.checkVerification(destination, code),
            phoneNumberValidator: isValidE164PhoneNumber,
            expiresIn: 600,
            allowedAttempts: 5,
            signUpOnVerification: {
              getTempEmail: (destination) => temporaryPhoneEmail(destination, config.secret),
              getTempName: () => "new hoarder"
            }
          })]
        : []),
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
          "mcp:smoke",
          "mcp:read",
          "mcp:write"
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
