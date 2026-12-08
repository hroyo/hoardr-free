import { createHash, createPrivateKey, createSign } from "node:crypto";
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
  apple?: {
    clientId: string;
    teamId: string;
    keyId: string;
    privateKey: string;
    appBundleIdentifier: string;
  } | undefined;
  phoneVerificationProvider?: PhoneVerificationProvider | undefined;
};

/** Apple does not accept a static client secret; it must be an ES256 JWT
 *  minted from the Sign in with Apple private key (max 6-month exp). Minted
 *  synchronously with node:crypto so createBetterAuth stays sync — jose's
 *  async key import would force the whole factory async. Signature uses
 *  ieee-p1363 (raw R||S) as JOSE requires, not DER. */
function appleClientSecret(apple: NonNullable<BetterAuthConfig["apple"]>): string {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const signingInput = `${b64({ alg: "ES256", kid: apple.keyId })}.${b64({
    iss: apple.teamId,
    iat: now,
    exp: now + 15_768_000, // 6 months — Apple's maximum
    aud: "https://appleid.apple.com",
    sub: apple.clientId
  })}`;
  const signer = createSign("SHA256");
  signer.update(signingInput);
  const signature = signer.sign(
    { key: createPrivateKey(apple.privateKey.replace(/\\n/g, "\n")), dsaEncoding: "ieee-p1363" },
    "base64url"
  );
  return `${signingInput}.${signature}`;
}

function temporaryPhoneEmail(phoneNumber: string, secret: string): string {
  const digest = createHash("sha256").update(`hoardr-phone-account:${secret}:${phoneNumber}`).digest("hex").slice(0, 32);
  return `phone-${digest}@phone.hoardr.invalid`;
}

export function createBetterAuth(config: BetterAuthConfig) {
  const phoneVerificationProvider = config.phoneVerificationProvider;
  const apple = config.apple;
  if (config.secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters.");
  }
  const socialProviders = {
    ...(config.googleClientId && config.googleClientSecret
      ? {
        google: {
          enabled: true,
          clientId: config.googleClientId,
          clientSecret: config.googleClientSecret
        }
      }
      : {}),
    ...(apple
      ? {
        apple: {
          clientId: apple.clientId,
          clientSecret: appleClientSecret(apple),
          appBundleIdentifier: apple.appBundleIdentifier
        }
      }
      : {})
  };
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
    ...(Object.keys(socialProviders).length > 0 ? { socialProviders } : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5
      }
    },
    trustedOrigins: apple ? [...config.trustedOrigins, "https://appleid.apple.com"] : config.trustedOrigins,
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
