export type DeviceArea = {
  latitude: number;
  longitude: number;
  /** City-level place name when a reverse geocode is available. */
  label?: string;
};

export type DeviceLocationErrorCode = "services-off" | "denied" | "blocked" | "unavailable";

export class DeviceLocationError extends Error {
  readonly code: DeviceLocationErrorCode;

  constructor(code: DeviceLocationErrorCode, message: string) {
    super(message);
    this.name = "DeviceLocationError";
    this.code = code;
  }
}

// ~1.1km precision — enough for radius matching, never an exact porch.
export function toApproximate(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Display label for a geocoded address — "City, Region, Country" composed
 * from admin fields (the next-API's formattedAddress drags postcodes and
 * street names into the label; the classic fields don't). */
export function formatAreaLabel(address: {
  city?: string | null;
  district?: string | null;
  subregion?: string | null;
  region?: string | null;
  name?: string | null;
  country?: string | null;
}): string | undefined {
  const locality = address.city ?? address.district ?? address.subregion ?? address.name;
  const parts = [locality, address.region, address.country].filter((part): part is string => Boolean(part));
  const deduped = parts.filter((part, index) => parts.indexOf(part) === index);
  return deduped.join(", ") || undefined;
}
