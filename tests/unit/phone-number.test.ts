import { describe, expect, it } from "vitest";
import { isValidE164PhoneNumber, normalizePhoneNumberInput } from "../../apps/mobile/src/lib/phone-number";

describe("mobile phone-number input normalization", () => {
  it("normalizes common US local input to E.164", () => {
    expect(normalizePhoneNumberInput("(415) 555-2671")).toBe("+14155552671");
    expect(normalizePhoneNumberInput("1 415 555 2671")).toBe("+14155552671");
  });

  it("preserves international digits as E.164-shaped input", () => {
    expect(normalizePhoneNumberInput("+44 20 7183 8750")).toBe("+442071838750");
    expect(isValidE164PhoneNumber(normalizePhoneNumberInput("+44 20 7183 8750"))).toBe(true);
  });

  it("does not validate incomplete local input", () => {
    expect(isValidE164PhoneNumber(normalizePhoneNumberInput("5552671"))).toBe(false);
  });
});
