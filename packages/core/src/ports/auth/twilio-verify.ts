export type PhoneVerificationProvider = {
  sendVerification(phoneNumber: string): Promise<void>;
  checkVerification(phoneNumber: string, code: string): Promise<boolean>;
};

export type TwilioVerifyConfig = {
  accountSid: string;
  apiKey: string;
  apiSecret: string;
  serviceSid: string;
};

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export const TWILIO_VERIFY_ENV_KEYS = ["TWILIO_ACCOUNT_SID", "TWILIO_API_KEY", "TWILIO_API_SECRET", "TWILIO_VERIFY_SERVICE_SID"] as const;

export function isValidE164PhoneNumber(phoneNumber: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(phoneNumber);
}

function authorizationHeader(config: TwilioVerifyConfig): string {
  return `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`;
}

async function assertTwilioOk(response: Response, action: string): Promise<void> {
  if (response.ok) return;
  throw new Error(`Twilio Verify failed to ${action} (status ${response.status}).`);
}

export class TwilioVerifyPhoneProvider implements PhoneVerificationProvider {
  constructor(
    private readonly config: TwilioVerifyConfig,
    private readonly fetchImplementation: FetchLike = fetch
  ) {}

  async sendVerification(phoneNumber: string): Promise<void> {
    const response = await this.request("Verifications", {
      To: phoneNumber,
      Channel: "sms"
    });
    await assertTwilioOk(response, "send the verification code");
  }

  async checkVerification(phoneNumber: string, code: string): Promise<boolean> {
    const response = await this.request("VerificationCheck", {
      To: phoneNumber,
      Code: code
    });
    if (response.status === 400 || response.status === 404) return false;
    await assertTwilioOk(response, "check the verification code");
    const payload = await response.json() as { status?: unknown };
    return payload.status === "approved";
  }

  private async request(resource: "Verifications" | "VerificationCheck", fields: Record<string, string>): Promise<Response> {
    return this.fetchImplementation(`https://verify.twilio.com/v2/Services/${encodeURIComponent(this.config.serviceSid)}/${resource}`, {
      method: "POST",
      headers: {
        authorization: authorizationHeader(this.config),
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(fields).toString()
    });
  }
}

/** Twilio Verify is deliberately optional: with no Twilio keys the lane boots
 * with phone auth disabled. A partial configuration is an operator error and
 * fails closed instead of silently producing a half-enabled auth surface. */
export function twilioVerifyProviderFromEnv(
  env: Record<string, string | undefined>,
  fetchImplementation?: FetchLike
): TwilioVerifyPhoneProvider | undefined {
  const present = TWILIO_VERIFY_ENV_KEYS.filter((key) => Boolean(env[key]?.trim()));
  if (present.length === 0) return undefined;
  const missing = TWILIO_VERIFY_ENV_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Incomplete Twilio Verify configuration. Missing: ${missing.join(", ")}. Configure all four lane-specific Twilio keys or remove them all.`);
  }
  const placeholders = TWILIO_VERIFY_ENV_KEYS.filter((key) => env[key]?.includes("replace-"));
  if (placeholders.length > 0) {
    throw new Error(`Twilio Verify configuration still contains placeholder values: ${placeholders.join(", ")}. Fill real lane-specific credentials or remove them.`);
  }
  return new TwilioVerifyPhoneProvider({
    accountSid: env.TWILIO_ACCOUNT_SID!,
    apiKey: env.TWILIO_API_KEY!,
    apiSecret: env.TWILIO_API_SECRET!,
    serviceSid: env.TWILIO_VERIFY_SERVICE_SID!
  }, fetchImplementation);
}
