/** Client-side convenience normalization only. The server remains the canonical
 * E.164 validator; this mostly turns the common US local input into the format
 * Twilio and Better Auth expect. */
export function normalizePhoneNumberInput(value: string): string {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

export function isValidE164PhoneNumber(value: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(value);
}
