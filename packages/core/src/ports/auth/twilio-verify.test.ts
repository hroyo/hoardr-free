import { describe, expect, it } from "vitest";
import { isValidE164PhoneNumber, TwilioVerifyPhoneProvider, twilioVerifyProviderFromEnv } from "./twilio-verify";

const config = {
  accountSid: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  apiKey: "SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  apiSecret: "secret",
  serviceSid: "VAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
};

function response(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Twilio Verify phone provider", () => {
  it("is disabled only when no Twilio keys are present", () => {
    expect(twilioVerifyProviderFromEnv({})).toBeUndefined();
    expect(() => twilioVerifyProviderFromEnv({ TWILIO_ACCOUNT_SID: config.accountSid })).toThrow(/Incomplete Twilio Verify configuration/);
    expect(twilioVerifyProviderFromEnv({
      TWILIO_ACCOUNT_SID: config.accountSid,
      TWILIO_API_KEY: config.apiKey,
      TWILIO_API_SECRET: config.apiSecret,
      TWILIO_VERIFY_SERVICE_SID: config.serviceSid
    })).toBeInstanceOf(TwilioVerifyPhoneProvider);
  });

  it("validates canonical E.164 phone numbers", () => {
    expect(isValidE164PhoneNumber("+14155552671")).toBe(true);
    expect(isValidE164PhoneNumber("+442071838750")).toBe(true);
    expect(isValidE164PhoneNumber("4155552671")).toBe(false);
    expect(isValidE164PhoneNumber("+0155552671")).toBe(false);
    expect(isValidE164PhoneNumber("+1-415-555-2671")).toBe(false);
  });

  it("posts a Twilio verification using API-key basic auth and form encoding", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const provider = new TwilioVerifyPhoneProvider(config, async (url, init) => {
      calls.push({ url: String(url), ...(init ? { init } : {}) });
      return response(201, { status: "pending" });
    });
    await provider.sendVerification("+14155552671");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`https://verify.twilio.com/v2/Services/${config.serviceSid}/Verifications`);
    expect(calls[0]?.init?.method).toBe("POST");
    expect((calls[0]?.init?.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`);
    expect(calls[0]?.init?.body).toBe("To=%2B14155552671&Channel=sms");
  });

  it("returns true only for approved verification checks", async () => {
    const statuses = ["approved", "pending"];
    const provider = new TwilioVerifyPhoneProvider(config, async () => response(200, { status: statuses.shift() }));
    await expect(provider.checkVerification("+14155552671", "123456")).resolves.toBe(true);
    await expect(provider.checkVerification("+14155552671", "000000")).resolves.toBe(false);
  });

  it("treats expired, consumed, or rejected verification checks as invalid codes", async () => {
    for (const status of [400, 404]) {
      const provider = new TwilioVerifyPhoneProvider(config, async () => response(status, { message: "not found" }));
      await expect(provider.checkVerification("+14155552671", "123456")).resolves.toBe(false);
    }
  });
});
