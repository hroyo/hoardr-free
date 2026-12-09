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

/** Display grouping for the national part — mirrors the sign-in phone form. */
export function formatLocalPhoneNumber(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 15);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function sanitizeCountryCode(value: string): string {
  return `+${value.replace(/\D/g, "").slice(0, 4)}`;
}

/** ITU country calling codes. Codes never overlap in the wild, so matching
 * shortest-prefix-first is safe and makes NANP split as "+1" rather than
 * "+41"/"+47" territory. */
const COUNTRY_CALLING_CODES = new Set(
  [
    "1", "7",
    "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47", "48", "49",
    "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63", "64", "65", "66",
    "81", "82", "84", "86", "90", "91", "92", "93", "94", "95", "98",
    "211", "212", "213", "216", "218", "220", "221", "222", "223", "224", "225", "226", "227", "228", "229",
    "230", "231", "232", "233", "234", "235", "236", "237", "238", "239", "240", "241", "242", "243", "244",
    "245", "246", "247", "248", "249", "250", "251", "252", "253", "254", "255", "256", "257", "258",
    "260", "261", "262", "263", "264", "265", "266", "267", "268", "269", "290", "291", "297", "298", "299",
    "350", "351", "352", "353", "354", "355", "356", "357", "358", "359", "370", "371", "372", "373", "374",
    "375", "376", "377", "378", "379", "380", "381", "382", "383", "385", "386", "387", "389",
    "420", "421", "423",
    "500", "501", "502", "503", "504", "505", "506", "507", "508", "509", "590", "591", "592", "593", "594", "595", "596", "597", "598", "599",
    "670", "672", "673", "674", "675", "676", "677", "678", "679", "680", "681", "682", "683", "685", "686", "687", "688", "689", "690", "691", "692",
    "800", "808", "850", "852", "853", "855", "856", "870", "878", "880", "881", "882", "883", "886", "888",
    "960", "961", "962", "963", "964", "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976", "977", "979",
    "992", "993", "994", "995", "996", "998"
  ]
);

/** Split a stored E.164 number back into the country-code + national-part
 * inputs the phone forms use. Returns undefined for anything that isn't
 * already a valid E.164 string. */
export function splitE164PhoneNumber(value: string): { countryCode: string; nationalNumber: string } | undefined {
  if (!isValidE164PhoneNumber(value)) return undefined;
  const digits = value.slice(1);
  for (const length of [1, 2, 3]) {
    const prefix = digits.slice(0, length);
    if (COUNTRY_CALLING_CODES.has(prefix)) {
      return { countryCode: `+${prefix}`, nationalNumber: digits.slice(length) };
    }
  }
  return undefined;
}
