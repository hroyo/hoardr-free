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
